import { describe, expect, it } from 'vitest'
import type { Schedule, Staff } from '../types'
import { personDayCount } from './personDay'

const staff: Staff[] = [
  { id: 1, name: '平本 荒', is_active: 1, role: 'staff' },
  { id: 2, name: '高倉 大地', is_active: 1, role: 'staff' },
  { id: 3, name: '神崎 太郎', is_active: 1, role: 'staff' },
]

const sch = (p: Partial<Schedule>): Schedule => ({
  id: Math.random(), status: 'free', division: 'FTS', type: null, box: null, unit_number: null, property_name: 'x',
  work_type: '障害', description: null, target_time: null, date: '2026-12-18', staff_id: null, area: null,
  prefecture: null, transport: null, co_worker: null, result: null, ...p,
} as Schedule)

describe('personDayCount', () => {
  const day = [
    sch({ staff_id: 1, result: '完了' }),
    sch({ staff_id: 1 }),
    sch({ staff_id: 1, result: 'キャンセル' }),
    sch({ staff_id: 1, status: 'cancelled' }),
    sch({ staff_id: 3, co_worker: '平本、高倉' }),
    sch({ staff_id: 2, co_worker: '神崎' }),
  ]

  it('対応者の件数と完了の件数（キャンセルは数えない）', () => {
    expect(personDayCount(day, staff, staff[0], '平本')).toEqual({ lead: 2, leadDone: 1, co: 1 })
  })

  it('同行者として入っている件数', () => {
    expect(personDayCount(day, staff, staff[1], '高倉')).toEqual({ lead: 1, leadDone: 0, co: 1 })
    expect(personDayCount(day, staff, staff[2], '神崎')).toEqual({ lead: 1, leadDone: 0, co: 1 })
  })

  it('名簿にいない人は名前で数える', () => {
    const d = [sch({ staff_name: '山田' }), sch({ staff_id: 1, co_worker: '山田' })]
    expect(personDayCount(d, staff, undefined, '山田')).toEqual({ lead: 1, leadDone: 0, co: 1 })
  })

  it('予定が無ければ 0', () => {
    expect(personDayCount([], staff, staff[0], '平本')).toEqual({ lead: 0, leadDone: 0, co: 0 })
  })
})
