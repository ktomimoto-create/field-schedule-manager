// アルコールチェック（日ごとの一覧・読むだけ）。FE動態（fe-dotai）の src/pages/AlcoholPage.tsx の日ごとの一覧を移したもの。
// 判定は FE動態の judgeDay をそのまま使う（utils/alcohol/judge.ts）ので、同じ日の結果は FE動態と同じになる。
// 材料は共有 Supabase の中継（fsm-alcohol-day）から読む。予定管理者・開発者だけが見られる。
// 区分の修正・名前の紐付け・名簿の変更の確認・月ごとの表は、まだ FE動態で行う（読むだけの第 1 段）。
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, RefreshCw, UserCog, Users, Wine } from 'lucide-react';
import DatePicker from './shared/DatePicker';
import { Spinner } from './shared/Spinner';
import { judgeDay } from '../utils/alcohol/judge';
import { AC_CATEGORY_META, AC_DATA_SINCE, AC_FLAG_META, AC_SYNC_META, AC_SYNC_ORDER, isStale } from '../utils/alcohol/meta';
import { fetchAcDay, type AcDayData } from '../utils/alcohol/fetchDay';
import type { AcCell, AcRow } from '../utils/alcohol/types';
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
  // 対象の人の「未」は 19:00 を過ぎたら期限前でも赤。対象外の人は測らなくてよいので灰色のまま
  const red = needs && late;
  return <span className={`alc-cell ${red ? 'alc-cell-warn' : 'alc-cell-todo'}`} title={red ? '19:00 を過ぎても未測定' : undefined}><span className="alc-cell-gap" aria-hidden />未</span>;
}

interface Props {
  isSandbox: boolean;
}

