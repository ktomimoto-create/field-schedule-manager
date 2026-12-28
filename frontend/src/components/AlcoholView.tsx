// アルコールチェック（日ごとの一覧）。FE動態（fe-dotai）の src/pages/AlcoholPage.tsx の日ごとの一覧を移したもの。
// 判定は FE動態の judgeDay をそのまま使う（utils/alcohol/judge.ts）ので、同じ日の結果は FE動態と同じになる。
// 材料は共有 Supabase の中継（fsm-alcohol-day）から読む。予定管理者・開発者だけが見られる。
// 区分の修正・名前の紐付け・予約の紐付け・名簿の変更の確認は第 3 段で移した（AlcoholEditDialogs）。FE動態と同じ表に書く。
// 未測定メールを送る・送らないも、ここで決められる（2026-12-28）。印を付けるだけで、送るのは今までどおり会社 PC（FE動態と共通）。
// 月ごとの表・年ごとの実施率と CSV は第 2 段で移した（AlcoholMonthView / AlcoholYearView）。
// FE動態 origin/main 35bc392 の画面に合わせた（夜勤・スリーゼロ停止日・メールの状態・運転者に当たらない予約・手直しの履歴）。
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calendar1, CalendarDays, CalendarRange, Car, Check, ChevronDown, ChevronLeft, ChevronRight, Download, Mail, MailCheck, MailWarning, MailX, Pencil, RefreshCw, Send, UserCog, Users, Wine, X } from 'lucide-react';
import DatePicker from './shared/DatePicker';
import { Spinner } from './shared/Spinner';
import { judgeDay } from '../utils/alcohol/judge';
import { AC_CATEGORY_META, AC_DATA_SINCE, AC_FLAG_META, AC_SYNC_META, AC_SYNC_ORDER, isStale } from '../utils/alcohol/meta';
import { fetchAcDays, prevDateOf, saveAcEdit, type AcDayData } from '../utils/alcohol/fetchDay';
import type { AcEdit } from '../utils/alcohol/edit';
import { canRequestNotice, isNoticeSendable, NOTICE_TIMING_LABEL, pendingNoticesOf, type NoticeTiming } from '../utils/alcohol/notice';
import { ChangesDialog, LinkNameDialog, LinkReservationDialog, NoticeSendDialog, OverrideDialog } from './AlcoholEditDialogs';
import type { AcCell, AcNoticeRecord, AcReservation, AcRow, AcUnresolved } from '../utils/alcohol/types';
import type { Staff } from '../types';
import { AlcoholMonthView } from './AlcoholMonthView';
import { AlcoholYearView } from './AlcoholYearView';
import { StaffAvatar } from './ScheduleCards';
import { makeDriverStaffLookup } from '../utils/alcohol/staffMatch';
import './AlcoholView.css';

const POLL_MS = 60_000;

const pad2 = (n: number) => String(n).padStart(2, '0');
const hm = (iso: string | null) => {
  if (!iso) return '';
  const t = new Date(iso);
  return `${pad2(t.getHours())}:${pad2(t.getMinutes())}`;
};
const todayStr = () => {
  const t = new Date();
  return `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`;
};
const shiftDay = (date: string, diff: number) => {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  const t = new Date(y, m - 1, d + diff);
  return `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`;
};
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const dateLabel = (date: string) => {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return `${y}/${pad2(m)}/${pad2(d)}（${WEEK[new Date(y, m - 1, d).getDay()]}）`;
};

/** 文中の数字だけ等幅版の書体にする（FE動態と同じ） */
function WithNums({ text }: { text: string }) {
  return <>{text.split(/(\d+)/).map((t, i) => (i % 2 === 1 ? <span key={i} className="alc-num">{t}</span> : t))}</>;
}

function CellView({ cell, needs, late }: { cell: AcCell; needs: boolean; late: boolean }) {
  // 確認済みは ✓ 付き、測ったが管理側で未確認は時刻だけを黄色、期限を過ぎて未測定は赤（FE動態と同じ）
  if (cell.done && cell.confirmed) return <span className="alc-cell alc-cell-done" title="測定済み・確認済み"><Check size={16} aria-hidden />{hm(cell.at)}</span>;
  if (cell.done) return <span className="alc-cell alc-cell-unconfirmed" title="測定済み・スリーゼロで未確認"><span className="alc-cell-gap" aria-hidden />{hm(cell.at)}</span>;
  if (cell.warn) return <span className="alc-cell alc-cell-warn" title="時刻を過ぎても未測定"><AlertTriangle size={16} aria-hidden />未</span>;
  // 対象の人の「未」は 20:00 を過ぎたら期限前でも赤。対象外の人は測らなくてよいので灰色のまま（FE動態と同じ）
  const red = needs && late;
  return <span className={`alc-cell ${red ? 'alc-cell-warn' : 'alc-cell-todo'}`} title={red ? '20:00 を過ぎても未測定' : undefined}><span className="alc-cell-gap" aria-hidden />未</span>;
}

