import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, CalendarDays, Pencil, Plus, RotateCcw, Sparkles, TriangleAlert, X } from 'lucide-react';
import type { Branch, Schedule, Staff } from '../../types';
import { resolveStaffBranch } from '../../types';
import type { FeEvent } from '../../utils/feEvents';
import { lookupRefno, readAsk } from '../../utils/askApi';
import {
  applyReading, dayLabel, draftPayload, draftSchedule, EMPTY_DRAFT, GHOST_ID, isPlainStop, isPlainYes, matchPeople, nextStep, onlyRefno,
  type AskDraft, type AskReading,
} from '../../utils/askDraft';
import { listRefnoCandidates } from '../../utils/refnoCandidates';
import { isCancelledSchedule } from '../../utils/result';
import { addDays, todayJst } from '../../utils/timeline/dates';
import { orderInDay } from '../../utils/timeline/groupByStaff';
import { SUGGEST_DAY_END } from '../../utils/suggestAssignee';
import { useAssignSuggestions } from '../../utils/useAssignSuggestions';
import { TimeoutError, withTimeout } from '../../utils/withTimeout';
import { AssignSuggest } from '../shared/AssignSuggest';
import DatePicker from '../shared/DatePicker';
import { Spinner } from '../shared/Spinner';
import './AskPanel.css';

// 「AIに頼む」: 書いた文から予定を足す窓（予定管理者・開発者だけ）。
// AI がするのは文の読み取りだけ。物件・人・重なりはこちらで調べ、確認カードの「追加する」を押すまで予定は変えない。
// 見本: 2026-12-28 上田さん確認。仕様: specification.md 59 章

export interface AskPanelProps {
  open: boolean;
  onClose: () => void;
  /** この拠点の人 */
  staff: Staff[];
  /** この拠点の予定（LRT を含む） */
  schedules: Schedule[];
  branch: Branch;
  feEvents: FeEvent[];
  /** 選べる種別 */
  workTypes: string[];
  viewDate: string;
  /** 話している日を、後ろの予定表にも出す */
  onViewDate: (date: string) => void;
  /** 予定表に「ここに入る」を出す（無くすときは null） */
  onGhost: (s: Schedule | null) => void;
  /** いつもの保存。足した予定の id を返す（保存しなかったら null） */
  onAdd: (payload: Partial<Schedule>) => Promise<number | null>;
  onUndo: (id: number) => Promise<unknown>;
  /** 完了確定した日か */
  isClosed: (date: string) => boolean;
  /** 月間にだけ出す（0）か、行動予定にも出す（1）か */
  transferred: 0 | 1;
}

const EXAMPLES = ['（依頼番号）を明日の午後、〇〇さんに障害で追加して', '（依頼番号）を明日入れたい。誰がいい？', '明日、渋谷に行けそうな人は？'];
type EditKey = 'person' | 'time' | 'workType' | 'description';

type Act =
  | { do: 'patch'; patch: Partial<AskDraft> }
  | { do: 'refno'; refno: string }
  | { do: 'undo'; id: number; date: string };
interface Pick {
  label: string;
  act: Act;
}

type Entry = { id: number } & (
  | { kind: 'me'; text: string }
  | { kind: 'text'; text: ReactNode; picks?: Pick[]; pickDate?: boolean }
  | { kind: 'who'; text: ReactNode; draft: AskDraft }
  | { kind: 'confirm'; draft: AskDraft }
  | { kind: 'list'; text: ReactNode; items: Schedule[] }
);
type NewEntry = Entry extends infer E ? (E extends { id: number } ? Omit<E, 'id'> : never) : never;

