import type { Schedule } from '../types';

/** 委託の予定（行動予定表の区分が「委託」、または種別が「委託」） */
export const isConsignment = (s: Pick<Schedule, 'division' | 'work_type'>): boolean =>
  (s.division || '').trim() === '委託' || (s.work_type || '').trim() === '委託';

/**
 * 本日の残件数: 休暇・キャンセルを除いた予定のうち、完了していないもの。
 * 委託は既定では数えない（includeConsignment で数えるよう切り替える）。total も同じ対象で数える。
 */
export const countRemaining = (
  daySchedules: Pick<Schedule, 'division' | 'work_type' | 'result' | 'status'>[],
  includeConsignment: boolean
): { remaining: number; total: number } => {
  const target = daySchedules.filter(
    s => s.work_type !== '休暇' && s.status !== 'cancelled' && (includeConsignment || !isConsignment(s))
  );
  return { remaining: target.filter(s => s.result !== '完了').length, total: target.length };
};
