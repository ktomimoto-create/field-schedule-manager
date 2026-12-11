import { describe, it, expect, vi } from 'vitest'
vi.mock('../supabaseClient', () => ({ supabase: {} }))
import { groupRemnantsByDate, remnantNote, remnantCell, type SheetRemnant } from './sheetSync'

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
