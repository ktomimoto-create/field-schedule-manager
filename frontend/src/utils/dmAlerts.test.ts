import { describe, it, expect } from 'vitest'
import { dmAlertOf, firstVisitDeadlineMin, formatAgoShort, formatElapsed, isPositionStale } from './dmAlerts'

const at = (hm: string) => `2026-12-18T${hm}:00+09:00`
const now = (hm: string) => Date.parse(at(hm))
const visit = (target_time: string | null, extra: { stage?: 'todo' | 'moving' | 'working' | 'done'; result?: string | null; started_at?: string | null; time_limit?: string | null } = {}) => ({
  schedule: { target_time, time_limit: extra.time_limit ?? null, result: extra.result ?? null, started_at: extra.started_at ?? null },
  stage: extra.stage ?? ('todo' as const),
})

describe('formatAgoShort / formatElapsed', () => {
  it('1 分未満は「今」、60 分未満は分、それ以上は時間', () => {
    expect(formatAgoShort(at('10:00'), now('10:00'))).toBe('今')
    expect(formatAgoShort(at('10:00'), now('10:12'))).toBe('12分')
    expect(formatAgoShort(at('10:00'), now('12:30'))).toBe('2時間')
  })
  it('経過時間は時間と分', () => {
    expect(formatElapsed(at('10:00'), now('10:25'))).toBe('25分')
    expect(formatElapsed(at('10:00'), now('11:12'))).toBe('1時間12分')
    expect(formatElapsed(at('10:00'), now('11:00'))).toBe('1時間')
  })
})

describe('isPositionStale', () => {
  it('勤務中で 15 分より古い・位置が無いときだけ古い', () => {
    expect(isPositionStale(true, { at: at('10:00') }, now('10:15'))).toBe(false)
    expect(isPositionStale(true, { at: at('10:00') }, now('10:16'))).toBe(true)
    expect(isPositionStale(true, null, now('10:00'))).toBe(true)
    expect(isPositionStale(false, null, now('10:00'))).toBe(false)
  })
})

describe('firstVisitDeadlineMin', () => {
  it('時刻の指定はその時刻', () => {
    expect(firstVisitDeadlineMin([visit('10:00')])).toBe(10 * 60)
  })
  it('時間帯は終わりから作業時間（既定 60 分、TIME があればその時間）を引く', () => {
    expect(firstVisitDeadlineMin([visit('AM')])).toBe(11 * 60)
    expect(firstVisitDeadlineMin([visit('AM', { time_limit: '90' })])).toBe(10 * 60 + 30)
    expect(firstVisitDeadlineMin([visit('12:00迄')])).toBe(11 * 60)
  })
  it('時間帯の始めより前にはしない', () => {
    expect(firstVisitDeadlineMin([visit('AM', { time_limit: '5時間' })])).toBe(9 * 60)
  })
  it('時間の指定が無い・もう始まっている・結果が入っているときは null', () => {
    expect(firstVisitDeadlineMin([visit(null)])).toBeNull()
    expect(firstVisitDeadlineMin([])).toBeNull()
    expect(firstVisitDeadlineMin([visit('10:00'), visit('13:00', { stage: 'done' })])).toBeNull()
    expect(firstVisitDeadlineMin([visit('10:00', { result: '完了' })])).toBeNull()
    expect(firstVisitDeadlineMin([visit('10:00', { started_at: '09:50' })])).toBeNull()
  })
})

describe('dmAlertOf', () => {
  const base = { onShift: false, hasEvents: false, pos: null, visits: [visit('10:00')], date: '2026-12-18' }
  it('勤務中で位置が古いときは、位置の注意', () => {
    expect(dmAlertOf({ ...base, onShift: true, hasEvents: true, pos: { at: at('10:00') }, nowMs: now('10:40') })).toBe('位置が40分届いていません。FE画面が閉じている可能性があります')
    expect(dmAlertOf({ ...base, onShift: true, hasEvents: true, nowMs: now('10:40') })).toContain('位置がまだ届いていません')
  })
  it('勤務中で位置が新しければ何も出さない', () => {
    expect(dmAlertOf({ ...base, onShift: true, hasEvents: true, pos: { at: at('10:30') }, nowMs: now('10:40') })).toBeNull()
  })
  it('記録が無く、最初の訪問に間に合う時刻を過ぎたら勤務開始の注意', () => {
    expect(dmAlertOf({ ...base, nowMs: now('10:00') })).toBeNull()
    expect(dmAlertOf({ ...base, nowMs: now('10:01') })).toBe('最初の訪問（10:00 までに到着）の時刻を過ぎても、勤務開始が押されていません')
  })
  it('勤務終了のあとや、記録がある人には勤務開始の注意を出さない', () => {
    expect(dmAlertOf({ ...base, hasEvents: true, nowMs: now('15:00') })).toBeNull()
  })
})
