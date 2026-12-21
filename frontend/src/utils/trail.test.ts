import { describe, expect, it } from 'vitest'
import { buildTrail } from './trail'

const ev = (lat: number | null, lng: number | null, occurred_at: string) => ({ lat, lng, occurred_at })
const pos = (lat: number, lng: number, recorded_at: string) => ({ lat, lng, recorded_at })

describe('buildTrail', () => {
  it('ボタンの地点と位置の履歴を時刻の順につなぐ', () => {
    const t = buildTrail(
      [ev(35.68, 139.76, '2026-12-21T00:00:00Z'), ev(35.70, 139.80, '2026-12-21T01:00:00Z')],
      [pos(35.69, 139.78, '2026-12-21T00:30:00Z')]
    )
    expect(t.map(p => p.at)).toEqual(['2026-12-21T00:00:00Z', '2026-12-21T00:30:00Z', '2026-12-21T01:00:00Z'])
  })
  it('位置の無い記録は使わない', () => {
    expect(buildTrail([ev(null, null, '2026-12-21T00:00:00Z'), ev(35.68, 139.76, '2026-12-21T00:10:00Z')], [])).toHaveLength(1)
  })
  it('前の点から 15m より近い点は間引く', () => {
    // 緯度 0.0001 度 ≒ 11m
    const t = buildTrail([], [pos(35.68, 139.76, '2026-12-21T00:00:00Z'), pos(35.6801, 139.76, '2026-12-21T00:05:00Z'), pos(35.681, 139.76, '2026-12-21T00:10:00Z')])
    expect(t).toHaveLength(2)
  })
  it('何も無ければ空', () => {
    expect(buildTrail([], [])).toEqual([])
  })
})