/** 運転前・運転後の欄の横の、未測定のメール通知の状態（FE動態と同じ） */
function NoticeMark({ notice }: { notice?: AcNoticeRecord }) {
  if (!notice) return null;
  const at = notice.sent_at ? hm(notice.sent_at) : '';
  if (notice.status === 'sent') return <span className="alc-notice-mark alc-notice-sent" title={`未測定のメールを送りました（${at}）`}><MailCheck size={12} aria-label="メール送信済み" /></span>;
  if (notice.status === 'skipped') return <span className="alc-notice-mark alc-notice-skipped" title={`メールは送らないことにしました${notice.decided_by_name ? `（${notice.decided_by_name}）` : ''}`}><MailX size={12} aria-label="メールは送らない" /></span>;
  return <span className="alc-notice-mark alc-notice-pending" title={notice.status === 'pending' ? 'メールの送信待ち（上のお知らせで送るか決めてください）' : `メールを送る予定です${notice.decided_by_name ? `（${notice.decided_by_name}）` : ''}`}><MailWarning size={12} aria-label={notice.status === 'pending' ? 'メール送信待ち' : 'メール送信予定'} /></span>;
}

/** 一覧の予約の欄。日をまたぐ予約は日付付きで 2 行にする（FE動態と同じ） */
function RsvTime({ from, to }: { from: string; to: string }) {
  const a = new Date(from);
  const b = new Date(to);
  if (a.toDateString() === new Date(b.getTime() - 1).toDateString()) return <>{hm(from)}〜{hm(to)}</>;
  const md = (t: Date) => `${t.getMonth() + 1}/${t.getDate()}`;
  return <>{md(a)} {hm(from)}〜<br />{md(b)} {hm(to)}</>;
}

/** 予約の時間。日をまたぐ予約は日付も付ける（FE動態と同じ） */
const span = (from: string, to: string) => {
  const a = new Date(from);
  const b = new Date(to);
  const md = (t: Date) => `${t.getMonth() + 1}/${t.getDate()} `;
  const crosses = a.toDateString() !== new Date(b.getTime() - 1).toDateString();
  return crosses ? `${md(a)}${hm(from)}〜${md(b)}${hm(to)}` : `${hm(from)}〜${hm(to)}`;
};

const shiftMonth = (month: string, diff: number) => {
  const [y = 0, m = 1] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + diff, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
};

