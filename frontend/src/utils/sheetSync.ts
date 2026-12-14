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
 * 月間予定の表で、その日の rowIndex 行目に何を出すか。
 * 予定の行のすぐ下に名残（移動済み・キャンセル・戻し）を置き、その下を空の行にする
 * （表の行数はいちばん行の多い日に合わせるので、名残を表の最下段に置くと、ほかの日の行が多いときに下へ行き過ぎて気づけない）。
 */
export function dayRowSlot(rowIndex: number, scheduleCount: number, remnantCount: number):
  { kind: 'schedule'; index: number } | { kind: 'remnant'; index: number } | { kind: 'empty' } {
  if (rowIndex < scheduleCount) return { kind: 'schedule', index: rowIndex }
  const r = rowIndex - scheduleCount
  if (r < remnantCount) return { kind: 'remnant', index: r }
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
