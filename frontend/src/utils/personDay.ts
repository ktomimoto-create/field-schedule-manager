import type { Schedule, Staff } from '../types';
import { findScheduleStaff, findStaffByName, splitCoWorkers } from '../types';

/** 人の情報カードに出す、その日の予定の件数 */
export interface PersonDayCount {
  /** 対応者として入っている予定 */
  lead: number;
  /** そのうち結果が完了 */
  leadDone: number;
  /** 同行者として入っている予定 */
  co: number;
}

const isDone = (s: Schedule) => (s.result || '').trim() === '完了';
const norm = (v: string | null | undefined) => (v || '').replace(/[\s\u3000]/g, '');

/**
 * その日の予定（休暇・全体事項を除いたもの）から、その人の件数を数える。
 * 対応者は staff_id で（無ければ対応者名で。委託の行は名前が完全に一致するときだけ）、同行者は同行者の欄の名前で当てる。キャンセルは数えない。
 */
export const personDayCount = (
  daySchedules: Schedule[],
  staff: Staff[],
  member: Staff | undefined,
  name: string,
): PersonDayCount => {
  const out: PersonDayCount = { lead: 0, leadDone: 0, co: 0 };
  const target = norm(name);
  const isMe = (st: Staff | undefined, raw: string | null | undefined) =>
    member ? st?.id === member.id : !st && norm(raw) !== '' && norm(raw) === target;

  for (const s of daySchedules) {
    if (s.status === 'cancelled' || (s.result || '').trim() === 'キャンセル') continue;
    const leadStaff = findScheduleStaff(staff, s);
    if (isMe(leadStaff, s.staff_name)) {
      out.lead++;
      if (isDone(s)) out.leadDone++;
      continue;
    }
    const coNames = splitCoWorkers(s.co_worker, staff);
    if (coNames.some(n => isMe(findStaffByName(staff, n), n))) out.co++;
  }
  return out;
};
