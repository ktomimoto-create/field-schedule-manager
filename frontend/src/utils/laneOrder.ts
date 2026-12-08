import type { Staff } from '../types';

/** カード表示・時間軸の担当行（どちらも同じ順に並べる） */
export type LaneLike = { name: string; member?: Staff; course: number };

/** 委託（名簿のコース 90 番台、または社員番号の無い人。例: FE武田・FR岡崎） */
export const isOutsourceStaff = (m: Staff): boolean =>
  Number(m.default_course) >= 90 || !(m.employee_code || '').trim();

/**
 * 行のまとまり
 * 0: 社員で写真あり → 1: 社員で写真なし → 2: 名簿の委託 → 3: 名簿に無い協力会社など → 4: 担当未定
 */
export const laneRank = (l: LaneLike, unassigned: string): number => {
  if (l.member) {
    if (isOutsourceStaff(l.member)) return 2;
    return l.member.avatar_url ? 0 : 1;
  }
  return l.name === unassigned ? 4 : 3;
};

const codeOf = (l: LaneLike) => (l.member?.employee_code || '').trim();

/** 社員番号の順（000368 < 100105 < 500001）。番号の無い人は後ろ */
const compareCode = (a: string, b: string): number => {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return a.localeCompare(b, 'ja', { numeric: true });
};

/** 社員（写真あり→なし）は社員番号順、委託・協力会社はコース順→名前順 */
export const compareLanes = (unassigned: string) => (a: LaneLike, b: LaneLike): number => {
  const ra = laneRank(a, unassigned);
  const rb = laneRank(b, unassigned);
  if (ra !== rb) return ra - rb;
  if (ra <= 1) {
    const c = compareCode(codeOf(a), codeOf(b));
    if (c !== 0) return c;
  }
  return a.course - b.course || a.name.localeCompare(b.name, 'ja');
};

const courseOf = (m: Staff) => {
  const n = Number(m.default_course);
  return String(m.default_course ?? '').trim() !== '' && Number.isFinite(n) ? n : Infinity;
};

/** 名簿（マスタ管理）の並び: 社員は社員番号順（追加した順ではなく）、そのあと委託をコース順→名前順 */
export const compareStaffByCode = (a: Staff, b: Staff): number => {
  const oa = isOutsourceStaff(a) ? 1 : 0;
  const ob = isOutsourceStaff(b) ? 1 : 0;
  if (oa !== ob) return oa - ob;
  if (!oa) {
    const c = compareCode((a.employee_code || '').trim(), (b.employee_code || '').trim());
    if (c !== 0) return c;
  }
  return courseOf(a) - courseOf(b) || a.name.localeCompare(b.name, 'ja');
};