const Num = ({ children }: { children: ReactNode }) => <b className="ask-num">{children}</b>;
const hm = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min) % 60).padStart(2, '0')}`;

const HELLO: Entry = { id: 0, kind: 'text', text: '依頼番号と、いつ・誰に入れたいかを書いてください。号機や物件名はこちらで調べます。' };

export function AskPanel(props: AskPanelProps) {
  const { open, onClose, staff, schedules, branch, feEvents, workTypes, viewDate, onViewDate, onGhost, onAdd, onUndo, isClosed, transferred } = props;
  const [log, setLog] = useState<Entry[]>([HELLO]);
  const [draft, setDraftState] = useState<AskDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  /** 作業内容を書いてもらっている（次の文はそのまま作業内容にする） */
  const [writing, setWriting] = useState(false);
  const seq = useRef(1);
  /** やり直したあとに届いた古い返事を捨てるための番号 */
  const run = useRef(0);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // スマホでは、開いただけでキーボードが出て窓を隠さないようにする
    if (open && !document.body.classList.contains('is-m-shell')) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [log, busy, open]);
  // 候補や注意書きは調べ終わってから増える。いちばん下を見ていたら、増えた分だけ付いていく（「追加する」が隠れないように）
  const atBottom = useRef(true);
  useEffect(() => {
    const box = logRef.current;
    const inner = box?.firstElementChild;
    if (!box || !inner || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (atBottom.current) box.scrollTo({ top: box.scrollHeight });
    });
    ro.observe(inner);
    return () => ro.disconnect();
  }, [open]);
  // 予定表の「ここに入る」が枠の外なら、見える所まで動かす（日を移した直後は、描き直しを待つ）
  useEffect(() => {
    if (!open || draft?.staffId == null) return;
    const id = window.setTimeout(() => document.querySelector(`[data-sid="${GHOST_ID}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), 150);
    return () => window.clearTimeout(id);
  }, [open, draft]);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text, open]);

  const push = (e: NewEntry) => {
    const id = seq.current++;
    setLog(l => [...l, { ...e, id } as Entry]);
  };
  const setDraft = (d: AskDraft | null) => {
    setDraftState(d);
    onGhost(d && d.refno && d.date && d.staffId != null ? draftSchedule(d, staff) : null);
    if (d?.date && d.date !== viewDate) onViewDate(d.date);
  };
  const today = todayJst();
  const dayPicks = (): Pick[] =>
    ['今日', '明日', '明後日'].map((label, i) => ({ label, act: { do: 'patch', patch: { date: addDays(today, i) } } }));
  const memberOf = (d: AskDraft) => staff.find(st => st.id === d.staffId);

  /** 足りないものを 1 つ聞く。揃っていれば確認カード */
  const ask = (d: AskDraft) => {
    setDraft(d);
    const step = nextStep(d);
    if (step === 'refno') return push({ kind: 'text', text: 'どの依頼ですか？ 依頼番号を教えてください。' });
    if (step === 'date') return push({ kind: 'text', text: 'いつ入れますか？', picks: dayPicks(), pickDate: true });
    if (step === 'person') return push({ kind: 'who', draft: d, text: <><Num>{dayLabel(d.date)}</Num>に<b>{d.propertyName}</b>へ行けそうな人です。</> });
    if (step === 'workType') return push({ kind: 'text', text: '種別はどれですか？', picks: workTypes.map(w => ({ label: w, act: { do: 'patch', patch: { workType: w } } })) });
    push({ kind: 'confirm', draft: d });
  };

  /** 依頼番号から物件を引いて、作りかけに入れる。見つからなければ null（返事も出す） */
  const withRefno = async (base: AskDraft, refno: string, my: number): Promise<AskDraft | null> => {
    const found = await lookupRefno(refno, schedules);
    if (run.current !== my) return null;
    if (!found) {
      push({ kind: 'text', text: <>依頼番号 <Num>{refno}</Num> は見つかりませんでした。番号をもう一度確かめてください。</> });
      return null;
    }
    return { ...base, ...found };
  };

  const handle = async (r: AskReading, my: number) => {
    if (r.intent === 'stop' && draft) return stop();
    if (r.intent === 'list' && !r.refno) return showDay(r);
    if (r.intent === 'who' && !r.refno && !draft?.refno && r.area) {
      const d = applyReading({ ...EMPTY_DRAFT, area: r.area, date: viewDate }, r);
      setDraft(null);
      onViewDate(d.date);
      return push({ kind: 'who', draft: d, text: <><Num>{dayLabel(d.date)}</Num>に{r.area}へ行けそうな人です。</> });
    }
    const says = r.refno || r.unit || r.date || r.person || r.time || r.workType || r.description;
    if (!draft && !says) return push({ kind: 'text', text: '予定を足すには、依頼番号を教えてください。' });
    if (draft && !says && r.intent !== 'who') {
      if (r.intent === 'yes' && nextStep(draft) === 'confirm') push({ kind: 'text', text: 'よければ、カードの「追加する」を押してください。' });
      return ask(draft);
    }

    // 別の依頼番号が来たら、前の依頼の日付や人は引き継がない
    let d: AskDraft = draft && !(r.refno && draft.refno && r.refno !== draft.refno) ? draft : EMPTY_DRAFT;
    if (r.refno && r.refno !== d.refno) {
      const next = await withRefno(d, r.refno, my);
      if (!next) {
        // 番号だけ書き直せばよいように、一緒に書いてあった日付などは残す（作りかけの別の依頼があれば、そちらは触らない）
        if (run.current === my && !draft?.refno) setDraft(applyReading(d, r));
        return;
      }
      d = next;
    }
    d = applyReading(d, r);
    if (r.person) {
      const people = matchPeople(staff, r.person);
      if (people.length === 1) d = { ...d, staffId: people[0].id };
      else {
        d = { ...d, staffId: null };
        setDraft(d);
        if (people.length > 1) {
          return push({ kind: 'text', text: `「${r.person}」さんは ${people.length} 人います。どちらですか？`, picks: people.map(p => ({ label: p.name, act: { do: 'patch', patch: { staffId: p.id } } })) });
        }
        push({ kind: 'text', text: `「${r.person}」さんは、この拠点の名簿に見つかりませんでした。` });
      }
    } else if (r.intent === 'who') d = { ...d, staffId: null };

    if (!d.refno && r.unit) {
      const list = await withTimeout(listRefnoCandidates({ id: GHOST_ID, unit_number: r.unit, date: d.date || today } as Schedule), 15_000, '依頼の読み込み');
      if (run.current !== my) return;
      const free = list.filter(c => !c.usedBy);
      if (free.length === 0) {
        setDraft(d);
        return push({ kind: 'text', text: <>号機 <Num>{r.unit}</Num> の、まだ予定に入っていない依頼が見つかりませんでした。依頼番号を教えてください。</> });
      }
      if (free.length > 1) {
        setDraft(d);
        return push({ kind: 'text', text: <>号機 <Num>{r.unit}</Num> の依頼は {free.length} 件あります。どれですか？</>, picks: free.map(c => ({ label: `${c.refno}（${dayLabel(c.requestDate)} 依頼）`, act: { do: 'refno', refno: c.refno } })) });
      }
      const next = await withRefno(d, free[0].refno, my);
      if (!next) return;
      d = next;
    }
    ask(d);
  };

  /** 「〇〇さんの明日の予定は？」 */
  const showDay = (r: AskReading) => {
    const date = r.date || viewDate;
    const people = r.person ? matchPeople(staff, r.person) : [];
    if (r.person && people.length === 0) return push({ kind: 'text', text: `「${r.person}」さんは、この拠点の名簿に見つかりませんでした。` });
    const ids = new Set(people.map(p => p.id));
    const items = schedules.filter(s => s.date === date && !isCancelledSchedule(s) && (!r.person || (s.staff_id != null && ids.has(s.staff_id)))).sort(orderInDay);
    onViewDate(date);
    const who = r.person ? `${people.map(p => p.name).join('・')}さん` : '全員';
    push({ kind: 'list', items: r.person ? items : [], text: <><Num>{dayLabel(date)}</Num>の{who}の予定は <Num>{items.length}</Num> 件です。</> });
  };

  const stop = () => {
    setDraft(null);
    setWriting(false);
    push({ kind: 'text', text: 'やめました。予定は変えていません。' });
  };

  const commit = async (d: AskDraft) => {
    const member = memberOf(d);
    if (!member || nextStep(d) !== 'confirm') return ask(d);
    if (isClosed(d.date)) return push({ kind: 'text', text: `${dayLabel(d.date)}は予定完了確定しているので、追加できません。` });
    try {
      const id = await withTimeout(onAdd(draftPayload(d, member, transferred)), 30_000, '保存');
      setDraft(null);
      push(
        id == null
          ? { kind: 'text', text: '追加しませんでした。予定は変わっていません。' }
          : {
              kind: 'text',
              text: <><b className="ask-good">追加しました。</b><Num>{dayLabel(d.date)}</Num>の{member.name}さんに入っています。</>,
              picks: [{ label: '元に戻す', act: { do: 'undo', id, date: d.date } }],
            },
      );
    } catch (e) {
      // 時間切れは、保存が済んでいることもある。もう一度押して 2 件になるのを防ぐ
      if (e instanceof TimeoutError) {
        setDraft(null);
        push({ kind: 'text', text: '保存に時間がかかっています。追加できたかは分かりません。予定表を確かめてから、もう一度頼んでください。' });
      } else {
        push({ kind: 'text', text: '追加できませんでした。' });
        push({ kind: 'confirm', draft: d });
      }
    }
  };

  const undo = async (id: number, date: string) => {
    if (isClosed(date)) return push({ kind: 'text', text: `${dayLabel(date)}は予定完了確定しているので、元に戻せません。` });
    try {
      await withTimeout(onUndo(id), 30_000, '取り消し');
      push({ kind: 'text', text: '元に戻しました。追加した予定は消えています。' });
    } catch {
      push({ kind: 'text', text: '元に戻せたか確かめられませんでした。予定表を見てください。' });
    }
  };

  /** 返事を待つ操作をまとめて包む（二重に押せない・やり直したら捨てる） */
  const doing = async (work: (my: number) => Promise<unknown> | unknown) => {
    if (busy) return;
    const my = ++run.current;
    setBusy(true);
    try {
      await work(my);
    } catch (e) {
      if (run.current === my) push({ kind: 'text', text: e instanceof Error ? e.message : '読み取れませんでした。もう一度送ってください' });
    } finally {
      if (run.current === my) setBusy(false);
    }
  };

  const send = (raw: string) => {
    const said = raw.trim();
    if (!said || busy) return;
    setText('');
    push({ kind: 'me', text: said });
    if (writing && draft) {
      setWriting(false);
      return ask({ ...draft, description: /^なし$/.test(said) ? '' : said });
    }
    if (draft && isPlainStop(said)) return stop();
    if (draft && isPlainYes(said) && nextStep(draft) === 'confirm') return void doing(() => commit(draft));
    void doing(async my => {
      const refno = onlyRefno(said);
      const blank: AskReading = { intent: 'add', refno, unit: '', date: '', person: '', time: '', workType: '', description: '', area: '' };
      const r = refno
        ? blank
        : await readAsk(said, workTypes, draft ? { date: draft.date, time: draft.time, workType: draft.workType, person: memberOf(draft)?.name ?? '' } : null);
      if (run.current !== my) return;
      await handle(r, my);
    });
  };

  const pick = (p: Pick) => {
    if (busy) return;
    push({ kind: 'me', text: p.label });
    const act = p.act;
    if (act.do === 'patch') return ask({ ...(draft ?? EMPTY_DRAFT), ...act.patch });
    if (act.do === 'undo') return void doing(() => undo(act.id, act.date));
    void doing(async my => {
      const next = await withRefno(draft ?? EMPTY_DRAFT, act.refno, my);
      if (next) ask(next);
    });
  };

  const edit = (key: EditKey) => {
    if (busy || !draft) return;
    if (key === 'person') return push({ kind: 'who', draft, text: '誰に変えますか？' });
    if (key === 'workType') return ask({ ...draft, workType: '' });
    if (key === 'time') {
      const picks = ['指定なし', 'AM', 'PM', '必ず'].map((label, i): Pick => ({ label, act: { do: 'patch', patch: { time: i === 0 ? '' : label } } }));
      return push({ kind: 'text', text: '時間はどうしますか？ 13:30 のように書いてもかまいません。', picks });
    }
    setWriting(true);
    push({ kind: 'text', text: '作業内容を書いてください。消すときは「なし」と書いてください。' });
    inputRef.current?.focus();
  };

  const reset = () => {
    run.current++;
    setBusy(false);
    setWriting(false);
    setDraft(null);
    setText('');
    setLog([{ ...HELLO, id: seq.current++ }]);
    inputRef.current?.focus();
  };

  if (!open) return null;
  const lastId = busy ? -1 : log[log.length - 1].id;
  const common = { staff, schedules, branch, feEvents };

  return (
    <aside className="ask-panel" aria-label="AIに頼む">
      <div className="ask-head">
        <Sparkles size={18} aria-hidden />
        <span className="ask-title">AIに頼む</span>
        <button type="button" className="ask-icon" onClick={reset} title="最初からやり直す" aria-label="最初からやり直す"><RotateCcw size={16} /></button>
        <button type="button" className="ask-icon" onClick={onClose} title="閉じる" aria-label="閉じる"><X size={18} /></button>
      </div>
      <div
        className="ask-log"
        ref={logRef}
        aria-live="polite"
        onScroll={e => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        <div className="ask-lines">
        {log.map(e => {
          const live = e.id === lastId;
          if (e.kind === 'me') return <div key={e.id} className="ask-me">{e.text}</div>;
          if (e.kind === 'confirm') {
            return (
              <div key={e.id} className="ask-ai">
                <div>この内容で追加しますか？</div>
                <ConfirmCard
                  {...common}
                  draft={e.draft}
                  live={live}
                  closed={isClosed(e.draft.date)}
                  onDate={date => pick({ label: dayLabel(date), act: { do: 'patch', patch: { date } } })}
                  onEdit={edit}
                  onAdd={() => void doing(() => commit(e.draft))}
                  onStop={stop}
                />
              </div>
            );
          }
          return (
            <div key={e.id} className="ask-ai">
              <div>{e.text}</div>
              {e.kind === 'who' && live && (
                <People
                  {...common}
                  draft={e.draft}
                  selectedName={memberOf(e.draft)?.name ?? ''}
                  onPick={m => pick({ label: `${m.name}さん`, act: { do: 'patch', patch: { staffId: m.id, date: e.draft.date } } })}
                />
              )}
              {e.kind === 'list' && e.items.length > 0 && (
                <ul className="ask-list">
                  {e.items.map(s => (
                    <li key={s.id}>
                      <span className="ask-num">{(s.target_time || '').trim() || '—'}</span>
                      <b>{s.property_name}</b>
                      <span>{s.work_type || ''}</span>
                    </li>
                  ))}
                </ul>
              )}
              {e.kind === 'text' && live && (e.picks || e.pickDate) && (
                <div className="ask-picks">
                  {e.picks?.map(p => <button key={p.label} type="button" onClick={() => pick(p)}>{p.label}</button>)}
                  {e.pickDate && (
                    <DatePicker
                      value=""
                      noClear
                      title="ほかの日を選ぶ"
                      aria-label="ほかの日を選ぶ"
                      triggerClassName="ask-pick-date"
                      trigger={<CalendarDays size={16} aria-hidden />}
                      onChange={date => date && pick({ label: dayLabel(date), act: { do: 'patch', patch: { date } } })}
                    />
                  )}
                </div>
              )}
            </div>
          );
        })}
        {busy && <Spinner size={20} label="考えています" />}
        </div>
      </div>
      <form
        className="ask-form"
        onSubmit={e => {
          e.preventDefault();
          send(text);
        }}
      >
        {log.length === 1 && (
          <div className="ask-picks">
            {EXAMPLES.map(x => (
              <button key={x} type="button" title="入力欄に入れる" onClick={() => { setText(x); inputRef.current?.focus(); }}>{x}</button>
            ))}
          </div>
        )}
        <div className="ask-box">
          <textarea
            ref={inputRef}
            rows={1}
            maxLength={500}
            value={text}
            placeholder={writing ? '作業内容' : '依頼番号と、いつ・誰に入れるか'}
            aria-label={writing ? '作業内容' : '頼みたいこと'}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(text);
              }
            }}
          />
          <button type="submit" className="ask-send" disabled={busy || !text.trim()} title="送る（Enter）" aria-label="送る"><ArrowUp size={18} /></button>
        </div>
      </form>
    </aside>
  );
}

