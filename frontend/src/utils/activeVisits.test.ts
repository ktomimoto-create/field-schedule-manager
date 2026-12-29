import { describe, expect, it } from 'vitest'
import type { Schedule } from '../types'
import { activeVisitsOf, nextVisitOf } from './activeVisits'
import { buildDayState } from './feEvents'

const visit = (id: number, result = '') => ({ id, result, property_name: `物件${id}` }) as unknown as Schedule
const dayOf = (...list: Schedule[]) => activeVisitsOf(buildDayState(list, []).visits)
const left = (list: { stage: string }[]) => list.filter(v => v.stage !== 'done').length

describe('activeVisitsOf', () => {
  it('キャンセルは数えない（完了 4・キャンセル 1・未着手 1 なら、5 件のうち残り 1）', () => {
    const v = dayOf(visit(1, '完了'), visit(2, '完了'), visit(3, '完了'), visit(4, '完了'), visit(5), visit(6, 'キャンセル'))
    expect(v).toHaveLength(5)
    expect(left(v)).toBe(1)
  })
  it('NG は済んだものにする', () => {
    const v = dayOf(visit(1, 'NG'), visit(2))
    expect(v.map(x => x.stage)).toEqual(['done', 'todo'])
  })
  it('全部キャンセルなら 0 件', () => {
    expect(dayOf(visit(1, 'キャンセル'))).toEqual([])
  })
})

describe('nextVisitOf', () => {
  it('キャンセル・NG を飛ばして、次に行く訪問を返す', () => {
    expect(nextVisitOf(dayOf(visit(1, 'NG'), visit(2, 'キャンセル'), visit(3)))?.schedule.id).toBe(3)
    expect(nextVisitOf(dayOf(visit(1, '完了'), visit(2, 'キャンセル')))).toBeNull()
  })
})
