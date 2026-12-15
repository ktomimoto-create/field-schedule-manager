import { describe, expect, it } from 'vitest'
import { boxText, isAddedSchedule } from './addedSchedule'

describe('追加（あとから足した予定）', () => {
  it('BOX が「追加」の行と、アプリの「予定を追加」で入れた予定は追加。取り込みの普通の行は追加でない', () => {
    expect(isAddedSchedule({ box: '追加', created_by: 'シート取り込み' })).toBe(true)
    expect(isAddedSchedule({ box: null, created_by: '富本　夏瑞' })).toBe(true)
    expect(isAddedSchedule({ box: '12', created_by: 'シート取り込み' })).toBe(false)
    expect(isAddedSchedule({ box: null, created_by: null })).toBe(false)
  })
  it('BOX の欄には「追加」を出さず、数はそのまま出す', () => {
    expect(boxText('追加')).toBe('')
    expect(boxText('12')).toBe('12')
    expect(boxText(null)).toBe('')
  })
})