export const AlcoholView: React.FC<Props> = ({ isSandbox }) => {
  const [date, setDate] = useState(todayStr());
  const [data, setData] = useState<AcDayData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [showExcluded, setShowExcluded] = useState(false);

  // 「今すぐ読み直す」で 1 増やす。日付・お試しモード・この値が変わったら読み直し、そのあとは 1 分ごとに読み直す
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const run = () =>
      fetchAcDay(date, isSandbox).then(
        d => {
          if (cancelled) return;
          setData(d);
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
  }, [date, isSandbox, reloadKey]);
  const reload = () => {
    setLoading(true);
    setReloadKey(k => k + 1);
  };

  const shown = data && data.date === date ? data : null;
  const result = useMemo(() => (shown ? judgeDay(shown, now) : null), [shown, now]);
  // 前の日に測っていない人を、次の日の画面にも出す（FE動態と同じ）。中継は前の日の材料もまとめて返す
  const prevMissed = useMemo(() => {
    if (!shown || shown.prevDate < AC_DATA_SINCE) return [];
    return judgeDay({ ...shown, date: shown.prevDate }, now)
      .rows.filter(r => (r.category === 'target' || r.category === 'half') && (!r.before.done || !r.after.done))
      .map(r => ({ id: r.driver.id, name: r.name, what: [!r.before.done && '運転前', !r.after.done && '運転後'].filter(Boolean).join('・') }));
  }, [shown, now]);
  const today = todayStr();
  const late = date < today || (date === today && now.getHours() >= 19);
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
            <span className="alc-name-text">{r.name}</span>
          </span>
          <span className="alc-center">
            <span className={`alc-badge tone-${meta.tone}`} title={r.overridden ? '人が修正した区分' : undefined}>{meta.label}{r.overridden ? '＊' : ''}</span>
          </span>
          <span className="alc-vehicle" title={r.vehicles.join('、')}><WithNums text={r.vehicles.join('、')} /></span>
          <span className="alc-num alc-center">{r.startsAt ? `${hm(r.startsAt)}〜${hm(r.endsAt)}` : ''}</span>
          <span className="alc-center"><CellView cell={r.before} needs={needs} late={late} /></span>
          <span className="alc-center"><CellView cell={r.after} needs={needs} late={late} /></span>
          <span className="alc-flags">
            {r.flags.map(f => <span key={f} className={`alc-badge tone-${AC_FLAG_META[f].tone}`}>{AC_FLAG_META[f].label}</span>)}
          </span>
        </div>
        {expanded && (
          <ul className="alc-evidence">
            {r.evidence.length === 0 ? <li className="alc-muted">根拠になるデータはありません（予約・休暇・測定なし）</li> : r.evidence.map((e, i) => <li key={i}><WithNums text={e.text} /></li>)}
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
          <button type="button" className="alc-icon-btn" title="前の日" aria-label="前の日" onClick={() => setDate(d => shiftDay(d, -1))}><ChevronLeft size={16} aria-hidden /></button>
          <DatePicker value={date} onChange={v => v && setDate(v)} noClear aria-label="日付" trigger={<span className="alc-date">{dateLabel(date)}</span>} triggerClassName="alc-date-btn" />
          <button type="button" className="alc-icon-btn" title="次の日" aria-label="次の日" onClick={() => setDate(d => shiftDay(d, 1))}><ChevronRight size={16} aria-hidden /></button>
          <button type="button" className="alc-icon-btn" title="今すぐ読み直す" aria-label="今すぐ読み直す" onClick={reload} disabled={loading}>
            {loading ? <Spinner size={16} /> : <RefreshCw size={16} aria-hidden />}
          </button>
        </div>
      </div>
      <p className="alc-note">
        区分の修正・名前の紐付け・月ごとの表は、いまは FE動態で行います（ここは読むだけ）。{isSandbox && 'お試しモードでは見本のデータを出しています。'}
      </p>

      {error && (
        <div className="alc-notice alc-notice-bad" role="alert">
          <AlertTriangle size={16} aria-hidden />
          <span>読み込めませんでした: {error}</span>
        </div>
      )}

      {!shown && !error ? (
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

          {(prevMissed.length > 0 || result.unresolved.length > 0 || shown.changes.length > 0) && (
            <div className="alc-notices">
              {prevMissed.length > 0 && (
                <div className="alc-notice alc-notice-bad">
                  <AlertTriangle size={16} aria-hidden />
                  <span>前日（<span className="alc-num">{shown.prevDate.slice(5).replace('-', '/')}</span>）に測っていない人が <span className="alc-num">{prevMissed.length}</span> 人います。</span>
                  {prevMissed.map(p => (
                    <button key={p.id} type="button" className="alc-chip alc-chip-bad" onClick={() => setDate(shown.prevDate)} title={`${p.what}が未測定。前日の一覧を開く`}>
                      {p.name.split(' ')[0]}（{p.what}）
                    </button>
                  ))}
                </div>
              )}
              {result.unresolved.length > 0 && (
                <div className="alc-notice">
                  <UserCog size={16} aria-hidden />
                  <span>誰か決められない名前が <span className="alc-num">{result.unresolved.length}</span> 件あります（紐付けは FE動態で行います）。</span>
                  {result.unresolved.map(u => <span key={`${u.source}:${u.raw}`} className="alc-chip">{u.raw}</span>)}
                </div>
              )}
              {shown.changes.length > 0 && (
                <div className={`alc-notice${reassigned > 0 ? ' alc-notice-warn' : ''}`}>
                  <Users size={16} aria-hidden />
                  <span>
                    スリーゼロの名簿が変わりました（<span className="alc-num">{shown.changes.length}</span> 件{reassigned > 0 ? <>、うち付け替え <span className="alc-num">{reassigned}</span> 件</> : ''}）。確認は FE動態で行います。
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="alc-table">
            <div className="alc-row alc-head">
              <span>氏名</span><span className="alc-center">区分</span><span>車両</span><span className="alc-center">予約</span>
              <span className="alc-center">運転前</span><span className="alc-center">運転後</span><span>印</span>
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
    </div>
  );
};
