import { describe, expect, it } from 'vitest'
import { buildRainFrames, buildTyphoon, jmaTime, nearestFrame, relativeLabel, type TimeRow } from './weather'

const row = (basetime: string, validtime: string, elements = ['hrpns'], member?: string): TimeRow => ({ basetime, validtime, elements, member })

describe('jmaTime', () => {
  it('UTC の YYYYMMDDhhmmss を ms にする', () => {
    expect(jmaTime('20261221013000')).toBe(Date.UTC(2026, 11, 21, 1, 30, 0))
  })
})

describe('buildRainFrames', () => {
  it('観測が無ければ null', () => {
    expect(buildRainFrames([], [], [])).toBeNull()
  })
  it('解析・観測・予測・予報を時刻の順に並べ、いまは最新の観測', () => {
    const n1 = [row('20261221010000', '20261221010000'), row('20261221005500', '20261221005500')]
    const n2 = [row('20261221010000', '20261221013000')]
    const rasrf = [
      row('20261220230000', '20261220230000', ['rasrf']), // 解析（観測より前）
      row('20261221010000', '20261221030000', ['rasrf'], 'immed'), // 予報（速報）
      row('20261221010000', '20261221030000', ['rasrf'], 'none'), // 同じ時刻の確定版を使う
      row('20261221010000', '20261221070000', ['rasrf']), // 5 時間より先は外す
    ]
    const r = buildRainFrames(n1, n2, rasrf)!
    expect(r.now).toBe(jmaTime('20261221010000'))
    expect(r.frames.map(f => f.kind)).toEqual(['analysis', 'observed', 'observed', 'nowcast', 'forecast'])
    expect(r.frames.at(-1)!.url).toContain('/none/20261221030000/')
  })
})

describe('buildTyphoon', () => {
  it('中心・経路・強風域・予報円を取り出す', () => {
    const t = buildTyphoon(
      'TC2625',
      [
        { part: 'title', typhoonNumber: '2625', name: { jp: 'テスト' } },
        { part: { jp: '実況' }, advancedHours: 0, center: [20, 130], track: { typhoon: [[18, 132], [20, 130]] }, galeWarningArea: { center: [20, 130], radius: 300000 }, validtime: { JST: '2026-12-21T09:00:00+09:00' } },
        { part: { jp: '予報' }, advancedHours: 24, center: [22, 128], probabilityCircle: { radius: 150000 } },
      ],
      [{ part: { jp: '実況' }, advancedHours: 0, category: { jp: '強い台風' }, pressure: '960' }]
    )!
    expect(t.title).toBe('台風25号 テスト')
    expect(t.category).toBe('強い台風')
    expect(t.track).toHaveLength(2)
    expect(t.gale?.radius).toBe(300000)
    expect(t.forecasts).toEqual([{ hours: 24, center: { lat: 22, lng: 128 }, radius: 150000, at: '' }])
  })
  it('中心が無ければ null', () => {
    expect(buildTyphoon('x', [{ part: 'title' }], [])).toBeNull()
  })
})

describe('nearestFrame / relativeLabel', () => {
  it('いちばん近い時刻の雨雲', () => {
    const f = [0, 300_000, 600_000].map(at => ({ at, kind: 'observed' as const, url: String(at) }))
    expect(nearestFrame(f, 400_000)!.at).toBe(300_000)
    expect(nearestFrame([], 0)).toBeNull()
  })
  it('いまからの差を言葉にする', () => {
    expect(relativeLabel(0, 0)).toBe('いま')
    expect(relativeLabel(-30 * 60_000, 0)).toBe('30分前')
    expect(relativeLabel(90 * 60_000, 0)).toBe('1時間30分後')
    expect(relativeLabel(5 * 3_600_000, 0)).toBe('5時間後')
  })
})
