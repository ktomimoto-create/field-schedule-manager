import type { Schedule } from '../../types'
import { isAddedSchedule } from '../../utils/addedSchedule'

/** 物件名の横に出す「追加」（あとから足した予定）。追加でなければ何も出さない */
export function AddedBadge({ schedule }: { schedule: Pick<Schedule, 'box' | 'created_by'> }) {
  if (!isAddedSchedule(schedule)) return null
  return (
    <span className="added-badge" title="あとから追加した予定（行動予定表の BOX が「追加」、またはアプリの「予定を追加」で入れたもの）">
      追加
    </span>
  )
}
