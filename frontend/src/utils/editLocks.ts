import { presenceOf, type PersonPresence } from './presenceState';

/** ほかの人が編集中の予定（schedules-presence で届いた 1 件） */
export interface EditLock {
  userEmail: string;
  userName: string;
  startedAt: number;
  sessionId?: string;
  mode?: string;
  /** この画面が、この印を最初に受け取った時刻（送った側の時計は使わない） */
  seenAt: number;
}

/** 印を受け取ってから、いない人かどうかを決めるまで待つ時間（編集中の印と在席の一覧は別々に届くため） */
export const LOCK_GRACE_MS = 20 * 1000;

/**
 * もう Waypoint を開いていない人の印の予定番号。
 * 2026-12-29 上田さん「渡部いないのに編集中になってる」→ 在席の一覧にいない・オフラインの人の印は出さない。
 * 在席の一覧がまだ届いていないとき・メールの無い印は、判断できないのでそのまま出す
 */
export function staleLockIds(
  locks: Record<number, EditLock>,
  presence: Map<string, PersonPresence> | null,
  now: number,
): number[] {
  if (!presence) return [];
  return Object.entries(locks)
    .filter(([, l]) => l.userEmail && now - l.seenAt >= LOCK_GRACE_MS && presenceOf(presence, l.userEmail).state === 'offline')
    .map(([id]) => Number(id));
}
