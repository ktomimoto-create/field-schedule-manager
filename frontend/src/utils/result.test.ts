import { describe, expect, it } from 'vitest'
import { isResultClosed, resultChange, resultLabel, isCancelledSchedule } from './result'
import { makeSchedule } from '../test/factories'

describe('isResultClosed（その日の対応が済んだ結果）', () => {
  it('完了・NG・キャンセルは済み、空・作業中は済んでいない', () => {
    expect(isResultClosed('完了')).toBe(true)
    expect(isResultClosed('NG')).toBe(true)
    expect(isResultClosed('キャンセル')).toBe(true)
    expect(isResultClosed(' NG ')).toBe(true)
    expect(isResultClosed('')).toBe(false)
    expect(isResultClosed(null)).toBe(false)
    expect(isResultClosed('作業中')).toBe(false)
  })
})

describe('resultLabel', () => {
  it('結果の文字を出す。空なら未対応', () => {
    expect(resultLabel('完了')).toBe('完了')
    expect(resultLabel('NG')).toBe('NG')
    expect(resultLabel('キャンセル')).toBe('キャンセル')
    expect(resultLabel('')).toBe('未対応')
    expect(resultLabel(null)).toBe('未対応')
  })
})

describe('resultChange（結果を選んだときに書く値）', () => {
  it('完了・NG は今の時刻を完了の時刻にし、開始が空なら開始にも入れる', () => {
    expect(resultChange(makeSchedule({ started_at: null }), '完了', '10:30'))
      .toEqual({ result: '完了', startedAt: '10:30', completedAt: '10:30' })
    expect(resultChange(makeSchedule({ started_at: '09:00' }), 'NG', '10:30'))
      .toEqual({ result: 'NG', startedAt: '09:00', completedAt: '10:30' })
  })

  it('キャンセルは時刻を消し、予定もキャンセルにする', () => {
    expect(resultChange(makeSchedule({ started_at: '09:00', completed_at: '10:00' }), 'キャンセル', '10:30'))
      .toEqual({ result: 'キャンセル', startedAt: null, completedAt: null, status: 'cancelled' })
  })

  it('未対応に戻すと時刻を消す', () => {
    expect(resultChange(makeSchedule({ result: '完了', started_at: '09:00', completed_at: '10:00' }), '', '10:30'))
      .toEqual({ result: '', startedAt: null, completedAt: null })
  })

  it('キャンセルの予定をほかの結果にすると、予定を確定に戻す', () => {
    const cancelled = makeSchedule({ result: 'キャンセル', status: 'cancelled' })
    expect(resultChange(cancelled, '', '10:30')).toEqual({ result: '', startedAt: null, completedAt: null, status: 'confirmed' })
    expect(resultChange(cancelled, '完了', '10:30')).toEqual({ result: '完了', startedAt: '10:30', completedAt: '10:30', status: 'confirmed' })
  })
})

describe('isCancelledSchedule', () => {
  it('予定がキャンセルか、結果がキャンセルならキャンセル', () => {
    expect(isCancelledSchedule({ status: 'cancelled', result: null })).toBe(true)
    expect(isCancelledSchedule({ status: 'confirmed', result: ' キャンセル ' })).toBe(true)
    expect(isCancelledSchedule({ status: 'confirmed', result: '完了' })).toBe(false)
    expect(isCancelledSchedule({ status: 'free', result: null })).toBe(false)
  })
})
