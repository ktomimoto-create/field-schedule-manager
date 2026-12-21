import type { Schedule } from '../types';

/**
 * FTS の予定で、担当（対応者）が決まらないまま一定時間たったものを知らせる。
 * - 2026-12-21 上田さん「FTSで名前未設定が10分継続したら気づけるようにわかりやすくして」
 */

/** 何分たったら知らせるか */
export const UNASSIGNED_ALERT_MINUTES = 10;

type Row = Pick<Schedule, 'division' | 'staff_id' | 'staff_name' | 'status' | 'result' | 'created_at' | 'date'>;

/**
 * 担当が決まらないまま何分たったか。知らせる対象でなければ null。
 * 対象: 区分が FTS・対応者が空（id も名前も無い）・キャンセルでない・結果が空・今日か先の日・作ってから 10 分以上
 */
export const unassignedMinutes = (s: Row, nowMs: number, today: string): number | null => {
  if ((s.division || '').trim() !== 'FTS') return null;
  if (s.staff_id !== null && s.staff_id !== undefined) return null;
  if ((s.staff_name || '').trim()) return null;
  if (s.status === 'cancelled') return null;
  if ((s.result || '').trim()) return null;
  if (!s.date || s.date < today) return null;
  const created = Date.parse(s.created_at || '');
  if (!Number.isFinite(created)) return null;
  const minutes = Math.floor((nowMs - created) / 60000);
  return minutes >= UNASSIGNED_ALERT_MINUTES ? minutes : null;
};

/** たった時間の短い書き方（12分・1時間5分・3時間） */
export const formatElapsed = (minutes: number): string => {
  if (minutes < 60) return `${minutes}分`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 || h >= 3 ? `${h}時間` : `${h}時間${m}分`;
};
