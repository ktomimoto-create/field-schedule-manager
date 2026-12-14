import { describe, it, expect, vi } from 'vitest'
vi.mock('../supabaseClient', () => ({ supabase: {} }))
import { supabase } from '../supabaseClient'
import { groupRemnantsByDate, remnantNote, remnantCell, fetchOpenNotices, dayRowSlot, remnantInsertAt, type SheetRemnant } from './sheetSync'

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
  it('予定のすぐ下（未定の空き行・キャンセルの予定より上）に名残を入れ、残りの予定はその下へずらす。予定の行の番号は変えない', () => {
    // 予定 5 行（うち 3 行目から未定の空き行）・名残 2 件 → 予定0, 予定1, 予定2, 名残0, 名残1, 予定3, 予定4, 空
    const slots = Array.from({ length: 8 }, (_, v) => dayRowSlot(v, 3, 5, 2))
    expect(slots).toEqual([
      { kind: 'schedule', index: 0 }, { kind: 'schedule', index: 1 }, { kind: 'schedule', index: 2 },
      { kind: 'remnant', index: 0 }, { kind: 'remnant', index: 1 },
      { kind: 'schedule', index: 3 }, { kind: 'schedule', index: 4 },
      { kind: 'empty' },
    ])
  })
  it('名残が無ければ今までどおり', () => {
    expect(Array.from({ length: 3 }, (_, v) => dayRowSlot(v, 1, 2, 0))).toEqual([
      { kind: 'schedule', index: 0 }, { kind: 'schedule', index: 1 }, { kind: 'empty' },
    ])
  })
})

describe('remnantInsertAt', () => {
  const s = (id: number | string, status = 'confirmed') => ({ id, status })
  it('未定の空き行（temp-unassigned）の手前', () => {
    expect(remnantInsertAt([s(1), s('temp-清水-2026-12-22', 'free'), s(2), s('temp-unassigned-0-2026-12-22', 'free'), s(3, 'cancelled')])).toBe(3)
  })
  it('未定の空き行が無ければキャンセルの予定の手前、どちらも無ければいちばん下', () => {
    expect(remnantInsertAt([s(1), s(2, 'cancelled')])).toBe(1)
    expect(remnantInsertAt([s(1), s(2)])).toBe(2)
  })
})
