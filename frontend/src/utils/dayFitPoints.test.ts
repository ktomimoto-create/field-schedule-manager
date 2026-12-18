import { describe, expect, it } from 'vitest'
import { dayFitPoints } from './dayFitPoints'

const sitePos = {
  A: { lat: 35.6, lng: 139.7 },
  B: { lat: 35.7, lng: 139.8 },
  OLD: { lat: 43.0, lng: 141.3 }, // 前の日・もう一方の拠点で調べた位置
  NONE: null,
}

describe('dayFitPoints', () => {
  it('その日の予定の訪問先だけ（前に調べた別の位置・FE の位置は入れない）', () => {
    const pts = dayFitPoints([{ units: ['A', ' B '], pos: { lat: 36, lng: 140 } }, { units: ['A'], pos: null }], sitePos)
    expect(pts).toEqual([sitePos.A, sitePos.B])
  })
  it('訪問先の位置が 1 つも分からなければ、FE の位置', () => {
    expect(dayFitPoints([{ units: ['NONE', null, ''], pos: { lat: 36, lng: 140 } }], sitePos)).toEqual([{ lat: 36, lng: 140 }])
  })
  it('何も無ければ空', () => {
    expect(dayFitPoints([], sitePos)).toEqual([])
  })
})
