import { describe, it, expect } from 'vitest'
import { progressSegments } from './progressSegments'

describe('progressSegments', () => {
  it('1 件 = 1 枠で、済み → 作業中 → 移動中 → 未着手 の順に左から並ぶ', () => {
    const segs = progressSegments([
      { stage: 'todo', label: 'A' },
      { stage: 'done', label: 'B' },
      { stage: 'moving', label: 'C' },
      { stage: 'done', label: 'D' },
      { stage: 'working', label: 'E' },
    ])
    expect(segs.map(s => s.label)).toEqual(['B', 'D', 'E', 'C', 'A'])
    expect(segs.map(s => s.stage)).toEqual(['done', 'done', 'working', 'moving', 'todo'])
  })
  it('済んだ枠だけに色の位置が付き、左端 0 から右端 1 へ並ぶ', () => {
    const segs = progressSegments([
      { stage: 'done', label: 'A' },
      { stage: 'done', label: 'B' },
      { stage: 'done', label: 'C' },
      { stage: 'todo', label: 'D' },
      { stage: 'todo', label: 'E' },
    ])
    expect(segs.map(s => s.tone)).toEqual([0, 0.25, 0.5, null, null])
  })
  it('1 件だけで済んでいれば、いちばん濃い色', () => {
    expect(progressSegments([{ stage: 'done', label: 'A' }])[0].tone).toBe(1)
  })
  it('予定が無ければ枠も無い', () => {
    expect(progressSegments([])).toEqual([])
  })
})
