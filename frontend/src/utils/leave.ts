import type { Schedule } from '../types';

/**
 * その人の休み（種別「休暇」で、人が付いている予定）か。
 * 人が付いていない「休暇」は休みとして数えず、ふつうの予定として表に出す。
 * 2026-12-22 上田さん「大阪に、公休 不明がいるよ」: 物件・号機・依頼番号の入った作業の予定（id 6202）が
 * 種別だけ「休暇」・対応者が空で作られ、公休の欄に「不明」と出て、表からは消えていた。
 */
export const isPersonalLeave = (s: Pick<Schedule, 'work_type' | 'staff_id' | 'staff_name'>): boolean =>
  s.work_type === '休暇' && (s.staff_id != null || !!(s.staff_name || '').trim());
