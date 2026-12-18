import { describe, it, expect } from 'vitest'
import { gatherByStaff, orderFinishedFirst, orderFinishedFirstByStaff } from './finishedOrder'
import type { ScheduleStatus } from '../types'

const s = (id: string, result: string | null, completed_at: string | null = null) => ({ id, result, completed_at })

describe('orderFinishedFirst', () => {
  it('終わった予定を上にまとめ、完了時刻の早い順に並べる。まだの予定は渡された順のまま', () => {
    const out = orderFinishedFirst([
      s('A', null),
      s('B', '完了', '14:31'),
      s('C', null),
      s('D', '完了', '12:00'),
      s('E', 'NG', '13:05'),
    ])
    expect(out.map(x => x.id)).toEqual(['D', 'E', 'B', 'A', 'C'])
  })
  it('完了時刻の無い終わった予定は、時刻のある分のあと', () => {
    const out = orderFinishedFirst([s('A', '完了'), s('B', '完了', '15:00'), s('C', null)])
    expect(out.map(x => x.id)).toEqual(['B', 'A', 'C'])
  })
  it('同じ時刻なら渡された順。キャンセルはまだの側', () => {
    const out = orderFinishedFirst([s('A', '完了', '12:00'), s('B', 'キャンセル'), s('C', '完了', '12:00')])
    expect(out.map(x => x.id)).toEqual(['A', 'C', 'B'])
  })
})

describe('orderFinishedFirstByStaff', () => {
  const r = (id: string, staff_id: number | null, result: string | null, completed_at: string | null = null, status: ScheduleStatus = 'confirmed') =>
    ({ id, staff_id, result, completed_at, status })
  it('同じ担当者のまとまりごとに、終わった予定を上に・終わった時刻の早い順に並べる', () => {
    const out = orderFinishedFirstByStaff([
      r('平本1', 1, '完了', '14:13'),
      r('平本2', 1, null),
      r('平本3', 1, '完了', '11:00'),
      r('藤井1', 2, null),
      r('藤井2', 2, '完了', '11:57'),
      r('藤井3', 2, '完了', '14:29'),
    ])
    expect(out.map(x => x.id)).toEqual(['平本3', '平本1', '平本2', '藤井2', '藤井3', '藤井1'])
  })
  it('担当者のいない予定とキャンセルは動かさない', () => {
    const out = orderFinishedFirstByStaff([
      r('委託1', null, null),
      r('委託2', null, '完了', '09:00'),
      r('A', 1, null),
      r('B', 1, '完了', '10:00'),
      r('取消', 1, '完了', '08:00', 'cancelled'),
    ])
    expect(out.map(x => x.id)).toEqual(['委託1', '委託2', 'B', 'A', '取消'])
  })
})

describe('gatherByStaff', () => {
  const r = (id: string, staff_id: number | null, status: ScheduleStatus = 'confirmed') => ({ id, staff_id, status })
  it('同じ担当者の予定を、その人がいちばん初めに出てくる位置にまとめる（コース違い・LRT の行も）', () => {
    const out = gatherByStaff([
      r('米田29', 66),
      r('米田30', 66),
      r('森', 63),
      r('金田LRT', 70),
      r('米田LRT', 66),
      r('sok広島', null),
    ])
    expect(out.map(x => x.id)).toEqual(['米田29', '米田30', '米田LRT', '森', '金田LRT', 'sok広島'])
  })
  it('担当者のいない予定とキャンセルは動かさない', () => {
    const out = gatherByStaff([
      r('A1', 1),
      r('委託', null),
      r('B', 2),
      r('A2', 1),
      r('取消', 1, 'cancelled'),
    ])
    expect(out.map(x => x.id)).toEqual(['A1', 'A2', '委託', 'B', '取消'])
  })
})
