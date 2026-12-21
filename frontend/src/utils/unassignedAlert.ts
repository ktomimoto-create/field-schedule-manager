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
 * 対象: 区分が FTS・対応者が空（id も名前も無い）・キャンセルでない・結果が空・今日の予定・作ってから 10 分以上
 * （先の日の予定は、シートから先に入って担当があとで決まるものが多いので対象外。2026-12-21 通知を足したときに 12/23 の 3 件が鳴ったため）
 */
export const unassignedMinutes = (s: Row, nowMs: number, today: string): number | null => {
  if ((s.division || '').trim() !== 'FTS') return null;
  if (s.staff_id !== null && s.staff_id !== undefined) return null;
  if ((s.staff_name || '').trim()) return null;
  if (s.status === 'cancelled') return null;
  if ((s.result || '').trim()) return null;
  if (s.date !== today) return null;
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

/** 知らせる予定（担当が決まらないまま 10 分以上）のうち、まだ知らせていないもの。長くたったものから */
export const pickNewUnassigned = <S extends Row & { id: number | string }>(
  schedules: S[],
  notified: ReadonlySet<number>,
  nowMs: number,
  today: string,
): { id: number; minutes: number; schedule: S }[] =>
  schedules
    .map(s => ({ id: Number(s.id), minutes: unassignedMinutes(s, nowMs, today), schedule: s }))
    .filter((x): x is { id: number; minutes: number; schedule: S } => x.minutes !== null && Number.isFinite(x.id) && !notified.has(x.id))
    .sort((a, b) => b.minutes - a.minutes);

const NOTIFIED_KEY = 'field_app_unassigned_notified';

/** 今日もう知らせた予定の id（この端末に覚える。日が変わったら空に戻す） */
export const readNotifiedUnassigned = (today: string): Set<number> => {
  try {
    const raw = JSON.parse(localStorage.getItem(NOTIFIED_KEY) || 'null') as { date?: string; ids?: number[] } | null;
    return new Set(raw && raw.date === today && Array.isArray(raw.ids) ? raw.ids : []);
  } catch {
    return new Set();
  }
};

export const saveNotifiedUnassigned = (today: string, ids: Iterable<number>): void => {
  try {
    localStorage.setItem(NOTIFIED_KEY, JSON.stringify({ date: today, ids: [...new Set(ids)] }));
  } catch {
    // 保存できなくても動かす（読み込み直すとまた知らせる）
  }
};
