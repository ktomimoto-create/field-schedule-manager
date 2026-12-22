import { describe, it, expect } from 'vitest'
import { fitColumnWidths } from './fitColumns'

describe('fitColumnWidths', () => {
  const cols = [
    { base: 100, min: 90 },
    { base: 400, min: 140 },
    { base: 200, min: 100 },
  ]
  it('収まるときは base のまま', () => {
    expect(fitColumnWidths(cols, 800)).toEqual([100, 400, 200])
    expect(fitColumnWidths(cols, 700)).toEqual([100, 400, 200])
  })
  it('収まらないときは同じ割合で細くし、min に当たった列は min で止めて残りで分け合う', () => {
    const w = fitColumnWidths(cols, 420)
    expect(w[0]).toBe(90)
    expect(w.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(420)
    expect(w[1]).toBeGreaterThanOrEqual(140)
    expect(w[2]).toBeGreaterThanOrEqual(100)
    expect(w[1] / w[2]).toBeCloseTo(2, 1)
  })
  it('min の合計でも収まらないときは min のまま', () => {
    expect(fitColumnWidths(cols, 200)).toEqual([90, 140, 100])
  })
  it('幅がまだ測れていない（0）ときは base のまま', () => {
    expect(fitColumnWidths(cols, 0)).toEqual([100, 400, 200])
  })
})
