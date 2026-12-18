import { describe, expect, it } from 'vitest'
import type { Schedule } from '../types'
import { adminCheckLabel, adminCheckTime, countUnchecked, needsAdminCheck, uncheckedByResult } from './adminCheck'

const s = (o: Partial<Schedule>): Schedule =>
  ({ id: 1, date: '2026-12-16', result: '完了', status: 'confirmed', work_type: '障害', ...o }) as Schedule

const TODAY = '2026-12-16'

describe('needsAdminCheck（管理者の確認待ちか）', () => {
  it('今日の完了・NG で、まだ確認していないものは確認待ち', () => {
    expect(needsAdminCheck(s({ result: '完了' }), TODAY)).toBe(true)
    expect(needsAdminCheck(s({ result: ' NG ' }), TODAY)).toBe(true)
  })

  it('確認済み・未対応・キャンセル・作業中は確認待ちにしない', () => {
    expect(needsAdminCheck(s({ admin_checked_at: '2026-12-16T04:25:00Z', admin_checked_by: '富本 夏瑞' }), TODAY)).toBe(false)
    expect(needsAdminCheck(s({ result: '' }), TODAY)).toBe(false)
    expect(needsAdminCheck(s({ result: null }), TODAY)).toBe(false)
    expect(needsAdminCheck(s({ result: 'キャンセル', status: 'cancelled' }), TODAY)).toBe(false)
    expect(needsAdminCheck(s({ result: '作業中' }), TODAY)).toBe(false)
  })

  it('今日より前の日の分は確認済みとして扱う（未確認だらけにしない）', () => {
    expect(needsAdminCheck(s({ date: '2026-12-15' }), TODAY)).toBe(false)
  })

  it('LRT（工事進行管理）から読み込んだ予定は対象にしない（予定表の DB に無く、確認を保存できない）', () => {
    expect(needsAdminCheck(s({ id: 'lrt:p1:2026-12-16:1', source: 'lrt' }), TODAY)).toBe(false)
  })

  it('休暇の行は対象にしない', () => {
    expect(needsAdminCheck(s({ work_type: '休暇' }), TODAY)).toBe(false)
  })
})

describe('countUnchecked（管理者 未確認の件数）', () => {
  it('確認待ちの数だけ数える', () => {
    const list = [
      s({ id: 1 }),
      s({ id: 2, result: 'NG' }),
      s({ id: 3, admin_checked_at: '2026-12-16T04:25:00Z' }),
      s({ id: 4, result: '' }),
    ]
    expect(countUnchecked(list, TODAY)).toBe(2)
  })
})

describe('uncheckedByResult（確認待ちを完了と NG に分ける）', () => {
  it('確認待ちだけを、結果で分ける（前後の空白は気にしない）', () => {
    const list = [
      s({ id: 1 }),
      s({ id: 2, result: ' NG ' }),
      s({ id: 3, admin_checked_at: '2026-12-16T04:25:00Z' }),
      s({ id: 4, result: '' }),
      s({ id: 5, result: 'NG', date: '2026-12-15' }),
      s({ id: 6, result: '完了' }),
    ]
    const { done, ng } = uncheckedByResult(list, TODAY)
    expect(done.map(x => x.id)).toEqual([1, 6])
    expect(ng.map(x => x.id)).toEqual([2])
  })
})

describe('adminCheckLabel（確認した人と時刻）', () => {
  it('苗字と日本時間の HH:MM を出す', () => {
    expect(adminCheckLabel(s({ admin_checked_by: '富本 夏瑞', admin_checked_at: '2026-12-16T04:25:00Z' }))).toBe('富本 13:25')
  })

  it('確認していなければ空', () => {
    expect(adminCheckLabel(s({}))).toBe('')
  })

  it('時刻だけも出せる（名前が長くても時刻は切らずに出すため）', () => {
    expect(adminCheckTime(s({ admin_checked_by: '配車担当（予定管理者デモ）', admin_checked_at: '2026-12-16T02:52:00Z' }))).toBe('11:52')
    expect(adminCheckTime(s({}))).toBe('')
  })
})