interface Common {
  staff: Staff[];
  schedules: Schedule[];
  branch: Branch;
  feEvents: FeEvent[];
}

/** 人を決める前の仮の予定。候補の計算は重いので、内容が変わったときだけ作り直す（文字を打つたびに計算し直さない） */
const useTarget = (d: AskDraft, staff: Staff[]) => useMemo(() => draftSchedule({ ...d, staffId: null }, staff), [d, staff]);

function People({ draft, selectedName, onPick, ...common }: Common & { draft: AskDraft; selectedName: string; onPick: (m: Staff) => void }) {
  const target = useTarget(draft, common.staff);
  return <AssignSuggest {...common} target={target} address="" selectedName={selectedName} onPick={onPick} />;
}

interface ConfirmProps extends Common {
  draft: AskDraft;
  /** いちばん新しいカードだけ押せる */
  live: boolean;
  closed: boolean;
  onDate: (date: string) => void;
  onEdit: (key: EditKey) => void;
  onAdd: () => void;
  onStop: () => void;
}

function ConfirmCard(p: ConfirmProps) {
  const { draft: d, live } = p;
  const member = p.staff.find(st => st.id === d.staffId);
  const row = (label: string, value: string, none: string, key?: EditKey, num?: boolean) => {
    const inner = (
      <>
        <span className="ask-k">{label}</span>
        <b className={`${num ? 'ask-num' : ''}${value ? '' : ' is-none'}`}>{value || none}</b>
        {key && live ? <Pencil size={14} aria-hidden /> : <i />}
      </>
    );
    return key && live
      ? <button type="button" className="ask-row" title={`${label}を直す`} onClick={() => p.onEdit(key)}>{inner}</button>
      : <div className="ask-row">{inner}</div>;
  };
  const dateRow = (
    <>
      <span className="ask-k">日付</span>
      <b className="ask-num">{dayLabel(d.date)}</b>
      {live ? <Pencil size={14} aria-hidden /> : <i />}
    </>
  );
  return (
    <div className={`ask-card${live ? ' is-live' : ''}`}>
      {row('物件', d.propertyName, '（物件名未定）')}
      {row('依頼番号', d.refno, '', undefined, true)}
      {row('号機', d.unit, 'なし', undefined, true)}
      {row('エリア', d.area, '分かりません')}
      {live
        ? <DatePicker value={d.date} noClear title="日付を直す" aria-label="日付を直す" triggerClassName="ask-row" trigger={dateRow} onChange={v => v && v !== d.date && p.onDate(v)} />
        : <div className="ask-row">{dateRow}</div>}
      {row('対応者', member?.name ?? '', '未定', 'person')}
      {row('時間', d.time, '指定なし', 'time', true)}
      {row('種別', d.workType, '未定', 'workType')}
      {row('作業内容', d.description, 'なし', 'description')}
      {live && member && <Warnings {...p} member={member} />}
      {live && (
        <div className="ask-acts">
          <button type="button" className="ask-main" disabled={p.closed} onClick={p.onAdd}>
            <Plus size={16} aria-hidden />
            {d.duplicates.length ? 'それでも追加する' : '追加する'}
          </button>
          <button type="button" className="ask-sub" onClick={p.onStop}>やめる</button>
        </div>
      )}
    </div>
  );
}

