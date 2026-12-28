import { describe, expect, it } from 'vitest'
import { formatDistance, nearestPeople, nearestToPin } from './nearestPeople'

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

describe('nearestToPin', () => {
  const at = '2026-12-28T01:00:00Z'
  const person = (name: string, status: string, posLat: number | null, todo: [string, number][] = []) => ({
    name, status,
    pos: posLat == null ? null : { lat: posLat, lng: 139.7768, at },
    todo: todo.map(([visit, lat]) => ({ visit, ll: { lat, lng: 139.7768 } })),
  })
  const names = (r: { person: { name: string }; visit: string | null }[]) => r.map(x => `${x.person.name}:${x.visit ?? '今'}`)
  it('今の位置とこれから行く先の、近い方で並べる', () => {
    const r = nearestToPin(office, [
      person('A', 'moving', 35.75, [['遠い物件', 35.9]]),
      person('B', 'moving', 35.9, [['近い物件', 35.70], ['次の物件', 35.8]]),
    ])
    expect(names(r)).toEqual(['B:近い物件', 'A:今'])
  })
  it('勤務前の人は、残っている古い位置を使わず、行く先だけで比べる', () => {
    expect(names(nearestToPin(office, [person('前', 'off', 35.694, [['物件', 35.8]]), person('前・行く先なし', 'off', 35.694)]))).toEqual(['前:物件'])
  })
  it('勤務が終わった人と、位置も行く先も無い人は出さない', () => {
    expect(nearestToPin(office, [person('終', 'done', 35.70, [['物件', 35.70]]), person('無', 'moving', null)])).toEqual([])
  })
  it('1 人は 1 回だけ、n 人まで', () => {
    const r = nearestToPin(office, Array.from({ length: 8 }, (_, i) => person(`p${i}`, 'moving', 35.7 + i / 100, [['物件', 35.71]])))
    expect(new Set(r.map(x => x.person.name)).size).toBe(5)
  })
})

describe('formatDistance', () => {
  it('1km 未満は 10m 単位、それ以上は km', () => {
    expect(formatDistance(234)).toBe('230m')
    expect(formatDistance(1234)).toBe('1.2km')
  })
})
