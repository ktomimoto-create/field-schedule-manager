import { describe, expect, it } from 'vitest'
import type { Schedule } from '../types'
import { needsAdminCheck, uncheckedByResult } from './adminCheck'
import { canSendBack, hasSendBackColumns, sendBackFixedPatch, sendBackPatch, sendBackState, sendBackTime, splitSendBacks } from './sendBack'

const s = (o: Partial<Schedule>): Schedule =>
  ({ id: 1, date: '2026-12-29', result: '完了', status: 'confirmed', work_type: '障害', ...o }) as Schedule

const TODAY = '2026-12-29'
const AT = '2026-12-29T01:20:00Z'

describe('差し戻しの流れ', () => {
  it('確認済みを差し戻す → 直しました → 確認する', () => {
    let x = s({ admin_checked_by: '上田', admin_checked_at: AT })
    expect(sendBackState(x)).toBe(null)
    expect(canSendBack(x)).toBe(true)

    x = { ...x, ...sendBackPatch('上田 晃平', ' 交換した部品を書いてください ', AT) }
    expect(sendBackState(x)).toBe('waiting')
    expect(x.send_back_comment).toBe('交換した部品を書いてください')
    expect(x.admin_checked_at).toBe(null)
    // 対応者が直すのを待っている間は、管理者の未確認に数えず、まとめて確認にも入れない
    expect(needsAdminCheck(x, TODAY)).toBe(false)
    expect(uncheckedByResult([x], TODAY).done).toHaveLength(0)
    expect(canSendBack(x)).toBe(false)

    x = { ...x, ...sendBackFixedPatch('平本', '', AT) }
    expect(sendBackState(x)).toBe('fixed')
    expect(x.send_back_reply).toBe(null)
    expect(needsAdminCheck(x, TODAY)).toBe(true)
    // もう一度差し戻せる
    expect(canSendBack(x)).toBe(true)

    x = { ...x, admin_checked_by: '上田', admin_checked_at: AT }
    expect(sendBackState(x)).toBe(null)
    expect(needsAdminCheck(x, TODAY)).toBe(false)
  })

  it('次の日に直しても、管理者の未確認に戻る（今日より前の日は確認済み扱いの決まりに負けない）', () => {
    const x = s({ date: '2026-12-28', send_back_at: AT, send_back_fixed_at: AT })
    expect(needsAdminCheck(x, TODAY)).toBe(true)
    expect(needsAdminCheck(s({ date: '2026-12-28' }), TODAY)).toBe(false)
  })

  it('2 回目の差し戻しは、前の「直しました」とひとことを消す', () => {
    const x = { ...s({ send_back_at: AT, send_back_fixed_at: AT, send_back_reply: '書きました' }), ...sendBackPatch('上田', 'まだ足りません', AT) }
    expect(sendBackState(x)).toBe('waiting')
    expect(x.send_back_reply).toBe(null)
  })
})

describe('差し戻せる予定', () => {
  it('完了・NG だけ。未対応・作業中・キャンセル・休暇・LRT は差し戻せない', () => {
    expect(canSendBack(s({ result: 'NG' }))).toBe(true)
    expect(canSendBack(s({ result: '' }))).toBe(false)
    expect(canSendBack(s({ result: '作業中' }))).toBe(false)
    expect(canSendBack(s({ result: 'キャンセル' }))).toBe(false)
    expect(canSendBack(s({ status: 'cancelled' }))).toBe(false)
    expect(canSendBack(s({ work_type: '休暇' }))).toBe(false)
    expect(canSendBack(s({ id: 'lrt:p1:2026-12-29:1', source: 'lrt' }))).toBe(false)
  })

  it('差し戻したあとでキャンセルになった予定は、差し戻し中に出さない', () => {
    expect(sendBackState(s({ send_back_at: AT, status: 'cancelled' }))).toBe(null)
  })
})

describe('一覧と時刻', () => {
  it('差し戻し中と直し済みに分け、古い順に並べる', () => {
    const list = [
      s({ id: 1, send_back_at: '2026-12-29T03:00:00Z' }),
      s({ id: 2, send_back_at: '2026-12-28T03:00:00Z' }),
      s({ id: 3, send_back_at: AT, send_back_fixed_at: AT }),
      s({ id: 4 }),
    ]
    const r = splitSendBacks(list)
    expect(r.waiting.map(x => x.id)).toEqual([2, 1])
    expect(r.fixed.map(x => x.id)).toEqual([3])
  })

  it('時刻は日本時間の日付つき。無い・読めないときは空', () => {
    expect(sendBackTime(AT)).toBe('12/29 10:20')
    expect(sendBackTime('2026-12-28T20:05:00Z')).toBe('12/29 05:05')
    expect(sendBackTime(null)).toBe('')
    expect(sendBackTime('x')).toBe('')
  })

  it('列が無い DB では差し戻しを出さない', () => {
    expect(hasSendBackColumns([s({})])).toBe(false)
    expect(hasSendBackColumns([s({ send_back_at: null })])).toBe(true)
    expect(hasSendBackColumns([s({ id: 'lrt:1', send_back_at: null })])).toBe(false)
  })
})
