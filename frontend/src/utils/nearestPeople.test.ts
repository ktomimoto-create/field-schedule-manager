import { describe, expect, it } from 'vitest'
import { formatDistance, nearestPeople } from './nearestPeople'

const office = { lat: 35.6938, lng: 139.7768 }
const p = (name: string, lat: number | null, status = 'moving') => ({ name, status, pos: lat == null ? null : { lat, lng: 139.7768 } })

describe('nearestPeople', () => {
  it('勤務中で位置がある人を近い順に並べる', () => {
    const r = nearestPeople(office, [p('遠い', 35.80), p('近い', 35.70), p('中', 35.75)])
    expect(r.map(x => x.person.name)).toEqual(['近い', '中', '遠い'])
  })
  it('勤務前・勤務終了・位置なしは除く', () => {
    const r = nearestPeople(office, [p('前', 35.70, 'off'), p('終', 35.70, 'done'), p('無', null), p('作業中', 35.71, 'working')])
    expect(r.map(x => x.person.name)).toEqual(['作業中'])
  })
  it('n 人まで', () => {
    expect(nearestPeople(office, Array.from({ length: 8 }, (_, i) => p(`p${i}`, 35.7 + i / 100)), 5)).toHaveLength(5)
  })
})

describe('formatDistance', () => {
  it('1km 未満は 10m 単位、それ以上は km', () => {
    expect(formatDistance(234)).toBe('230m')
    expect(formatDistance(1234)).toBe('1.2km')
  })
})
