import { describe, expect, it } from 'vitest'
import { dwellCandidate, dwellMinutes, dwellSince } from './dwell'

const site = { lat: 35.68, lng: 139.76 }
// 緯度 0.001 度 ≒ 111m
const p = (dLat: number, hm: string) => ({ lat: site.lat + dLat, lng: site.lng, at: `2026-12-21T${hm}:00+09:00` })

describe('dwellCandidate', () => {
  it('150m 以内で一番近い訪問先', () => {
    const v = [{ name: '遠い', site: { lat: 35.70, lng: 139.76 } }, { name: '近い', site }, { name: '位置なし', site: null }]
    expect(dwellCandidate({ lat: 35.6805, lng: 139.76 }, v)?.name).toBe('近い')
  })
  it('150m より遠ければ null', () => {
    expect(dwellCandidate({ lat: 35.69, lng: 139.76 }, [{ site }])).toBeNull()
  })
})

describe('dwellSince', () => {
  it('最後に 200m より離れていた位置の次から数える', () => {
    const since = dwellSince([p(0.01, '09:00'), p(0.003, '09:10'), p(0.001, '09:20'), p(0, '09:40')], site)
    expect(since).toBe(Date.parse('2026-12-21T09:20:00+09:00'))
  })
  it('ずっと近くにいれば最初の位置から', () => {
    expect(dwellSince([p(0.001, '09:00'), p(0, '09:30')], site)).toBe(Date.parse('2026-12-21T09:00:00+09:00'))
  })
  it('最新の位置が 150m より遠ければ null', () => {
    expect(dwellSince([p(0, '09:00'), p(0.002, '09:30')], site)).toBeNull()
  })
  it('150〜200m の揺れでは途切れない', () => {
    expect(dwellSince([p(0, '09:00'), p(0.0016, '09:10'), p(0, '09:30')], site)).toBe(Date.parse('2026-12-21T09:00:00+09:00'))
  })
})

describe('dwellMinutes', () => {
  it('15 分以上なら分数、満たなければ null', () => {
    const since = Date.parse('2026-12-21T09:00:00+09:00')
    expect(dwellMinutes(since, '2026-12-21T09:20:00+09:00')).toBe(20)
    expect(dwellMinutes(since, '2026-12-21T09:14:00+09:00')).toBeNull()
    expect(dwellMinutes(null, '2026-12-21T09:20:00+09:00')).toBeNull()
  })
})
