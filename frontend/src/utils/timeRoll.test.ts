import { describe, expect, it } from 'vitest'
import { formatClock, formatDuration, isDurationComplete, minuteOptions, parseDuration, parseTargetTime } from './timeRoll'

describe('時間（指定時間）のロール', () => {
  it('時刻・迄・定型を読み、それ以外の書き方はそのまま残す', () => {
    expect(parseTargetTime('9:00')).toEqual({ kind: 'clock', hour: 9, minute: 0, until: false })
    expect(parseTargetTime('17:00迄')).toEqual({ kind: 'clock', hour: 17, minute: 0, until: true })
    expect(parseTargetTime('必ず')).toEqual({ kind: 'preset', value: '必ず' })
    expect(parseTargetTime('')).toEqual({ kind: 'none' })
    expect(parseTargetTime('12/14迄')).toEqual({ kind: 'other', raw: '12/14迄' })
    expect(parseTargetTime('10:00~15:00')).toEqual({ kind: 'clock', hour: 10, minute: 0, until: false, end: { hour: 15, minute: 0 } })
    expect(parseTargetTime('14：00～15：00'.replace(/：/g, ':'))).toEqual({ kind: 'clock', hour: 14, minute: 0, until: false, end: { hour: 15, minute: 0 } })
  })
  it('選んだ時・分・迄から書く', () => {
    expect(formatClock(8, 5, false)).toBe('8:05')
    expect(formatClock(15, 30, true)).toBe('15:30迄')
    expect(formatClock(10, 0, false, { hour: 15, minute: 0 })).toBe('10:00~15:00')
  })
  it('分は 5 分きざみ。今の値が 5 分きざみでなければ足す', () => {
    expect(minuteOptions()).toHaveLength(12)
    expect(minuteOptions(47)).toContain(47)
  })
})

describe('TIME のロール（単位は必須）', () => {
  it('数＋単位を読み書きする', () => {
    expect(parseDuration('30m')).toEqual({ amount: 30, unit: 'm' })
    expect(parseDuration('2h')).toEqual({ amount: 2, unit: 'h' })
    expect(formatDuration({ amount: 1, unit: 'd' })).toBe('1d')
  })
  it('数だけ・単位だけは保存できない', () => {
    expect(isDurationComplete('')).toBe(true)
    expect(isDurationComplete('30m')).toBe(true)
    expect(isDurationComplete('30')).toBe(false)
    expect(isDurationComplete('h')).toBe(false)
  })
})
