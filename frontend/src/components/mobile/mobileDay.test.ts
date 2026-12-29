import { describe, expect, it } from 'vitest'
import type { Schedule, Staff } from '../../types'
import { dayStats, monthDayCounts, orderRuns, peopleOfDay, personMonth, runState } from './mobileDay'

const base: Schedule = {
  id: 0, status: 'confirmed', division: null, type: null, box: null, unit_number: null, property_name: '物件',
  work_type: '障害対応', description: null, target_time: null, date: '2026-12-21', staff_id: null, area: null,
  prefecture: null, transport: null, co_worker: null, request_number: null, time_limit: null, course: null,
  result: null, notes: null, disorder_type: null, level: null, level_3: null, created_at: '', updated_at: '',
}
const sc = (o: Partial<Schedule>): Schedule => ({ ...base, ...o })
const staff: Staff[] = [
  { id: 1, name: '藤井 太郎' },
  { id: 2, name: '原 次郎' },
]

describe('runState', () => {
  it('結果・キャンセル・作業中を見分ける', () => {
    expect(runState(sc({ result: '完了' }))).toBe('done')
    expect(runState(sc({ result: 'NG' }))).toBe('ng')
    expect(runState(sc({ status: 'cancelled' }))).toBe('cancel')
    expect(runState(sc({ result: 'キャンセル' }))).toBe('cancel')
    expect(runState(sc({ started_at: '10:00' }))).toBe('wip')
    expect(runState(sc({}))).toBe('todo')
  })
})

describe('orderRuns', () => {
  it('終わった便を終わった順に上へ、まだの便は時刻順、キャンセルはいちばん下', () => {
    const list = [
      sc({ id: 1, target_time: '15:00' }),
      sc({ id: 2, status: 'cancelled', target_time: '09:00' }),
      sc({ id: 3, result: '完了', completed_at: '13:00' }),
      sc({ id: 4, target_time: '10:00' }),
      sc({ id: 5, result: 'NG', completed_at: '11:00' }),
    ]
    expect(orderRuns(list).map(s => s.id)).toEqual([5, 3, 4, 1, 2])
  })
})

describe('peopleOfDay', () => {
  it('名簿の順に人ごとにまとめ、休暇と全体事項は入れない', () => {
    const day = [
      sc({ id: 1, staff_id: 2, area: '中央区', result: '完了' }),
      sc({ id: 2, staff_id: 1, area: '港区', transport: '電車' }),
      sc({ id: 3, staff_id: 1, area: '港区', started_at: '10:00' }),
      sc({ id: 4, staff_id: 1, work_type: '休暇' }),
      sc({ id: 5, staff_id: 2, work_type: '社内', property_name: '（社内用務）' }),
      sc({ id: 6, staff_id: 2, status: 'cancelled' }),
    ]
    const people = peopleOfDay(day, staff)
    expect(people.map(p => p.name)).toEqual(['藤井', '原'])
    expect(people[0]).toMatchObject({ total: 2, wip: 1, left: 2, areas: ['港区'], transport: '電車' })
    expect(people[1]).toMatchObject({ total: 2, done: 1, cancel: 1, left: 0 })
    expect(dayStats(people)).toEqual({ total: 4, done: 1, ng: 0, left: 2 })
  })

  it('担当の無い予定は出さない（件数にも入れない）', () => {
    const people = peopleOfDay([sc({ id: 1 }), sc({ id: 2, staff_id: 1 })], staff)
    expect(people.map(p => p.name)).toEqual(['藤井'])
    expect(dayStats(people).total).toBe(1)
  })
})

describe('monthDayCounts / personMonth', () => {
  const month = [
    sc({ id: 1, staff_id: 1, work_type: '休暇' }),
    sc({ id: 2, staff_id: 2, area: '港区' }),
    sc({ id: 3, staff_id: 2, area: '江東区' }),
    sc({ id: 4, staff_id: 2, status: 'cancelled' }),
    sc({ id: 5, staff_id: 2, date: '2026-12-22', work_type: '休暇' }),
    sc({ id: 6, staff_id: 2, date: '2027-01-05' }),
  ]
  it('日ごとの件数はキャンセルを除き、公休は人数で数える（ほかの月は入れない）', () => {
    const c = monthDayCounts(month, '2026-12')
    expect(c.get('2026-12-21')).toEqual({ runs: 2, offs: 1 })
    expect(c.get('2026-12-22')).toEqual({ runs: 0, offs: 1 })
    expect(c.has('2027-01-05')).toBe(false)
  })
  it('人ごとの 1 か月は、公休か件数と回るエリア', () => {
    const m = personMonth(month, staff, staff[1], '2026-12')
    expect(m.get('2026-12-21')).toEqual({ off: false, runs: 2, areas: ['港区', '江東区'] })
    expect(m.get('2026-12-22')).toEqual({ off: true, runs: 0, areas: [] })
  })
})

describe('委託の行（スマホの「今日」）', () => {
  it('苗字が同じ社員には混ぜない。名前が完全に同じ人だけ結び付ける', () => {
    const list = [
      sc({ id: 1, staff_id: 1, staff_name: '藤井 太郎' }),
      sc({ id: 2, staff_name: '藤井', division: '委託' }),
      sc({ id: 3, staff_name: '原 次郎', division: '委託' }),
    ]
    const people = peopleOfDay(list, staff)
    expect(people.map(p => p.runs.map(r => r.id))).toEqual(expect.arrayContaining([[1], [2], [3]]))
    expect(people).toHaveLength(3)
  })
})
