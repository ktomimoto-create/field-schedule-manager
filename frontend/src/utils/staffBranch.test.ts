import { describe, it, expect } from 'vitest'
import { makeProfileMatcher, staffBranchFromProfiles } from './staffBranch'

const profiles = [
  { display_name: '片山章太', email: 's_katayama@fts.co.jp', employee_id: null, department: '福岡支店' },
  { display_name: '坂田学', email: null, employee_id: '100034', department: 'エンジニアリング事業部（大阪）' },
  { display_name: '上田晃平', email: 'k_ueda@fts.co.jp', employee_id: '000367', department: 'エンジニアリング事業部' },
  { display_name: '佐藤健文', email: 't_sato@fts.co.jp', employee_id: '000001', department: 'エンジニアリング事業部' },
  { display_name: '佐藤健文', email: 't_sato2@fts.co.jp', employee_id: '000002', department: 'エンジニアリング事業部（大阪）' },
]

describe('名簿の人の拠点（エンジ名簿の部署から）', () => {
  const match = makeProfileMatcher(profiles)

  it('社員番号で当てる', () => {
    expect(staffBranchFromProfiles({ name: 'x', employee_code: '000367' }, match)).toBe('tokyo')
  })

  it('社員番号が当たらなければメールで当てる（福岡支店は西）', () => {
    expect(staffBranchFromProfiles({ name: '片山章太', email: 'S_Katayama@fts.co.jp', employee_code: '000699' }, match)).toBe('osaka')
  })

  it('社員番号もメールも当たらなければ氏名で当てる（空白は無視）', () => {
    expect(staffBranchFromProfiles({ name: '坂田 学', email: 'm_sakata@fts.co.jp', employee_code: '500062' }, match)).toBe('osaka')
  })

  it('同じ氏名が 2 人いるときは氏名では決めない', () => {
    expect(staffBranchFromProfiles({ name: '佐藤 健文' }, match)).toBeUndefined()
  })

  it('どれにも当たらなければ undefined', () => {
    expect(staffBranchFromProfiles({ name: 'FR土屋' }, match)).toBeUndefined()
  })
})
