import type { Staff } from '../types';
import { getShortName, isOsakaDefaultEmail, resolveStaffBranch } from '../types';
import { mergePresence, type OnlinePresence, type PersonPresence, type PresenceState } from './presenceState';

/**
 * いま Waypoint を開いている人（Realtime の presence）を、東（東京）と西（大阪）に分けてまとめる。
 * 2026-12-21 上田さん「現在オンラインの人をアイコン見れるように出してほしい（西と東は分けて）」
 * - 同じ人が複数のタブ・端末で開いていても 1 人にする（メールでまとめる。メールが無ければ名前）
 * - 名簿（staff）にいる人は名簿の顔写真・拠点を使う。いない人は送られてきた名前と、メールで拠点を決める
 * - 並びは名前の順（自分も入れる）
 * - 退席中（15 分操作なし）の人は残し、オフライン（30 分操作なし）の人は出さない（2026-12-23）
 */

export interface OnlinePerson {
  key: string;
  email: string;
  name: string;
  shortName: string;
  member?: Staff;
  isMe: boolean;
  state: PresenceState;
  /** 最後に操作した時刻（退席中のとき）。古い画面からは来ないので null */
  activeAt: number | null;
}

export interface OnlineGroups {
  east: OnlinePerson[];
  west: OnlinePerson[];
}

export function groupOnline(presences: OnlinePresence[], staff: Staff[], myEmail?: string | null): OnlineGroups {
  const me = (myEmail || '').toLowerCase().trim();
  const seen = new Map<string, { person: OnlinePerson; west: boolean }>();
  const status = new Map<string, PersonPresence>();
  for (const p of presences) {
    const email = (p.email || '').toLowerCase().trim();
    const rawName = (p.name || '').trim();
    const key = email || (rawName ? `name:${rawName}` : '');
    if (!key) continue;
    status.set(key, mergePresence(status.get(key), p));
    if (seen.has(key)) continue;
    const member = email ? staff.find(s => (s.email || '').toLowerCase().trim() === email) : undefined;
    const name = member?.name || rawName || email.split('@')[0];
    const west = member ? resolveStaffBranch(member) === 'osaka' : isOsakaDefaultEmail(email);
    seen.set(key, {
      person: { key, email, name, shortName: getShortName(name) || name, member, isMe: !!me && email === me, state: 'online', activeAt: null },
      west,
    });
  }
  const all = [...seen.values()]
    .map(x => ({ ...x, person: { ...x.person, ...status.get(x.person.key) } }))
    .filter(x => x.person.state !== 'offline');
  const byName = (a: OnlinePerson, b: OnlinePerson) => a.name.localeCompare(b.name, 'ja');
  return {
    east: all.filter(x => !x.west).map(x => x.person).sort(byName),
    west: all.filter(x => x.west).map(x => x.person).sort(byName),
  };
}
