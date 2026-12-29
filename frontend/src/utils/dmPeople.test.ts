import { describe, it, expect } from 'vitest'
import { consignIdOf, consignNameOf, isConsignVisit, mapStaffOf } from './dmPeople'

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

describe('名簿にいない委託（「委託」を押したときだけ出す）', () => {
  const s = (over: object) => ({ staff_id: null, staff_name: '見本警備', division: '委託', work_type: '障害', ...over })
  it('区分が委託で、名簿にいない担当名の予定は、その名前', () => {
    expect(consignNameOf(s({}), staff)).toBe('見本警備')
    expect(consignNameOf(s({ staff_id: 99 }), staff)).toBe('見本警備')
    expect(consignNameOf(s({ staff_name: ' ' }), staff)).toBe('担当なし')
  })
  it('名簿にいる人・委託でない予定は対象外', () => {
    expect(consignNameOf(s({ staff_id: 2 }), staff)).toBeNull()
    expect(consignNameOf(s({ division: 'FTS' }), staff)).toBeNull()
  })
  it('切り替えの対象は、名簿の委託の人の予定と、名簿にいない委託の予定（社員の予定は区分が委託でも対象外）', () => {
    const roster = [{ id: 1, name: '見本 一郎', default_course: '1', employee_code: '000001' }, { id: 90, name: 'FE見本田', default_course: '90', employee_code: '' }] as never[]
    expect(isConsignVisit(s({ staff_id: 90, division: 'FTS' }), roster)).toBe(true)
    expect(isConsignVisit(s({}), roster)).toBe(true)
    expect(isConsignVisit(s({ staff_id: 1 }), roster)).toBe(false)
    expect(isConsignVisit(s({ division: 'FTS' }), roster)).toBe(false)
  })
  it('番号は負で、同じ名前なら同じ', () => {
    const a = consignIdOf('見本警備')
    expect(a).toBeLessThan(0)
    expect(consignIdOf('例田設備')).not.toBe(a)
    expect(consignIdOf('見本警備')).toBe(a)
  })
})
