import { describe, it, expect } from 'vitest'
import { cancelFieldsOf, hasCancelReason, readAssigneeInput } from './assigneeInput'

describe('readAssigneeInput（月間予定表の対応者の欄）', () => {
  it('空は未設定', () => {
    expect(readAssigneeInput('')).toEqual({ kind: 'empty' })
    expect(readAssigneeInput('  ')).toEqual({ kind: 'empty' })
    expect(readAssigneeInput(null)).toEqual({ kind: 'empty' })
  })
  it('人の名前・名簿に無い協力会社は名前として通す', () => {
    for (const n of ['築地 峻一', 'トーヨー', 'ALSOK大阪', 'sok福岡', 'アンドアンビエンス阿部', '田村(龍)', 'FRFR土屋']) {
      expect(readAssigneeInput(n)).toEqual({ kind: 'name', name: n })
    }
  })
  it('「キャンセル」はキャンセル（事由は備考から）', () => {
    expect(readAssigneeInput('キャンセル')).toEqual({ kind: 'cancel', reason: null })
  })
  it('日付・時期・延期などの事由はキャンセルにして事由を残す', () => {
    expect(readAssigneeInput('12/25へ')).toEqual({ kind: 'cancel', reason: '12/25へ' })
    expect(readAssigneeInput('来年1月へ')).toEqual({ kind: 'cancel', reason: '来年1月へ' })
    expect(readAssigneeInput('来週へ')).toEqual({ kind: 'cancel', reason: '来週へ' })
    expect(readAssigneeInput('延期')).toEqual({ kind: 'cancel', reason: '延期' })
    expect(readAssigneeInput('１２／２５')).toEqual({ kind: 'cancel', reason: '１２／２５' })
  })
})

describe('cancelFieldsOf', () => {
  it('担当を外し、事由を備考の頭に入れる（拠点の印は残す）', () => {
    expect(cancelFieldsOf('12/25へ', '部材東京\n\n[__branch:osaka__]')).toEqual({
      status: 'cancelled', staff_id: null, staff_name: '', course: '', division: '未定',
      notes: '12/25へ / 部材東京\n\n[__branch:osaka__]',
    })
  })
  it('備考が空なら事由だけ。同じ事由が頭にあれば重ねない', () => {
    expect(cancelFieldsOf('来年1月へ', null).notes).toBe('来年1月へ')
    expect(cancelFieldsOf('来年1月へ', '来年1月へ / 部材').notes).toBe('来年1月へ / 部材')
  })
  it('「キャンセル」と入れたときは備考をそのまま', () => {
    expect(cancelFieldsOf(null, '先方都合').notes).toBe('先方都合')
  })
})

describe('hasCancelReason', () => {
  it('入力の事由か、備考（拠点の印を除く）のどちらかが要る', () => {
    expect(hasCancelReason('12/25へ', '')).toBe(true)
    expect(hasCancelReason(null, '先方都合')).toBe(true)
    expect(hasCancelReason(null, '[__branch:tokyo__]')).toBe(false)
    expect(hasCancelReason(null, null)).toBe(false)
  })
})
