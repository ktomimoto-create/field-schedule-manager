import { describe, expect, it } from 'vitest'
import { isResultClosed, resultChange, resultLabel, isCancelledSchedule, markCancelledCoWorkerChildren, hideAssigneesIfCancelled, isPendingTransfer, revertFromCancelFields } from './result'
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

describe('markCancelledCoWorkerChildren（親がキャンセルなら同行者の子予定もキャンセル扱い）', () => {
  it('親がキャンセルの子予定は status を cancelled にする（元の配列は変えない）', () => {
    const parent = makeSchedule({ id: 10, status: 'cancelled' })
    const child = makeSchedule({ id: 11, status: 'confirmed', notes: 'メモ\n\n[__parent_id:10__]' })
    const list = [parent, child]
    const out = markCancelledCoWorkerChildren(list)
    expect(out[1].status).toBe('cancelled')
    expect(child.status).toBe('confirmed')
  })
  it('親の結果がキャンセル（予定は確定）でも子はキャンセル扱い', () => {
    const out = markCancelledCoWorkerChildren([
      makeSchedule({ id: 10, status: 'confirmed', result: 'キャンセル' }),
      makeSchedule({ id: 11, status: 'confirmed', notes: '[__parent_id:10__]' }),
    ])
    expect(isCancelledSchedule(out[1])).toBe(true)
  })
  it('親がキャンセルでなければ何も変えず、同じ配列を返す', () => {
    const list = [
      makeSchedule({ id: 10, status: 'confirmed' }),
      makeSchedule({ id: 11, status: 'confirmed', notes: '[__parent_id:10__]' }),
    ]
    expect(markCancelledCoWorkerChildren(list)).toBe(list)
  })
})

describe('hideAssigneesIfCancelled（キャンセルの予定は対応者・同行者・移動を空で見せる）', () => {
  it('予定がキャンセルなら対応者・同行者・移動・コースを空にする', () => {
    const s = makeSchedule({ status: 'cancelled', staff_id: 5, staff_name: '原', co_worker: '高倉', transport: '電車', course: '5' })
    const out = hideAssigneesIfCancelled(s)
    expect(out).toMatchObject({ staff_id: null, staff_name: '', co_worker: null, transport: null, course: '' })
  })
  it('結果だけキャンセル（予定は確定）でも空にする', () => {
    const out = hideAssigneesIfCancelled(makeSchedule({ status: 'confirmed', result: 'キャンセル', staff_id: 46, staff_name: '高田' }))
    expect(out.staff_id).toBeNull()
    expect(out.staff_name).toBe('')
  })
  it('キャンセルでない予定はそのまま返す', () => {
    const s = makeSchedule({ status: 'confirmed', result: '完了', staff_id: 5, co_worker: '高倉' })
    expect(hideAssigneesIfCancelled(s)).toBe(s)
  })
})

describe('isPendingTransfer（行動予定へ移す対象）', () => {
  it('まだ移していない予定だけが対象', () => {
    expect(isPendingTransfer(makeSchedule({ is_transferred: 0 }))).toBe(true)
    expect(isPendingTransfer(makeSchedule({ is_transferred: undefined }))).toBe(true)
    expect(isPendingTransfer(makeSchedule({ is_transferred: 1 }))).toBe(false)
  })

  it('移す前にキャンセルになった予定は対象にしない（予定・結果のどちらのキャンセルも）', () => {
    expect(isPendingTransfer(makeSchedule({ is_transferred: 0, status: 'cancelled' }))).toBe(false)
    expect(isPendingTransfer(makeSchedule({ is_transferred: 0, result: 'キャンセル' }))).toBe(false)
  })

  it('親がキャンセルの同行者の子予定も対象にしない', () => {
    const list = markCancelledCoWorkerChildren([
      makeSchedule({ id: 10, status: 'cancelled', is_transferred: 0 }),
      makeSchedule({ id: 11, status: 'confirmed', is_transferred: 0, notes: '[__parent_id:10__]' }),
    ])
    expect(list.filter(isPendingTransfer)).toEqual([])
  })
})

describe('revertFromCancelFields', () => {
  it('キャンセルの予定を未対応に戻すと、区分は未定・対応者・同行者・移動・コースは空', () => {
    expect(revertFromCancelFields({ status: 'cancelled', result: 'キャンセル' }, '')).toEqual({
      division: '未定', staff_id: null, staff_name: '', co_worker: null, transport: null, course: null,
    })
    // 結果だけキャンセル（予定は確定）の行も同じ
    expect(revertFromCancelFields({ status: 'confirmed', result: 'キャンセル' }, '')?.division).toBe('未定')
  })
  it('キャンセルから完了・NG にしたとき、キャンセルでない予定を未対応にしたときは何も変えない', () => {
    expect(revertFromCancelFields({ status: 'cancelled', result: 'キャンセル' }, '完了')).toBeNull()
    expect(revertFromCancelFields({ status: 'cancelled', result: 'キャンセル' }, 'NG')).toBeNull()
    expect(revertFromCancelFields({ status: 'confirmed', result: '完了' }, '')).toBeNull()
    expect(revertFromCancelFields(undefined, '')).toBeNull()
  })
})
