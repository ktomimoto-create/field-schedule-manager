import { describe, expect, it } from 'vitest'
import { currentDelayMin, delayTone, formatDelay, type DelayVisit } from './dmDelay'

const DATE = '2026-12-21'
const at = (hm: string) => Date.parse(`${DATE}T${hm}:00+09:00`)
const iso = (hm: string) => new Date(at(hm)).toISOString()
const v = (target_time: string | null, stage: DelayVisit['stage'], o: Partial<DelayVisit> & { started_at?: string | null; completed_at?: string | null; time_limit?: string | null } = {}): DelayVisit => ({
  schedule: { target_time, time_limit: o.time_limit ?? null, started_at: o.started_at ?? null, completed_at: o.completed_at ?? null },
  stage,
  arriveAt: o.arriveAt ?? null,
  finishAt: o.finishAt ?? null,
})
const run = (visits: DelayVisit[], now: string, ended = false) => currentDelayMin({ visits, ended, date: DATE, nowMs: at(now) })

describe('currentDelayMin', () => {
  it('次の訪問（10:00 指定）に向かっていて 10:15 なら +15', () => {
    expect(run([v('10:00', 'moving')], '10:15')).toBe(15)
  })
  it('時刻前で、終えた訪問も無ければ null', () => {
    expect(run([v('10:00', 'todo')], '09:30')).toBeNull()
  })
  it('時刻前なら、直前に終えた訪問の遅れ（時間帯の終わりを過ぎた分）', () => {
    expect(run([v('AM', 'done', { finishAt: iso('12:20') }), v('15:00', 'moving')], '13:00')).toBe(20)
  })
  it('時間帯は、終わりから作業時間（既定 60 分）を引いた時刻が締め切り', () => {
    // PM 13-17 → 16:00 までに着けばよい
    expect(run([v('PM', 'moving')], '15:59')).toBeNull()
    expect(run([v('PM', 'moving')], '16:10')).toBe(10)
  })
  it('作業中は、到着の遅れと終わりの時刻を過ぎた分の大きい方', () => {
    // 10:00 指定・作業 60 分 → 11:00 終わりの見込み。10:20 着で 11:30 のいまは +30
    expect(run([v('10:00', 'working', { arriveAt: iso('10:20') })], '11:30')).toBe(30)
    expect(run([v('10:00', 'working', { arriveAt: iso('10:20') })], '10:40')).toBe(20)
  })
  it('結果報告で開始時刻だけ入っている訪問は作業中とみなす', () => {
    expect(run([v('10:00', 'todo', { started_at: '10:05' })], '10:30')).toBe(5)
  })
  it('全部済んだら最後に終えた訪問の遅れ。勤務終了後も同じ', () => {
    expect(run([v('10:00', 'done', { completed_at: '11:10' })], '15:00', true)).toBe(10)
    expect(run([v('10:00', 'done', { completed_at: '10:50' })], '15:00', true)).toBe(0)
  })
  it('時間の指定が無い訪問に向かっているときは、直前に終えた訪問の遅れ', () => {
    expect(run([v('10:00', 'done', { completed_at: '11:05' }), v(null, 'moving')], '14:00')).toBe(5)
    expect(run([v(null, 'moving')], '14:00')).toBeNull()
  })
})

describe('delayTone / formatDelay', () => {
  it('10 分以上は赤、1〜9 分は黄', () => {
    expect(delayTone(15)).toBe('danger')
    expect(delayTone(10)).toBe('danger')
    expect(delayTone(3)).toBe('warning')
    expect(delayTone(0)).toBe('none')
    expect(delayTone(null)).toBe('none')
  })
  it('書き方', () => {
    expect(formatDelay(15)).toBe('+15分')
    expect(formatDelay(0)).toBe('定刻')
    expect(formatDelay(-5)).toBe('5分早い')
    expect(formatDelay(null)).toBe('—')
  })
})
