import { describe, expect, it } from 'vitest'
import { countRemaining, divisionGroupOf, isConsignment, matchesDivisionFilter } from './remainingCount'
import { makeSchedule } from '../test/factories'

describe('countRemaining（本日の残件数）', () => {
  const day = [
    makeSchedule({ id: 1, division: 'FTS', work_type: '障害', result: '完了' }),
    makeSchedule({ id: 2, division: 'FTS', work_type: '障害', result: null }),
    makeSchedule({ id: 3, division: 'FTS', work_type: '障害', result: null, status: 'cancelled' }),
    makeSchedule({ id: 4, division: '委託', work_type: '工事', result: null }),
    makeSchedule({ id: 5, division: '委託', work_type: '依頼者承認済', result: '完了' }),
    makeSchedule({ id: 6, division: null, work_type: '障害', result: null, status: 'cancelled' }),
  ]

  it('キャンセルは残件数にも「◯件中」にも数えない。委託は既定では数えない', () => {
    expect(countRemaining(day, false)).toEqual({ remaining: 1, total: 2 })
  })

  it('委託を含めると、委託の未完了も残件数に入る', () => {
    expect(countRemaining(day, true)).toEqual({ remaining: 2, total: 4 })
  })

  it('結果が NG の予定も、完了と同じく済んだ扱いにする', () => {
    const withNg = [...day, makeSchedule({ id: 7, division: 'FTS', work_type: '障害', result: 'NG' })]
    expect(countRemaining(withNg, false)).toEqual({ remaining: 1, total: 3 })
  })

  it('LRT（工事進行管理）から読み込んだ予定は数えない', () => {
    const withLrt = [
      ...day,
      makeSchedule({ id: 'lrt:p1:2026-10-16:1', source: 'lrt', division: 'LRT', work_type: '工事', result: null }),
    ]
    expect(countRemaining(withLrt, false)).toEqual({ remaining: 1, total: 2 })
    expect(countRemaining(withLrt, true)).toEqual({ remaining: 2, total: 4 })
  })

  it('委託の見分け: 区分または種別が「委託」', () => {
    expect(isConsignment({ division: '委託', work_type: '工事' })).toBe(true)
    expect(isConsignment({ division: 'FTS', work_type: '委託' })).toBe(true)
    expect(isConsignment({ division: 'FTS', work_type: '障害' })).toBe(false)
  })
})

describe('区分の絞り込み（FTS・委託・未定）', () => {
  const fts = makeSchedule({ id: 1, division: 'FTS', work_type: '障害' })
  const consign = makeSchedule({ id: 2, division: '委託', work_type: '工事' })
  const cancelled = makeSchedule({ id: 3, division: 'FTS', work_type: '障害', status: 'cancelled' })
  const blank = makeSchedule({ id: 4, division: null, work_type: '障害' })

  it('キャンセル・区分が空は未定、区分か種別が委託なら委託、ほかは FTS', () => {
    expect([fts, consign, cancelled, blank].map(divisionGroupOf)).toEqual(['fts', 'consign', 'undecided', 'undecided'])
  })

  it('組み合わせで絞り込める', () => {
    const pick = (f: string) => [fts, consign, cancelled, blank].filter(s => matchesDivisionFilter(s, f)).map(s => s.id)
    expect(pick('all')).toEqual([1, 2, 3, 4])
    expect(pick('fts')).toEqual([1])
    expect(pick('fts+consign')).toEqual([1, 2])
    expect(pick('undecided')).toEqual([3, 4])
  })
})
