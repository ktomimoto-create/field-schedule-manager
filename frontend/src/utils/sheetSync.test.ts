import { describe, it, expect, vi } from 'vitest'
vi.mock('../supabaseClient', () => ({ supabase: {} }))
import { supabase } from '../supabaseClient'
import { groupRemnantsByDate, remnantNote, remnantCell, fetchOpenNotices, dayRowSlot, type SheetRemnant } from './sheetSync'

const rem = (over: Partial<SheetRemnant>): SheetRemnant => ({
  id: 1, work_date: '2026-12-09', label: '移動済み', moved_to: '12/7', unit_number: '932',
  property_name: '物件G', work_type: '障害', staff_text: '12/7へ', sort_order: 1,
  cells: { unit_number: '932', property_name: '物件G', work_type: '障害', description: '扉の確認', staff_name: '12/7へ', notes: '鍵は管理人室' },
  ...over,
})

describe('groupRemnantsByDate', () => {
  it('日付ごとにまとめ、シートの並び順にそろえる', () => {
    const out = groupRemnantsByDate([
      rem({ id: 2, sort_order: 2 }), rem({ id: 1, sort_order: 1 }), rem({ id: 3, work_date: '2026-12-10' }),
    ])
    expect(out['2026-12-09'].map(r => r.id)).toEqual([1, 2])
    expect(out['2026-12-10'].map(r => r.id)).toEqual([3])
  })
})

describe('remnantNote', () => {
  it('移動済みは「12/7へ移動」、キャンセル・戻しはそのまま', () => {
    expect(remnantNote(rem({}))).toBe('12/7へ移動')
    expect(remnantNote(rem({ label: 'キャンセル', moved_to: null }))).toBe('キャンセル')
    expect(remnantNote(rem({ label: '戻し', moved_to: null }))).toBe('戻し')
  })
})

describe('remnantCell', () => {
  it('各欄はシートの文字。備考は「12/7へ移動」を先頭に、元の備考を後ろに付ける。所要時間は空', () => {
    expect(remnantCell(rem({}), 'property_name')).toBe('物件G')
    expect(remnantCell(rem({}), 'staff_name')).toBe('12/7へ')
    expect(remnantCell(rem({}), 'notes')).toBe('12/7へ移動　鍵は管理人室')
    expect(remnantCell(rem({}), 'time_limit')).toBe('')
    expect(remnantCell(rem({ cells: null }), 'notes')).toBe('12/7へ移動')
  })
})

describe('fetchOpenNotices', () => {
  it('まだ確認していない、今日（日本時間）以降の日のお知らせだけを読む', async () => {
    const calls: unknown[][] = []
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'is', 'gte', 'order']) chain[m] = (...a: unknown[]) => { calls.push([m, ...a]); return chain }
    chain.limit = async () => ({ data: [], error: null })
    ;(supabase as unknown as { from: unknown }).from = (t: string) => { calls.push(['from', t]); return chain }
    // 2026-12-10 23:30 UTC = 日本時間 12/11 8:30
    await fetchOpenNotices(new Date('2026-12-10T23:30:00Z'))
    expect(calls).toContainEqual(['from', 'fsm_sheet_notices'])
    expect(calls).toContainEqual(['is', 'resolved_at', null])
    expect(calls).toContainEqual(['gte', 'work_date', '2026-12-11'])
  })
})

describe('dayRowSlot', () => {
  it('予定の行のすぐ下に名残を置き、その下を空の行にする（ほかの日の行数に引きずられない）', () => {
    // 予定 2 件・名残 2 件・表の行数 10
    expect(dayRowSlot(0, 2, 2)).toEqual({ kind: 'schedule', index: 0 })
    expect(dayRowSlot(1, 2, 2)).toEqual({ kind: 'schedule', index: 1 })
    expect(dayRowSlot(2, 2, 2)).toEqual({ kind: 'remnant', index: 0 })
    expect(dayRowSlot(3, 2, 2)).toEqual({ kind: 'remnant', index: 1 })
    expect(dayRowSlot(4, 2, 2)).toEqual({ kind: 'empty' })
    expect(dayRowSlot(9, 2, 2)).toEqual({ kind: 'empty' })
  })
  it('予定が無い日は 1 行目から名残', () => {
    expect(dayRowSlot(0, 0, 1)).toEqual({ kind: 'remnant', index: 0 })
    expect(dayRowSlot(1, 0, 1)).toEqual({ kind: 'empty' })
  })
})
