import { describe, it, expect } from 'vitest'
import type { Schedule } from '../types'
import {
  beforeOf, cellDiffs, mergeDraft, emptyHistory, pushHistory, undoStep, redoStep,
  conflictsOf, isInlineEditableField, draftHas, applyDraft, keepNoteMarkers, type CellChange,
} from './cellEdits'

const s = (o: Partial<Schedule>): Schedule => ({ id: 1, date: '2026-12-18', ...o } as Schedule)

describe('beforeOf / cellDiffs', () => {
  it('貼り付ける項目の今の値を取っておく（id は含めない）', () => {
    const before = beforeOf(s({ id: 7, property_name: '旧', notes: null as unknown as string }), { id: 7, property_name: '新', notes: 'メモ' })
    expect(before).toEqual({ property_name: '旧', notes: null })
  })
  it('変わったセルだけを返す。null と空文字は同じとみなし、staff_id は出さない', () => {
    const d = cellDiffs({ property_name: 'A', notes: null, staff_name: '平本', staff_id: 1 } as Partial<Schedule>,
      { property_name: 'B', notes: '', staff_name: '藤井', staff_id: 2 } as Partial<Schedule>)
    expect(d).toEqual([
      { field: 'property_name', from: 'A', to: 'B' },
      { field: 'staff_name', from: '平本', to: '藤井' },
    ])
  })
})

describe('mergeDraft / draftHas / applyDraft（貼り付けて、まだ保存していない分）', () => {
  const c1: CellChange = { id: 1, name: 'ルクレ住吉', before: { notes: '' }, after: { notes: 'a' } }
  const c2: CellChange = { id: 1, name: 'ルクレ住吉', before: { notes: 'a', area: '江東区' }, after: { notes: 'b', area: '大田区' } }
  it('同じ予定に重ねて貼ったら、最初の値を before に残したまま after を上書きする', () => {
    const m = mergeDraft([c1], [c2])
    expect(m).toEqual([{ id: 1, name: 'ルクレ住吉', before: { notes: '', area: '江東区' }, after: { notes: 'b', area: '大田区' } }])
  })
  it('まだ保存していないセルかどうか、画面に出す値', () => {
    expect(draftHas([c1], 1, 'notes')).toBe(true)
    expect(draftHas([c1], 1, 'area')).toBe(false)
    expect(draftHas([c1], 2, 'notes')).toBe(false)
    expect(applyDraft(s({ id: 1, notes: '' }), [c1]).notes).toBe('a')
    const same = s({ id: 2 })
    expect(applyDraft(same, [c1])).toBe(same)
  })
})

describe('戻す・進むの履歴', () => {
  const e1 = { label: '貼り付け', changes: [{ id: 1, name: 'A', before: { notes: '' }, after: { notes: 'x' } }] }
  const e2 = { label: 'セルの書き換え', changes: [{ id: 2, name: 'B', before: { area: '旧' }, after: { area: '新' } }] }
  it('戻すと新しい順に取り出し、進むで同じものをやり直せる', () => {
    let h = pushHistory(pushHistory(emptyHistory(), e1), e2)
    const u = undoStep(h)!
    expect(u.entry).toBe(e2)
    h = u.history
    expect(h.past).toEqual([e1])
    expect(h.future).toEqual([e2])
    const r = redoStep(h)!
    expect(r.entry).toBe(e2)
    expect(r.history.past).toEqual([e1, e2])
    expect(r.history.future).toEqual([])
  })
  it('戻したあとに新しく変えたら、進む分は捨てる', () => {
    const h = undoStep(pushHistory(pushHistory(emptyHistory(), e1), e2))!.history
    expect(pushHistory(h, e1).future).toEqual([])
  })
  it('何も無いときは null', () => {
    expect(undoStep(emptyHistory())).toBeNull()
    expect(redoStep(emptyHistory())).toBeNull()
  })
  it('50 件を超えたら古いものから捨てる', () => {
    let h = emptyHistory()
    for (let i = 0; i < 55; i++) h = pushHistory(h, { label: String(i), changes: [] })
    expect(h.past).toHaveLength(50)
    expect(h.past[0].label).toBe('5')
  })
})

describe('conflictsOf（その後ほかで変わっていないか）', () => {
  const entry = { label: '貼り付け', changes: [{ id: 1, name: 'ルクレ住吉', before: { notes: '' }, after: { notes: 'x' } }] }
  it('戻すときは after のままなら問題なし、違えばその予定を返す', () => {
    expect(conflictsOf(entry, [s({ id: 1, notes: 'x' })], 'undo')).toEqual([])
    expect(conflictsOf(entry, [s({ id: 1, notes: 'y' })], 'undo').map(c => c.name)).toEqual(['ルクレ住吉'])
  })
  it('進むときは before のままか見る。予定が消えていたらそれも返す', () => {
    expect(conflictsOf(entry, [s({ id: 1, notes: null as unknown as string })], 'redo')).toEqual([])
    expect(conflictsOf(entry, [], 'redo')).toHaveLength(1)
  })
})

describe('isInlineEditableField', () => {
  it('文字の列はセルの中で書き換えられる。区分・種別・結果は書き換えない', () => {
    expect(isInlineEditableField('notes')).toBe(true)
    expect(isInlineEditableField('property_name')).toBe(true)
    expect(isInlineEditableField('division')).toBe(false)
    expect(isInlineEditableField('work_type')).toBe(false)
    expect(isInlineEditableField('result')).toBe(false)
  })
})

describe('備考の裏の目印（拠点・同行のつながり・シートに送らない印）', () => {
  it('保存で拠点の目印が付いても、変わっていない・ほかで変わっていないとみなす', () => {
    const entry = { label: '貼り付け', changes: [{ id: 1, name: 'ルクレ住吉', before: { notes: '' }, after: { notes: 'テスト' } }] }
    expect(conflictsOf(entry, [s({ id: 1, notes: 'テスト\n\n[__branch:tokyo__]' })], 'undo')).toEqual([])
    expect(cellDiffs({ notes: 'メモ\n\n[__branch:osaka__]' }, { notes: 'メモ' })).toEqual([])
  })
  it('書き換えた備考に、もとの同行のつながり・シートに送らない印を残す（拠点の目印は保存で付く）', () => {
    expect(keepNoteMarkers('新しいメモ', '古いメモ [__parent_id:12__] [__no_sync__]\n\n[__branch:tokyo__]'))
      .toBe('新しいメモ [__parent_id:12__] [__no_sync__]')
    expect(keepNoteMarkers('', '[__parent_id:12__]')).toBe('[__parent_id:12__]')
    expect(keepNoteMarkers('メモ', null)).toBe('メモ')
  })
})
