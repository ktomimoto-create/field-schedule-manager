// マスタ管理（開発者だけ）の「最終ログイン」= Waypoint を最後に開いていた（オンラインだった）時刻。
// 値は sql/last_login.sql の fsm_staff_last_logins() から読む（2026-12-22 からは last_seen_at）

export interface LastLoginRow {
  email: string | null;
  /** 最後にサインインし直した時刻（パスワード・Microsoft） */
  last_sign_in_at: string | null;
  /** 最後に開いていた時刻（2026-12-22 版の関数から。古い版の関数には無い） */
  last_seen_at?: string | null;
}

const normEmail = (v: string | null | undefined) => (v || '').toLowerCase().trim();

// メール（小文字・前後の空白なし）→ 最終ログインの時刻
export function lastLoginMap(rows: LastLoginRow[]): Map<string, string | null> {
  const m = new Map<string, string | null>();
  for (const r of rows) {
    const e = normEmail(r.email);
    // 新しい関数なら最後に開いていた時刻、まだ古い関数ならサインインの時刻
    if (e) m.set(e, r.last_seen_at !== undefined ? r.last_seen_at : r.last_sign_in_at);
  }
  return m;
}

export const lastLoginOf = (m: Map<string, string | null>, email: string | null | undefined) =>
  m.get(normEmail(email)) ?? null;

// 日本時間の年・月・日・時・分
const jstParts = (d: Date) => {
  const j = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return { y: j.getUTCFullYear(), mo: j.getUTCMonth() + 1, d: j.getUTCDate(), h: j.getUTCHours(), mi: j.getUTCMinutes() };
};
const dayKey = (p: { y: number; mo: number; d: number }) => p.y * 10000 + p.mo * 100 + p.d;
const pad2 = (n: number) => String(n).padStart(2, '0');

// 今日 16:05 / 昨日 09:30 / 12/4 08:45 / 2025/11/30。記録が無い・読めないときは null
export function formatLastLogin(iso: string | null | undefined, now: Date = new Date()): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const p = jstParts(at);
  const n = jstParts(now);
  const y = jstParts(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const hm = `${pad2(p.h)}:${pad2(p.mi)}`;
  if (dayKey(p) === dayKey(n)) return `今日 ${hm}`;
  if (dayKey(p) === dayKey(y)) return `昨日 ${hm}`;
  if (p.y === n.y) return `${p.mo}/${p.d} ${hm}`;
  return `${p.y}/${p.mo}/${p.d}`;
}

// ツールチップ用の正確な時刻（日本時間）
export function lastLoginTitle(iso: string | null | undefined): string {
  if (!iso) return 'ログインの記録がありません';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return 'ログインの記録がありません';
  const p = jstParts(at);
  return `最後に Waypoint を開いていた時刻 ${p.y}/${p.mo}/${p.d} ${pad2(p.h)}:${pad2(p.mi)}`;
}

// いまオンライン（Waypoint を開いている）人のメール（小文字・前後の空白なし）
export function onlineEmailSet(presences: { email?: string | null }[]): Set<string> {
  const s = new Set<string>();
  for (const p of presences) {
    const e = normEmail(p.email);
    if (e) s.add(e);
  }
  return s;
}

export const isOnlineNow = (online: Set<string> | undefined, email: string | null | undefined) =>
  !!online && online.has(normEmail(email));
