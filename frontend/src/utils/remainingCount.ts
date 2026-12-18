import { isLrtSchedule, type Schedule, type Staff } from '../types';
import { isOfficeNotice } from './dayNotices';
import { isResultClosed } from './result';
import { isOutsourceStaff } from './laneOrder';

/** 委託の予定（行動予定表の区分が「委託」、または種別が「委託」） */
export const isConsignment = (s: Pick<Schedule, 'division' | 'work_type'>): boolean =>
  (s.division || '').trim() === '委託' || (s.work_type || '').trim() === '委託';

/**
 * 本日の残件数: 休暇・キャンセルを除いた予定のうち、済んでいない（結果が完了・NG・キャンセルでない）もの。
 * 委託は既定では数えない（includeConsignment で数えるよう切り替える）。total も同じ対象で数える。
 * LRT（工事進行管理）から読み込んだ予定は予定表の仕事ではないので数えない。
 */
export const countRemaining = (
  daySchedules: (Pick<Schedule, 'division' | 'work_type' | 'result' | 'status'> & Partial<Pick<Schedule, 'id' | 'source'>>)[],
  includeConsignment: boolean
): { remaining: number; total: number } => {
  const target = daySchedules.filter(
    s => !isLrtSchedule(s) && s.work_type !== '休暇' && !isOfficeNotice(s) && s.status !== 'cancelled' && (includeConsignment || !isConsignment(s))
  );
  return { remaining: target.filter(s => !isResultClosed(s.result)).length, total: target.length };
};

/** 予定表の区分のまとまり: FTS・委託・未定（キャンセル、または区分が空の行） */
export type DivisionGroup = 'fts' | 'consign' | 'undecided';

export const divisionGroupOf = (s: Pick<Schedule, 'division' | 'work_type' | 'status'>): DivisionGroup => {
  if (s.status === 'cancelled' || !(s.division || '').trim() || (s.division || '').trim() === '未定') return 'undecided';
  if (isConsignment(s)) return 'consign';
  return 'fts';
};

/** 区分の絞り込み（'all' または 'fts+consign' のように + でつないだ組み合わせ） */
export const DIVISION_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: 'all', label: 'すべての区分' },
  { value: 'fts', label: 'FTS' },
  { value: 'consign', label: '委託' },
  { value: 'undecided', label: '未定' },
  { value: 'fts+consign', label: 'FTS＋委託' },
  { value: 'fts+undecided', label: 'FTS＋未定' },
  { value: 'consign+undecided', label: '委託＋未定' },
];

export const matchesDivisionFilter = (s: Pick<Schedule, 'division' | 'work_type' | 'status'>, filter: string): boolean =>
  filter === 'all' || filter.split('+').includes(divisionGroupOf(s));

/**
 * 月間予定（日付並列カレンダーグリッド）の区分の絞り込みで、その行を出すか。
 * - 休暇・社内予定・全体事項（isOfficeNotice）は、区分に関係なく出す（休みの人・全体事項が見えなくならないように）
 * - 画面で作るフリーの行（id が temp-）は、担当者が委託（isOutsourceStaff）なら委託、それ以外は FTS として扱う
 * - 担当未定の空き行（temp-unassigned-）は「未定」として扱う
 * - そのほかの予定は行動予定表と同じ divisionGroupOf で決める
 */
export const keepRowForDivision = (
  s: Pick<Schedule, 'id' | 'division' | 'work_type' | 'status' | 'staff_id'> & Partial<Pick<Schedule, 'property_name' | 'staff_name' | 'description'>>,
  filter: string,
  internalWorkTypes: string[],
  staff: Staff[]
): boolean => {
  if (filter === 'all') return true;
  const groups = filter.split('+');
  if (s.work_type === '休暇' || (s.work_type && internalWorkTypes.includes(s.work_type))) return true;
  if (isOfficeNotice(s)) return true;
  if (typeof s.id === 'string' && s.id.startsWith('temp-')) {
    if (s.id.startsWith('temp-unassigned-')) return groups.includes('undecided');
    const member = staff.find(st => st.id === s.staff_id);
    return groups.includes(member && isOutsourceStaff(member) ? 'consign' : 'fts');
  }
  return groups.includes(divisionGroupOf(s));
};
