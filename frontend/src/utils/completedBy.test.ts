import { describe, it, expect } from 'vitest'
import { completedByOf, resultOfAudit, type ResultAudit } from './completedBy'

const staff = [
  { id: 1, name: '平本 篤', email: 'a_hiramoto@fts.co.jp' },
  { id: 2, name: '上田 晃平', email: 'k_ueda@fts.co.jp' },
]
const fe = (schedule_id: number, occurred_at: string, staff_id = 1) => ({ schedule_id, kind: 'finish' as const, staff_id, occurred_at })
const au = (schedule_id: number, result: string, timestamp: string, changed_by = 'k_ueda@fts.co.jp'): ResultAudit =>
  ({ schedule_id, details: `予定の結果を更新しました: ${result}`, changed_by, timestamp })
const s = (id: number, result: string | null, updated_by: string | null = null) => ({ id, result, updated_by, created_by: null })

describe('completedByOf', () => {
  it('FE 画面で完了を押した人', () => {
    expect(completedByOf(s(10, '完了'), [fe(10, '2026-12-21T02:00:00Z')], [], staff)).toMatchObject({ name: '平本', via: 'fe' })
  })
  it('表で完了にした人（メールから名前）', () => {
    expect(completedByOf(s(10, '完了'), [], [au(10, '完了', '2026-12-21T03:00:00Z')], staff)).toMatchObject({ name: '上田', via: 'app' })
  })
  it('FE と表の両方があれば新しい方', () => {
    expect(completedByOf(s(10, '完了'), [fe(10, '2026-12-21T02:00:00Z')], [au(10, '完了', '2026-12-21T03:00:00Z')], staff)?.via).toBe('app')
    expect(completedByOf(s(10, '完了'), [fe(10, '2026-12-21T04:00:00Z')], [au(10, '完了', '2026-12-21T03:00:00Z')], staff)?.via).toBe('fe')
  })
  it('いちばん新しい結果の記録が今の結果と違えば使わない', () => {
    expect(completedByOf(s(10, 'NG'), [], [au(10, '完了', '2026-12-21T03:00:00Z')], staff)).toBeNull()
  })
  it('記録が無くシートから取り込んだ予定は「シート」', () => {
    expect(completedByOf(s(10, '完了', 'シート取り込み'), [], [], staff)).toMatchObject({ name: 'シート', via: 'sheet' })
  })
  it('完了・NG 以外や、名簿に無いメールの扱い', () => {
    expect(completedByOf(s(10, ''), [fe(10, '2026-12-21T02:00:00Z')], [], staff)).toBeNull()
    expect(completedByOf(s(10, 'NG'), [], [au(10, 'NG', '2026-12-21T03:00:00Z', 'x_tanaka@fts.co.jp')], staff)).toMatchObject({ name: 'x_tanaka' })
  })
  it('resultOfAudit', () => {
    expect(resultOfAudit('予定の結果を更新しました: 完了')).toBe('完了')
    expect(resultOfAudit('管理者確認をしました（上田）')).toBeNull()
  })
})
