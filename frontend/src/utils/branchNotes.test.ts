import { describe, expect, it } from 'vitest'
import { notesWithBranch } from './branchNotes'

describe('notesWithBranch', () => {
  it('部分更新（notes なし）は今の備考を残して拠点の印を付ける', () => {
    const existing = { notes: '23\n\n[__branch:tokyo__]' }
    expect(notesWithBranch({ id: 1, request_number: '12612070060' }, existing, 'tokyo')).toBe(
      '23\n\n[__branch:tokyo__]',
    )
  })

  it('同行の同期を止める印など、ほかの印も残す', () => {
    const existing = { notes: 'メモ\n\n[__no_sync__]\n\n[__branch:osaka__]' }
    expect(notesWithBranch({ id: 1, result: '完了' }, existing, 'osaka')).toBe(
      'メモ\n\n[__no_sync__]\n\n[__branch:osaka__]',
    )
  })

  it('notes を送ってきたときはそれを使う（null は空にする指示）', () => {
    const existing = { notes: '古い備考' }
    expect(notesWithBranch({ id: 1, notes: '新しい備考' }, existing, 'tokyo')).toBe(
      '新しい備考\n\n[__branch:tokyo__]',
    )
    expect(notesWithBranch({ id: 1, notes: null }, existing, 'tokyo')).toBe('[__branch:tokyo__]')
  })

  it('新規で備考が無ければ拠点の印だけ', () => {
    expect(notesWithBranch({ property_name: 'A' }, null, 'tokyo')).toBe('[__branch:tokyo__]')
  })

  it('拠点の印が付いたままでも二重にしない', () => {
    expect(notesWithBranch({ notes: 'x\n\n[__branch:tokyo__]' }, null, 'osaka')).toBe('x\n\n[__branch:osaka__]')
  })
})
