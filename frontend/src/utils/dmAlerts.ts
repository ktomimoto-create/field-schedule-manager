import type { Schedule } from '../types';
import { workMinOf } from './route';
import { parseTimeSlot } from './scheduleDisplay';

// 動態マップの見出しに出す「位置の古さ」と「注意の一文」（FE動態 fe-dotai の lib/dotai/status.ts を移したもの）。
// 副作用なし・引数だけで決まる。今日の画面でだけ使う（過ぎた日には出さない）。
//
// 注意は 1 人に 1 つだけ。強い順に:
//   1. 勤務中なのに位置が 15 分以上届いていない（FE画面が閉じている・画面ロック中の可能性）
//   2. 最初の訪問に間に合う時刻を過ぎても、勤務開始が押されていない

/** 勤務中にこれより古い位置は「位置が古い」とみなす（FE動態の TRACKING.staleMs と同じ） */
export const STALE_MS = 15 * 60_000;

const minutesBetween = (fromMs: number, toMs: number) => Math.max(0, Math.round((toMs - fromMs) / 60_000));

/** 見出しに出す短い経過時間「今」「5分」「2時間」 */
export const formatAgoShort = (atIso: string, nowMs: number): string => {
  const m = minutesBetween(Date.parse(atIso), nowMs);
  if (m < 1) return '今';
  if (m < 60) return `${m}分`;
  return `${Math.floor(m / 60)}時間`;
};

/** 経過時間「25分」「1時間」「1時間12分」 */
export const formatElapsed = (atIso: string, nowMs: number): string => {
  const m = minutesBetween(Date.parse(atIso), nowMs);
  if (m < 60) return `${m}分`;
  return m % 60 === 0 ? `${m / 60}時間` : `${Math.floor(m / 60)}時間${m % 60}分`;
};

/** 勤務中（勤務開始〜勤務終了の間）で、位置が無いか 15 分より古い */
export const isPositionStale = (onShift: boolean, pos: { at: string } | null, nowMs: number): boolean =>
  onShift && (!pos || nowMs - Date.parse(pos.at) > STALE_MS);

type VisitLike = { schedule: Pick<Schedule, 'target_time' | 'time_limit' | 'result' | 'started_at'>; stage: 'todo' | 'moving' | 'working' | 'done' };

/**
 * 最初の訪問に間に合う一番遅い到着（その日の 0:00 JST からの分）。
 * 時刻の指定（10:00）はその時刻、時間帯（AM・13-15時・〜迄）は終わりから作業時間を引いた時刻（時間帯の始めより前にはしない）。
 * どれかの予定がもう始まっている・結果が入っている（今までの結果報告で進めている）とき、
 * 最初の訪問に時間の指定が無いときは null（注意を出さない）。
 */
export const firstVisitDeadlineMin = (visits: VisitLike[]): number | null => {
  if (visits.length === 0) return null;
  if (visits.some(v => v.stage !== 'todo' || (v.schedule.result || '').trim() !== '' || (v.schedule.started_at || '').trim() !== '')) return null;
  const first = visits[0].schedule;
  const slot = parseTimeSlot(first.target_time);
  if (!slot) return null;
  if (slot.kind === 'at') return slot.from;
  return Math.max(slot.from, slot.to - workMinOf(first));
};

const minToHm = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;

export interface AlertInput {
  /** 勤務開始〜勤務終了の間 */
  onShift: boolean;
  /** 今日、FE のボタンの記録が 1 つでもある */
  hasEvents: boolean;
  /** いちばん新しい位置 */
  pos: { at: string } | null;
  /** 今日の訪問（行く順） */
  visits: VisitLike[];
  /** 見ている日（YYYY-MM-DD・JST） */
  date: string;
  nowMs: number;
}

/** 見出しとカードに出す注意の一文。無ければ null */
export const dmAlertOf = ({ onShift, hasEvents, pos, visits, date, nowMs }: AlertInput): string | null => {
  if (isPositionStale(onShift, pos, nowMs)) {
    return pos
      ? `位置が${formatElapsed(pos.at, nowMs)}届いていません。FE画面が閉じている可能性があります`
      : '勤務中ですが、位置がまだ届いていません。FE画面が閉じている可能性があります';
  }
  if (!hasEvents) {
    const deadline = firstVisitDeadlineMin(visits);
    if (deadline != null) {
      const deadlineMs = Date.parse(`${date}T00:00:00+09:00`) + deadline * 60_000;
      if (nowMs > deadlineMs) return `最初の訪問（${minToHm(deadline)} までに到着）の時刻を過ぎても、勤務開始が押されていません`;
    }
  }
  return null;
};
