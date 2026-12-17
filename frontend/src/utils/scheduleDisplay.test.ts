import { describe, expect, it } from 'vitest'
import { progressOf } from './scheduleDisplay'

describe('progressOf（表の行の色・担当者ごとの件数）', () => {
  it('結果が NG の予定は、完了と同じく済んだ扱い', () => {
    expect(progressOf({ id: 1, result: 'NG' }, [])).toBe('done')
    expect(progressOf({ id: 1, result: '完了' }, [])).toBe('done')
    expect(progressOf({ id: 1, result: '' }, [])).toBe('todo')
  })
})
