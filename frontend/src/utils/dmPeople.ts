import type { Schedule, Staff } from '../types'
import { isOutsourceStaff } from './laneOrder'
import { isConsignment } from './remainingCount'

/**
 * 動態マップに出す担当。左の一覧（担当ごとの行）は名簿の人だけなので、
 * 名簿にいない担当名だけの予定（東洋実業などの委託）は地図にも出さない（2026-12-21 上田さん）。
 * 区分が委託の予定と、名簿の委託の人（FE武田など）は、地図の「委託」を押したときだけ、一覧と地図の両方に出す（isConsignVisit。2026-12-29 上田さん）。
 * 出さないと一覧に無い人のピンだけが残り、遠い予定（札幌など）で地図の最初の広さも引いてしまう。
 */
export function mapStaffOf<T extends Pick<Staff, 'id'>>(
  s: Pick<Schedule, 'staff_id' | 'staff_name'>,
  staff: T[],
): T | undefined {
  if (s.staff_id == null) return undefined
  return staff.find(st => st.id === s.staff_id)
}

/** 名簿にいない委託の予定なら、その会社・人の名前（空なら「担当なし」）。それ以外は null */
export function consignNameOf(
  s: Pick<Schedule, 'staff_id' | 'staff_name' | 'division' | 'work_type'>,
  staff: Pick<Staff, 'id'>[],
): string | null {
  if (mapStaffOf(s, staff) || !isConsignment(s)) return null
  return (s.staff_name || '').trim() || '担当なし'
}

/** 「委託」を押したときだけ出す予定か（名簿の委託の人の予定と、名簿にいない委託の予定） */
export function isConsignVisit(
  s: Pick<Schedule, 'staff_id' | 'staff_name' | 'division' | 'work_type'>,
  staff: Staff[],
): boolean {
  const member = mapStaffOf(s, staff)
  return member ? isOutsourceStaff(member) : consignNameOf(s, staff) != null
}

const consignIds = new Map<string, number>()
/**
 * 一覧の行は名簿の id で引くので、名簿にいない委託には負の番号を付ける（DB の id とは重ならない）。
 * 同じ名前は、日を変えても同じ番号になる（開いた行・選んだ行が別の会社に移らない）
 */
export function consignIdOf(name: string): number {
  if (!consignIds.has(name)) consignIds.set(name, -(consignIds.size + 1))
  return consignIds.get(name)!
}
