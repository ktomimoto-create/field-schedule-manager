import { describe, it, expect } from 'vitest'
import { mapStaffOf } from './dmPeople'

const staff = [{ id: 1, name: '上田晃平' }, { id: 2, name: '富本' }] as never[]

describe('動態マップに出す担当（左の一覧に行が出る、名簿にいる人だけ）', () => {
  it('名簿の id が合う予定はその人', () => {
    expect(mapStaffOf({ staff_id: 2, staff_name: '富本' }, staff)).toMatchObject({ id: 2 })
  })
  it('名簿にいない担当名だけの予定（東洋実業など）は出さない', () => {
    expect(mapStaffOf({ staff_id: null, staff_name: '東洋実業' }, staff)).toBeUndefined()
    expect(mapStaffOf({ staff_id: 99, staff_name: '東洋実業' }, staff)).toBeUndefined()
  })
  it('担当が空の予定も出さない', () => {
    expect(mapStaffOf({ staff_id: null, staff_name: '' }, staff)).toBeUndefined()
  })
})
