import type { Schedule, Staff } from '../types'

/**
 * 動態マップに出す担当。左の一覧（担当ごとの行）は名簿の人だけなので、
 * 名簿にいない担当名だけの予定（東洋実業などの委託）は地図にも出さない（2026-12-21 上田さん）。
 * 出さないと一覧に無い人のピンだけが残り、遠い予定（札幌など）で地図の最初の広さも引いてしまう。
 */
export function mapStaffOf<T extends Pick<Staff, 'id'>>(
  s: Pick<Schedule, 'staff_id' | 'staff_name'>,
  staff: T[],
): T | undefined {
  if (s.staff_id == null) return undefined
  return staff.find(st => st.id === s.staff_id)
}