/** 追加する前に知らせること。時間の見込みは「入れられそうな人」と同じ計算 */
function Warnings({ draft: d, member, staff, schedules, branch, feEvents, closed }: ConfirmProps & { member: Staff }) {
  const target = useTarget(d, staff);
  const { loading, pending, list, onLeave, dutyIds } = useAssignSuggestions({ staff, schedules, target, address: '', branch, feEvents });
  const mine = list.find(s => s.member.id === member.id);
  const notes: string[] = [];
  if (closed) notes.push('この日は予定完了確定しているので、追加できません。');
  if (d.date < todayJst()) notes.push('もう過ぎた日です。');
  for (const x of d.duplicates) notes.push(`この依頼番号は、もう ${dayLabel(x.date)} の${x.staffName ? `${x.staffName}さん` : '予定'}に入っています。`);
  if (onLeave.some(st => st.id === member.id)) notes.push(`${member.name}さんは、この日は休みです。`);
  else if (dutyIds && !dutyIds.has(member.id)) notes.push(`${member.name}さんは、この日の休日出勤表に入っていません。`);
  if (mine?.problem === 'late') notes.push('時間指定に間に合わない見込みです。');
  else if (mine && mine.dayEnd > SUGGEST_DAY_END) notes.push(`この日の終わりが ${hm(mine.dayEnd)} ごろになる見込みです。`);
  if (resolveStaffBranch(member) === 'tokyo' && !member.system_managed) notes.push(`${member.name}さんの予定はシートで管理しています。シートにも書いてください。`);
  return (
    <>
      {notes.map(n => (
        <div key={n} className="ask-warn">
          <TriangleAlert size={16} aria-hidden />
          <span>{n}</span>
        </div>
      ))}
      {(loading || (pending && !mine)) && <div className="ask-checking"><Spinner size={16} label="時間の見込みを調べています" /></div>}
    </>
  );
}