/** CSV を保存する（アプリの機能。FE動態と同じく、Excel で開けるよう BOM 付き・CRLF の文字を作って保存する） */
const saveCsv = (text: string, filename: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

type View = 'day' | 'month' | 'year';

interface Props {
  isSandbox: boolean;
  /** 月・年の表の顔写真と社員番号の並び順に使う */
  staff: Staff[];
}

export const AlcoholView: React.FC<Props> = ({ isSandbox, staff }) => {
  // 顔写真は月の表と同じく、Waypoint の staff にメール → 氏名の順で当てる（2026-12-22 上田さん「アイコンがない」）
  const staffOf = useMemo(() => makeDriverStaffLookup(staff), [staff]);
  const [view, setView] = useState<View>('day');
  const [date, setDate] = useState(todayStr());
  const [month, setMonth] = useState(() => todayStr().slice(0, 7));
  const [year, setYear] = useState(() => todayStr().slice(0, 4));
  const [tableReload, setTableReload] = useState(0);
  const [makeCsv, setMakeCsv] = useState<(() => string) | null>(null);
  // 関数を state に入れるので、setState の「関数なら呼ぶ」に当たらないよう包む
  const onCsvReady = useCallback((make: (() => string) | null) => setMakeCsv(() => make), []);
  const [data, setData] = useState<{ date: string; cur: AcDayData; prev: AcDayData } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [showExcluded, setShowExcluded] = useState(false);
  // 開いている直しの画面。日付は開いたときのものを持つ（後ろで日付が変わっても別の日に書かない）
  const [dialog, setDialog] = useState<
    | { kind: 'override'; row: AcRow; date: string }
    | { kind: 'name'; target: AcUnresolved }
    | { kind: 'rsv'; rsv: AcReservation; siblings: AcReservation[] }
    | { kind: 'changes'; changes: AcDayData['changes'] }
    | { kind: 'notice'; row: AcRow; timing: NoticeTiming; date: string }
    | null
  >(null);

  // 「今すぐ読み直す」で 1 増やす。日付・お試しモード・この値が変わったら読み直し、そのあとは 1 分ごとに読み直す
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    // 月・年の表を見ている間は、日ごとの一覧を読み直さない
    if (view !== 'day') return;
    let cancelled = false;
    const run = () =>
      fetchAcDays(date, isSandbox).then(
        d => {
          if (cancelled) return;
          setData({ date, ...d });
          setError(null);
          setNow(new Date());
          setLoading(false);
        },
        (e: unknown) => {
          if (cancelled) return;
          setError(e instanceof Error ? e.message : String(e));
          setLoading(false);
        }
      );
    void run();
    const timer = window.setInterval(() => void run(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [date, isSandbox, reloadKey, view]);
  const reload = () => {
    if (view !== 'day') {
      setTableReload(n => n + 1);
      return;
    }
    setLoading(true);
    setReloadKey(k => k + 1);
  };
  const closeDialog = () => setDialog(null);
  const save = async (edit: AcEdit) => {
    await saveAcEdit(edit, isSandbox);
    setDialog(null);
    reload();
  };
  // 「送らない」は確認をはさまず、その場で保存する。保存中は同じ札のボタンを押せなくする
  const [skipping, setSkipping] = useState<string | null>(null);
  const [skipError, setSkipError] = useState<string | null>(null);
  const skipNotice = async (n: AcNoticeRecord) => {
    setSkipping(`${n.driver_id}-${n.timing}`);
    setSkipError(null);
    try {
      await saveAcEdit({ action: 'notice_skip', date: n.work_date, driver_id: n.driver_id, timing: n.timing }, isSandbox);
    } catch (e) {
      setSkipError(e instanceof Error ? e.message : String(e));
    }
    setSkipping(null);
    reload();
  };
  const pickView = (v: View) => {
    if (v === 'month') setMonth((view === 'year' ? year + month.slice(4) : date.slice(0, 7)));
    if (v === 'year') setYear((view === 'month' ? month : date).slice(0, 4));
    setMakeCsv(null);
    setView(v);
  };

  const shown = data && data.date === date ? data.cur : null;
  const prevData = data && data.date === date ? data.prev : null;
  const result = useMemo(() => (shown ? judgeDay(shown, now) : null), [shown, now]);
  // 前の日に測っていない人を、次の日の画面にも出す（FE動態と同じ。前の日がスリーゼロ停止日なら出さない）
  const prevMissed = useMemo(() => {
    if (!prevData || prevData.date < AC_DATA_SINCE) return [];
    const prev = judgeDay(prevData, now);
    if (prev.outage) return [];
    return prev.rows
      .filter(r => (r.category === 'target' || r.category === 'half') && (!r.before.done || !r.after.done))
      .map(r => ({ id: r.driver.id, name: r.name, what: [!r.before.done && '運転前', !r.after.done && '運転後'].filter(Boolean).join('・') }));
  }, [prevData, now]);
  const pendingNotices = pendingNoticesOf(shown?.notices ?? [], result?.rows ?? []);
  const noticeOf = (driverId: string, timing: 'before' | 'after') => shown?.notices?.find(n => n.driver_id === driverId && n.timing === timing);
  const today = todayStr();
  const sendable = isNoticeSendable(date, today);
  /** 運転前・運転後の欄の右端。メールの状態か、まだ記録が無ければ送るボタン */
  const noticeSlot = (r: AcRow, timing: NoticeTiming) => {
    const notice = noticeOf(r.driver.id, timing);
    if (notice) return <NoticeMark notice={notice} />;
    if (!canRequestNotice(r, timing, { date, today, outage: Boolean(result?.outage) })) return null;
    const label = `${r.name}さんに、${NOTICE_TIMING_LABEL[timing]}が未測定のメールを送る`;
    return (
      <button type="button" className="alc-send-btn" title={label} aria-label={label} onClick={e => { e.stopPropagation(); setDialog({ kind: 'notice', row: r, timing, date }); }} onKeyDown={e => e.stopPropagation()}>
        <Send size={12} aria-hidden />
      </button>
    );
  };
  const late = !result?.outage && (date < today || (date === today && now.getHours() >= 20));
  const active = result?.rows.filter(r => r.category === 'target' || r.category === 'half') ?? [];
  const excludedAll = result?.rows.filter(r => r.category === 'leave' || r.category === 'novehicle') ?? [];
  // 対象外なのにスリーゼロで測った人は、たたんだ欄に埋もれないよう一覧の先頭に出す
  const excludedFlagged = excludedAll.filter(r => r.flags.length > 0);
  const excluded = excludedAll.filter(r => r.flags.length === 0);
  const count = {
    target: active.length,
    beforeDone: active.filter(r => r.before.done).length,
    afterDone: active.filter(r => r.after.done).length,
    warn: active.filter(r => r.before.warn || r.after.warn).length,
  };
  const reassigned = shown?.changes.filter(c => c.kind === 'reassigned').length ?? 0;

  const toggle = (id: string) =>
    setOpen(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const renderRow = (r: AcRow) => {
    const meta = AC_CATEGORY_META[r.category];
    const expanded = open.has(r.driver.id);
    const needs = r.category === 'target' || r.category === 'half';
    return (
      <li key={r.driver.id} className="alc-item">
        <div
          className="alc-row alc-row-body"
          role="button"
          tabIndex={0}
          aria-expanded={expanded}
          onClick={() => toggle(r.driver.id)}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggle(r.driver.id);
            }
          }}
        >
          <span className="alc-name">
            {expanded ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
            <StaffAvatar member={staffOf(r.driver)} name={r.name} size={24} />
            <span className="alc-name-text">{r.name}</span>
          </span>
          <span className="alc-center">
            <span className={`alc-badge tone-${meta.tone}`} title={r.overridden ? '人が修正した区分' : undefined}>{meta.label}{r.overridden ? '＊' : ''}</span>
          </span>
          <span className="alc-vehicle" title={r.vehicles.join('、')}><WithNums text={r.vehicles.join('、')} /></span>
          <span className="alc-num alc-center alc-rsv-time">{r.startsAt && r.endsAt ? <RsvTime from={r.startsAt} to={r.endsAt} /> : ''}</span>
          <span className="alc-center alc-cell-wrap"><CellView cell={r.before} needs={needs} late={late} /><span className="alc-cell-slot">{noticeSlot(r, 'before')}</span></span>
          <span className="alc-center alc-cell-wrap"><CellView cell={r.after} needs={needs} late={late} /><span className="alc-cell-slot">{noticeSlot(r, 'after')}</span></span>
          <span className="alc-flags">
            {r.flags.map(f => <span key={f} className={`alc-badge tone-${AC_FLAG_META[f].tone}`}>{AC_FLAG_META[f].label}</span>)}
          </span>
          <span className="alc-center">
            <button
              type="button"
              className="alc-icon-btn"
              title="区分を直す"
              aria-label={`${r.name} の区分を直す`}
              onClick={e => { e.stopPropagation(); setDialog({ kind: 'override', row: r, date }); }}
              onKeyDown={e => e.stopPropagation()}
            >
              <Pencil size={16} aria-hidden />
            </button>
          </span>
        </div>
        {expanded && (
          <ul className="alc-evidence">
            {r.evidence.length === 0 ? <li className="alc-muted">根拠になるデータはありません（予約・休暇・測定なし）</li> : r.evidence.map((e, i) => <li key={i}><WithNums text={e.text} /></li>)}
            {(shown?.overrideLogs ?? []).filter(l => l.driver_id === r.driver.id).map(l => (
              <li key={`log-${l.id}`} className="alc-log">
                変更履歴 <span className="alc-num">{hm(l.changed_at)}</span> {l.changed_by_name || '不明'}:
                {l.action === 'clear'
                  ? ` 手直しを取り消し（${l.prev_category ? AC_CATEGORY_META[l.prev_category].label : ''} → 自動の判定）`
                  : ` 区分を「${l.category ? AC_CATEGORY_META[l.category].label : ''}」に${l.prev_category ? `（前は「${AC_CATEGORY_META[l.prev_category].label}」）` : ''}\u3000理由: ${l.reason}`}
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="alc-view">
      <div className="alc-head-bar">
        <h2 className="alc-title"><Wine size={18} aria-hidden />アルコールチェック</h2>
        <div className="alc-head-actions">
          <span className="alc-view-switch" role="group" aria-label="表示">
            <button type="button" className="alc-view-item" aria-pressed={view === 'day'} onClick={() => pickView('day')} title="日ごとの一覧" aria-label="日ごとの一覧"><Calendar1 size={16} aria-hidden /></button>
            <button type="button" className="alc-view-item" aria-pressed={view === 'month'} onClick={() => pickView('month')} title="月ごとの表" aria-label="月ごとの表"><CalendarDays size={16} aria-hidden /></button>
            <button type="button" className="alc-view-item" aria-pressed={view === 'year'} onClick={() => pickView('year')} title="年ごとの実施率" aria-label="年ごとの実施率"><CalendarRange size={16} aria-hidden /></button>
          </span>
          {view === 'day' ? (
            <>
              <button type="button" className="alc-icon-btn" title="前の日" aria-label="前の日" onClick={() => setDate(d => shiftDay(d, -1))}><ChevronLeft size={16} aria-hidden /></button>
              <DatePicker value={date} onChange={v => v && setDate(v)} noClear aria-label="日付" trigger={<span className="alc-date">{dateLabel(date)}</span>} triggerClassName="alc-date-btn" />
              <button type="button" className="alc-icon-btn" title="次の日" aria-label="次の日" onClick={() => setDate(d => shiftDay(d, 1))}><ChevronRight size={16} aria-hidden /></button>
            </>
          ) : view === 'month' ? (
            <>
              <button type="button" className="alc-icon-btn" title="前の月" aria-label="前の月" onClick={() => { setMakeCsv(null); setMonth(m => shiftMonth(m, -1)); }}><ChevronLeft size={16} aria-hidden /></button>
              <span className="alc-period alc-date">{month.replace('-', '/')}</span>
              <button type="button" className="alc-icon-btn" title="次の月" aria-label="次の月" onClick={() => { setMakeCsv(null); setMonth(m => shiftMonth(m, 1)); }}><ChevronRight size={16} aria-hidden /></button>
              <button type="button" className="alc-icon-btn" title="CSV で保存" aria-label="CSV で保存" disabled={!makeCsv} onClick={() => makeCsv && saveCsv(makeCsv(), `alcohol-check-${month}.csv`)}><Download size={16} aria-hidden /></button>
            </>
          ) : (
            <>
              <button type="button" className="alc-icon-btn" title="前の年" aria-label="前の年" onClick={() => { setMakeCsv(null); setYear(y => String(Number(y) - 1)); }}><ChevronLeft size={16} aria-hidden /></button>
              <span className="alc-period alc-date">{year}</span>
              <button type="button" className="alc-icon-btn" title="次の年" aria-label="次の年" onClick={() => { setMakeCsv(null); setYear(y => String(Number(y) + 1)); }}><ChevronRight size={16} aria-hidden /></button>
              <button type="button" className="alc-icon-btn" title="CSV で保存" aria-label="CSV で保存" disabled={!makeCsv} onClick={() => makeCsv && saveCsv(makeCsv(), `alcohol-check-rate-${year}.csv`)}><Download size={16} aria-hidden /></button>
            </>
          )}
          <button type="button" className="alc-icon-btn" title="今すぐ読み直す" aria-label="今すぐ読み直す" onClick={reload} disabled={view === 'day' && loading}>
            {view === 'day' && loading ? <Spinner size={16} /> : <RefreshCw size={16} aria-hidden />}
          </button>
        </div>
      </div>
      <p className="alc-note">
        ここで直した内容や、未測定のメールを送る・送らないは FE動態にも出ます。{isSandbox && 'お試しモードでは見本のデータを出しています（直しても保存されません）。'}
      </p>

      {view === 'month' && (
        <AlcoholMonthView month={month} isSandbox={isSandbox} reloadKey={tableReload} staff={staff} onPickDay={d => { setDate(d); setView('day'); }} onCsvReady={onCsvReady} />
      )}
      {view === 'year' && (
        <AlcoholYearView year={year} isSandbox={isSandbox} reloadKey={tableReload} staff={staff} onPickMonth={m => { setMakeCsv(null); setMonth(m); setView('month'); }} onCsvReady={onCsvReady} />
      )}

      {view === 'day' && error && (
        <div className="alc-notice alc-notice-bad" role="alert">
          <AlertTriangle size={16} aria-hidden />
          <span>読み込めませんでした: {error}</span>
        </div>
      )}

      {view !== 'day' ? null : !shown && !error ? (
        <div className="alc-loading"><Spinner size={24} /></div>
      ) : shown && result ? (
        <>
          <div className="alc-summary">
            <div className="alc-stat"><span className="alc-stat-label">対象</span><span className="alc-num alc-stat-value">{count.target}人</span></div>
            <div className="alc-stat"><span className="alc-stat-label">運転前 済／未</span><span className="alc-num alc-stat-value">{count.beforeDone}／{count.target - count.beforeDone}</span></div>
            <div className="alc-stat"><span className="alc-stat-label">運転後 済／未</span><span className="alc-num alc-stat-value">{count.afterDone}／{count.target - count.afterDone}</span></div>
            <div className={`alc-stat${count.warn > 0 ? ' alc-stat-warn' : ''}`}><span className="alc-stat-label">時刻を過ぎて未</span><span className="alc-num alc-stat-value">{count.warn}人</span></div>
          </div>

          <div className="alc-sync" aria-label="元データの最終取得">
            {AC_SYNC_ORDER.map(src => {
              const s = shown.sync.find(x => x.source === src);
              const bad = !s || Boolean(s.last_error) || isStale(src, s.last_ok_at, now);
              return (
                <span key={src} className={`alc-sync-item${bad ? ' alc-sync-bad' : ''}`} title={s?.last_error || undefined}>
                  {AC_SYNC_META[src].label} <span className="alc-num">{s?.last_ok_at ? hm(s.last_ok_at) : '未取得'}</span>
                </span>
              );
            })}
          </div>

          {result.outage && (
            <div className="alc-notices">
              <div className="alc-notice">
                <AlertTriangle size={16} aria-hidden />
                <span>この日はスリーゼロが止まっていたため、判定していません（{result.outage.reason}）。期限切れの赤やメールも出しません。</span>
              </div>
            </div>
          )}
          {skipError && (
            <div className="alc-notice alc-notice-bad" role="alert">
              <AlertTriangle size={16} aria-hidden />
              <span>「送らない」にできませんでした: {skipError}</span>
            </div>
          )}
          {(prevMissed.length > 0 || result.unresolved.length > 0 || shown.changes.length > 0 || (result.orphans?.length ?? 0) > 0 || pendingNotices.length > 0) && (
            <div className="alc-notices">
              {pendingNotices.length > 0 && (
                <div className="alc-notice alc-notice-bad">
                  <Mail size={16} aria-hidden />
                  <span>送信待ちのメールが <span className="alc-num">{pendingNotices.length}</span> 件あります（{sendable ? '運転前も記録が無いので、送る前に車を使ったか確かめてください' : '送れるのは今日と前の日の分だけです。「送らない」にすると、ここから消えます'}）。</span>
                  {pendingNotices.map(({ n, row }) => (
                    <span key={`${n.driver_id}-${n.timing}`} className="alc-chip alc-chip-bad alc-chip-acts">
                      {row.name.split(' ')[0]}（{NOTICE_TIMING_LABEL[n.timing]}）
                      {sendable && (
                        <button type="button" className="alc-chip-act" title="メールを送る" aria-label={`${row.name}さんにメールを送る`} disabled={skipping === `${n.driver_id}-${n.timing}`} onClick={() => setDialog({ kind: 'notice', row, timing: n.timing, date })}><Send size={12} aria-hidden /></button>
                      )}
                      <button type="button" className="alc-chip-act" title="送らない" aria-label={`${row.name}さんには送らない`} disabled={skipping === `${n.driver_id}-${n.timing}`} onClick={() => void skipNotice(n)}><X size={12} aria-hidden /></button>
                    </span>
                  ))}
                </div>
              )}
              {(result.orphans?.length ?? 0) > 0 && (
                <div className="alc-notice alc-notice-warn">
                  <Car size={16} aria-hidden />
                  <span>Fun-navi で予約しているが、スリーゼロの運転者に当たらない人の予約が <span className="alc-num">{result.orphans?.length}</span> 件あります（スリーゼロで測れていません）。</span>
                  {result.orphans?.map(o => (
                    <button
                      key={o.rsv_no}
                      type="button"
                      className="alc-chip"
                      title={`${o.facility} ${span(o.starts_at, o.ends_at)}。押すと運転者を紐付けられます`}
                      onClick={() => setDialog({ kind: 'rsv', rsv: o, siblings: (result.orphans ?? []).filter(x => x.rsv_no !== o.rsv_no && x.purpose === o.purpose) })}
                    >
                      「{o.purpose}」<span className="alc-num">{span(o.starts_at, o.ends_at)}</span>
                    </button>
                  ))}
                </div>
              )}
              {prevMissed.length > 0 && (
                <div className="alc-notice alc-notice-bad">
                  <AlertTriangle size={16} aria-hidden />
                  <span>前日（<span className="alc-num">{prevDateOf(date).slice(5).replace('-', '/')}</span>）に測っていない人が <span className="alc-num">{prevMissed.length}</span> 人います。</span>
                  {prevMissed.map(p => (
                    <button key={p.id} type="button" className="alc-chip alc-chip-bad" onClick={() => setDate(prevDateOf(date))} title={`${p.what}が未測定。前日の一覧を開く`}>
                      {p.name.split(' ')[0]}（{p.what}）
                    </button>
                  ))}
                </div>
              )}
              {result.unresolved.length > 0 && (
                <div className="alc-notice">
                  <UserCog size={16} aria-hidden />
                  <span>誰か決められない名前が <span className="alc-num">{result.unresolved.length}</span> 件あります。</span>
                  {result.unresolved.map(u => <button key={`${u.source}:${u.raw}`} type="button" className="alc-chip" title="運転者に紐付ける" onClick={() => setDialog({ kind: 'name', target: u })}>{u.raw}</button>)}
                </div>
              )}
              {shown.changes.length > 0 && (
                <div className={`alc-notice${reassigned > 0 ? ' alc-notice-warn' : ''}`}>
                  <Users size={16} aria-hidden />
                  <span>
                    スリーゼロの名簿が変わりました（<span className="alc-num">{shown.changes.length}</span> 件{reassigned > 0 ? <>、うち付け替え <span className="alc-num">{reassigned}</span> 件</> : ''}）。
                  </span>
                  <button type="button" className="alc-chip" onClick={() => setDialog({ kind: 'changes', changes: shown.changes })}>内容を見る</button>
                </div>
              )}
            </div>
          )}

          <div className="alc-table">
            <div className="alc-row alc-head">
              <span>氏名</span><span className="alc-center">区分</span><span>車両</span><span className="alc-center">予約</span>
              <span className="alc-center">運転前</span><span className="alc-center">運転後</span><span>印</span><span />
            </div>
            <ul className="alc-list">{[...excludedFlagged, ...active].map(renderRow)}</ul>
            {excludedFlagged.length + active.length === 0 && <p className="alc-muted alc-empty">この日の対象の人はいません。</p>}
          </div>

          <button type="button" className="alc-excluded-toggle" onClick={() => setShowExcluded(v => !v)} aria-expanded={showExcluded}>
            {showExcluded ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
            対象外 <span className="alc-num">{excluded.length}</span>人
          </button>
          {showExcluded && <div className="alc-table"><ul className="alc-list">{excluded.map(renderRow)}</ul></div>}
        </>
      ) : null}

      {dialog?.kind === 'override' && <OverrideDialog row={dialog.row} date={dialog.date} dateText={dateLabel(dialog.date)} onSave={save} onClose={closeDialog} />}
      {dialog?.kind === 'name' && <LinkNameDialog target={dialog.target} drivers={shown?.drivers ?? []} staffOf={staffOf} onSave={save} onClose={closeDialog} />}
      {dialog?.kind === 'rsv' && <LinkReservationDialog rsv={dialog.rsv} timeText={span(dialog.rsv.starts_at, dialog.rsv.ends_at)} siblings={dialog.siblings} drivers={shown?.drivers ?? []} staffOf={staffOf} onSave={save} onClose={closeDialog} />}
      {dialog?.kind === 'notice' && <NoticeSendDialog row={dialog.row} timing={dialog.timing} date={dialog.date} dateText={dateLabel(dialog.date)} onSave={save} onClose={closeDialog} />}
      {dialog?.kind === 'changes' && <ChangesDialog changes={dialog.changes} onSave={save} onClose={closeDialog} />}
    </div>
  );
};
