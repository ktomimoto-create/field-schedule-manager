import { describe, expect, it } from 'vitest'
import { presenceByEmail, presenceOf, presenceStateAt } from './presenceState'

const MIN = 60 * 1000

describe('presenceStateAt', () => {
  it('15 分ちょうどで退席中、30 分ちょうどでオフライン', () => {
    expect(presenceStateAt(0, 15 * MIN - 1)).toBe('online')
    expect(presenceStateAt(0, 15 * MIN)).toBe('away')
    expect(presenceStateAt(0, 30 * MIN - 1)).toBe('away')
    expect(presenceStateAt(0, 30 * MIN)).toBe('offline')
  })
})

describe('presenceByEmail', () => {
  it('同じ人の複数の端末は、いちばん動いているものと新しい操作の時刻にする', () => {
    const m = presenceByEmail([
      { email: 'T_Nouyama@fts.co.jp ', state: 'away', activeAt: 100 },
      { email: 't_nouyama@fts.co.jp', state: 'online', activeAt: 900 },
      { email: 't_nouyama@fts.co.jp', state: 'offline', activeAt: 50 },
      { email: null },
    ])
    expect(m.size).toBe(1)
    expect(presenceOf(m, 't_nouyama@fts.co.jp')).toEqual({ state: 'online', activeAt: 900 })
  })
  it('画面を開いていない人はオフライン、状態を送らない古い画面の人はオンライン', () => {
    const m = presenceByEmail([{ email: 'old@fts.co.jp' }])
    expect(presenceOf(m, 'old@fts.co.jp').state).toBe('online')
    expect(presenceOf(m, 'none@fts.co.jp')).toEqual({ state: 'offline', activeAt: null })
    expect(presenceOf(m, null).state).toBe('offline')
  })
})
