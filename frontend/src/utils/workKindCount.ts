import type { Schedule } from '../types';
import { isLrtSchedule } from '../types';
import { isCancelledSchedule } from './result';
import { workTypeKey } from './scheduleDisplay';
import { workTone } from './timeline/workTone';

export interface WorkKindCount {
  /** 障害（種別が 障害・2次） */
  trouble: number;
  /** 依頼者承認済。障害には含めず、別に数える（2026-12-28 上田さん） */
  approved: number;
  /** 工事（種別が 工事・設置。LRT の工事も数える） */
  construction: number;
}

/**
 * 障害・依頼者承認済・工事の件数（2026-12-28 上田さん）。種別の分け方は色分け（workTone）と同じ。
 * - キャンセルは数えない
 * - 同じ仕事を人数分数えない: 同行の行（[__parent_id:）は除き、LRT の工事は同じ日の同じ案件を 1 件にする
 */
export const countWorkKinds = (
  schedules: Pick<Schedule, 'id' | 'date' | 'work_type' | 'status' | 'result' | 'notes' | 'source'>[],
): WorkKindCount => {
  const count: WorkKindCount = { trouble: 0, approved: 0, construction: 0 };
  const lrtJobs = new Set<string>();
  for (const s of schedules) {
    if (isCancelledSchedule(s) || (s.notes || '').includes('[__parent_id:')) continue;
    const tone = workTone(s.work_type);
    if (tone === 'shogai') count.trouble++;
    if (workTypeKey(s.work_type) === 'approved') count.approved++;
    if (tone !== 'koji') continue;
    if (isLrtSchedule(s)) {
      // id は lrt:<案件ID>:<日付>:<スタッフID>。人の部分を除いて数える
      const job = String(s.id).split(':').slice(0, -1).join(':');
      if (lrtJobs.has(job)) continue;
      lrtJobs.add(job);
    }
    count.construction++;
  }
  return count;
};
