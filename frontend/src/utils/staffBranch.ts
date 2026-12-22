import { branchFromDepartment, isOsakaDefaultEmail, resolveStaffBranch, type Branch, type Staff } from '../types';

export { OSAKA_DEFAULT_EMAILS, isOsakaDefaultEmail } from '../types';

// エンジ名簿（Employee Master の profiles）の 1 行のうち、拠点の判定に使う項目
export interface ProfileForBranch {
  email?: string | null;
  employee_id?: string | number | null;
  display_name?: string | null;
  department?: string | null;
}

// 人の情報カード・アイコンに使うエンジ名簿の 1 行（予定表のメンバーにいない人にも使う）
export interface ProfileCard extends ProfileForBranch {
  avatar_url?: string | null;
  section?: string | null;
  telephone?: string | null;
}

interface StaffKey {
  name?: string | null;
  email?: string | null;
  employee_code?: string | null;
}

const normCode = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const normEmail = (v: string | null | undefined) => (v || '').toLowerCase().trim();
const normName = (v: string | null | undefined) => (v || '').replace(/[\s\u3000]/g, '');

// 名簿の人に当たるエンジ名簿の行を探す。社員番号 → メール → 氏名（空白を除いて一致し、1 人だけのとき）の順
export function makeProfileMatcher<P extends ProfileForBranch>(profiles: P[]) {
  const byCode = new Map<string, P>();
  const byEmail = new Map<string, P>();
  const byName = new Map<string, P[]>();
  for (const p of profiles) {
    const code = normCode(p.employee_id);
    if (code) byCode.set(code, p);
    const email = normEmail(p.email);
    if (email) byEmail.set(email, p);
    const name = normName(p.display_name);
    if (name) byName.set(name, [...(byName.get(name) || []), p]);
  }
  return (st: StaffKey): P | undefined => {
    const code = normCode(st.employee_code);
    if (code && byCode.has(code)) return byCode.get(code);
    const email = normEmail(st.email);
    if (email && byEmail.has(email)) return byEmail.get(email);
    const sameName = byName.get(normName(st.name));
    return sameName && sameName.length === 1 ? sameName[0] : undefined;
  };
}

// 名簿の人の拠点をエンジ名簿の部署から決める。判定できなければ undefined（呼び出し側の既定に任せる）
export function staffBranchFromProfiles(st: StaffKey, match: (st: StaffKey) => ProfileForBranch | undefined): Branch | undefined {
  return branchFromDepartment(match(st)?.department) ?? (isOsakaDefaultEmail(st.email) ? 'osaka' : undefined);
}

// 東京・大阪をまだ選んだことがない予定管理者・開発者を、大阪の画面で開くか。
// 名簿の拠点（エンジ名簿の部署から決めたもの）が西なら大阪。名簿に当たらなくても OSAKA_DEFAULT_EMAILS にあれば大阪
export function opensInOsaka(matched: Pick<Staff, 'branch' | 'email'> | undefined, loginEmail: string | null | undefined): boolean {
  if (matched && resolveStaffBranch(matched as Staff) === 'osaka') return true;
  return isOsakaDefaultEmail(loginEmail);
}

// 予定表のメンバー（staff）にいない人の名前（シートからは「近藤」のように苗字だけで入ることもある）から、
// エンジ名簿の人を探す。拠点（部署から決めたもの）が同じ人の中で、氏名が一致する人、無ければ氏名がその名前で始まる人が
// 1 人だけのときに返す。2 人以上いれば決めない（2026-12-22 上田さん「近藤て、東京ならアイコン出せるのでは」）
export function findProfileInBranch<P extends ProfileForBranch>(
  profiles: P[],
  name: string | null | undefined,
  branch: Branch,
): P | undefined {
  const n = normName(name);
  if (!n) return undefined;
  const inBranch = profiles.filter(p => branchFromDepartment(p.department) === branch);
  const exact = inBranch.filter(p => normName(p.display_name) === n);
  if (exact.length > 0) return exact.length === 1 ? exact[0] : undefined;
  const head = inBranch.filter(p => normName(p.display_name).startsWith(n));
  return head.length === 1 ? head[0] : undefined;
}
