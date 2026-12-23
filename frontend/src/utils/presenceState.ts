/**
 * オンライン・退席中・オフラインの決め方（2026-12-23 上田さん「15分未操作なら退席中、それ以降未操作ならオフライン」）。
 * 操作 = クリック・キー・タッチ・ホイール・タブに戻る（2 時間の自動ログアウトと同じ数え方。マウスを動かしただけは数えない）。
 * 画面を閉じた・ログアウトした人は presence から消えるので、すぐオフラインになる。
 */
export type PresenceState = 'online' | 'away' | 'offline';

export const AWAY_AFTER_MS = 15 * 60 * 1000;
export const OFFLINE_AFTER_MS = 30 * 60 * 1000;

export const PRESENCE_LABEL: Record<PresenceState, string> = {
  online: 'オンライン',
  away: '退席中',
  offline: 'オフライン',
};

export function presenceStateAt(lastActiveAt: number, now: number): PresenceState {
  const idle = now - lastActiveAt;
  if (idle >= OFFLINE_AFTER_MS) return 'offline';
  if (idle >= AWAY_AFTER_MS) return 'away';
  return 'online';
}

/** 開いている 1 つのタブ。state・activeAt は知らせが届いたタブだけ（無ければオンライン） */
export interface OnlinePresence {
  email?: string | null;
  name?: string | null;
  state?: PresenceState;
  /** 最後に操作した時刻（ミリ秒） */
  activeAt?: number;
}

export interface PersonPresence {
  state: PresenceState;
  activeAt: number | null;
}

const RANK: Record<PresenceState, number> = { online: 2, away: 1, offline: 0 };

/** 古い画面（state を送らない）は、開いていればオンラインとみなす */
export const stateOfPresence = (p: OnlinePresence): PresenceState =>
  p.state && p.state in RANK ? p.state : 'online';

/** 同じ人の複数のタブ・端末は、いちばん動いているものに合わせる */
export function mergePresence(a: PersonPresence | undefined, p: OnlinePresence): PersonPresence {
  const b: PersonPresence = { state: stateOfPresence(p), activeAt: typeof p.activeAt === 'number' ? p.activeAt : null };
  if (!a) return b;
  return {
    state: RANK[b.state] > RANK[a.state] ? b.state : a.state,
    activeAt: a.activeAt == null ? b.activeAt : b.activeAt == null ? a.activeAt : Math.max(a.activeAt, b.activeAt),
  };
}

const normEmail = (v: string | null | undefined) => (v || '').toLowerCase().trim();

/** メール（小文字・前後の空白なし）→ その人の状態。載っていない人は画面を開いていない */
export function presenceByEmail(presences: OnlinePresence[]): Map<string, PersonPresence> {
  const m = new Map<string, PersonPresence>();
  for (const p of presences) {
    const e = normEmail(p.email);
    if (e) m.set(e, mergePresence(m.get(e), p));
  }
  return m;
}

export const presenceOf = (m: Map<string, PersonPresence>, email: string | null | undefined): PersonPresence =>
  m.get(normEmail(email)) ?? { state: 'offline', activeAt: null };
