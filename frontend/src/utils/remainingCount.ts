import { isLrtSchedule, type Schedule } from '../types';
import { isOfficeNotice } from './dayNotices';
import { isResultClosed } from './result';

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
