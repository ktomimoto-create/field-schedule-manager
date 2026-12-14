import { supabase } from '../supabaseClient'
import { todayJst } from './timeline/dates'

/** 月間予定表の灰色の行の名残（予定ではない。元の日のいちばん下に灰色の行で出す） */
export interface SheetRemnant {
  id: number
  work_date: string
  label: string // 移動済み / キャンセル / 戻し
  moved_to: string | null
  unit_number: string | null
  property_name: string | null
  work_type: string | null
  staff_text: string | null
  sort_order: number
  cells: Record<string, string> | null // シートの行の各欄（列の名前は schedules と同じ）
}

export type SheetNoticeKind = 'write_in_daily' | 'enter_in_system' | 'handed_over' | 'sheet_entry_needed'

/** シート取り込みのお知らせ */
export interface SheetNotice {
  id: number
  created_at: string
  work_date: string
  kind: SheetNoticeKind
  schedule_id: number | null
  message: string
}

export function groupRemnantsByDate(items: SheetRemnant[]): Record<string, SheetRemnant[]> {
  const out: Record<string, SheetRemnant[]> = {}
  for (const r of items) (out[r.work_date] ??= []).push(r)
  for (const list of Object.values(out)) list.sort((a, b) => a.sort_order - b.sort_order)
  return out
}

/** 備考の列に入れる文: 「12/7へ移動」/「キャンセル」/「戻し」 */
export function remnantNote(r: SheetRemnant): string {
  return r.label === '移動済み' && r.moved_to ? `${r.moved_to}へ移動` : r.label
}

/** 灰色の行の 1 つの欄の文字。備考は remnantNote を先頭に、元の備考を後ろに付ける。所要時間（シートに無い）は空 */
export function remnantCell(r: SheetRemnant, field: string): string {
  if (field === 'notes') return [remnantNote(r), r.cells?.notes].filter(Boolean).join('　')
  if (field === 'time_limit') return ''
  return r.cells?.[field] ?? ''
}

/**
 * 月間予定の表で、名残（移動済み・キャンセル・戻し）を入れる位置（その日の予定の並びの何番目の手前か）。
 * 予定の並びの下の方には、未定の空き行（id が temp-unassigned…）とキャンセルの予定が来るので、その手前（= 実際の予定のすぐ下）に入れる。
 */
export function remnantInsertAt(daySchedules: { id: number | string; status?: string | null }[]): number {
  const i = daySchedules.findIndex(s => String(s.id).startsWith('temp-unassigned') || s.status === 'cancelled')
  return i === -1 ? daySchedules.length : i
}

/**
 * 月間予定の表で、その日の上から visualIndex 行目に何を出すか。
 * 予定の並びの insertAt 番目の手前に名残を入れ、残りの予定はその下へずらし、その下を空の行にする。
 * schedule の index は予定の並びの番号のまま（選択・貼り付けが使う行の番号を変えない）。
 */
export function dayRowSlot(visualIndex: number, insertAt: number, scheduleCount: number, remnantCount: number):
  { kind: 'schedule'; index: number } | { kind: 'remnant'; index: number } | { kind: 'empty' } {
  if (visualIndex < insertAt) return { kind: 'schedule', index: visualIndex }
  if (visualIndex < insertAt + remnantCount) return { kind: 'remnant', index: visualIndex - insertAt }
  if (visualIndex < scheduleCount + remnantCount) return { kind: 'schedule', index: visualIndex - remnantCount }
  return { kind: 'empty' }
}

export async function fetchRemnants(from: string, to: string): Promise<SheetRemnant[]> {
  const { data, error } = await supabase.from('fsm_sheet_remnants').select('*').gte('work_date', from).lte('work_date', to)
  if (error) throw error
  return (data ?? []) as SheetRemnant[]
}

/** まだ確認していないお知らせ。過ぎた日（今日より前）の分は出さない */
export async function fetchOpenNotices(now: Date = new Date()): Promise<SheetNotice[]> {
  const { data, error } = await supabase
    .from('fsm_sheet_notices')
    .select('id, created_at, work_date, kind, schedule_id, message')
    .is('resolved_at', null)
    .gte('work_date', todayJst(now))
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw error
  return (data ?? []) as SheetNotice[]
}

export async function resolveNotice(id: number): Promise<void> {
  const { error } = await supabase.rpc('fsm_resolve_notice', { p_id: id })
  if (error) throw error
}
