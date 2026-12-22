import { describe, it, expect } from 'vitest'
import { findProfileInBranch, isOsakaDefaultEmail, makeProfileMatcher, opensInOsaka, staffBranchFromProfiles } from './staffBranch'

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

describe('既定を西にする人', () => {
  const match = makeProfileMatcher([
    { employee_id: '000380', email: 'n_ikejiri@fts.co.jp', display_name: '池尻直美', department: '管理センター部' },
    { employee_id: '000063', email: 'h_yoshino@fts.co.jp', display_name: '芳野洋一', department: '管理センター部' },
  ])
  it('部署で決まらない人は、OSAKA_DEFAULT_EMAILS にあれば西', () => {
    expect(staffBranchFromProfiles({ name: '池尻直美', email: 'N_Ikejiri@fts.co.jp', employee_code: '000380' }, match)).toBe('osaka')
  })
  it('一覧に無い人は今までどおり決めない（呼び出し側の既定）', () => {
    expect(staffBranchFromProfiles({ name: '芳野洋一', email: 'h_yoshino@fts.co.jp', employee_code: '000063' }, match)).toBeUndefined()
  })
  it('isOsakaDefaultEmail は大文字・空白を無視する', () => {
    expect(isOsakaDefaultEmail(' H_Kurokawa@fts.co.jp ')).toBe(true)
    expect(isOsakaDefaultEmail('k_ueda@fts.co.jp')).toBe(false)
  })
})

describe('opensInOsaka（東京・大阪を選んだことがない予定管理者・開発者の既定）', () => {
  it('名簿の拠点が西の予定管理者は大阪で開く（川上さん・宮地さんなど）', () => {
    expect(opensInOsaka({ branch: 'osaka', email: 's_kawakami@fts.co.jp' }, 's_kawakami@fts.co.jp')).toBe(true)
  })
  it('名簿の拠点が東の人は大阪にしない', () => {
    expect(opensInOsaka({ branch: 'tokyo', email: 's_dobashi@fts.co.jp' }, 's_dobashi@fts.co.jp')).toBe(false)
  })
  it('エンジ名簿に部署が無い大阪info（o_info）も大阪で開く', () => {
    expect(opensInOsaka({ email: 'o_info@fts.co.jp' }, 'o_info@fts.co.jp')).toBe(true)
  })
  it('名簿に当たらなくても OSAKA_DEFAULT_EMAILS の人は大阪で開く', () => {
    expect(opensInOsaka(undefined, 'N_Ikejiri@fts.co.jp')).toBe(true)
    expect(opensInOsaka(undefined, 'k_ueda@fts.co.jp')).toBe(false)
  })
})

describe('findProfileInBranch（メンバーにいない人の名前から、同じ拠点の名簿の人を探す）', () => {
  const list = [
    { display_name: '近藤　美佳', email: 'm_kondo@fts.co.jp', department: null },
    { display_name: '近藤舞紀', email: 'ma_kondo@fts.co.jp', department: 'エンジニアリング事業部' },
    { display_name: '坂田学', email: null, department: 'エンジニアリング事業部（大阪）' },
    { display_name: '佐藤健文', email: 't_sato@fts.co.jp', department: 'エンジニアリング事業部' },
    { display_name: '佐藤一郎', email: 'i_sato@fts.co.jp', department: 'エンジニアリング事業部' },
  ]
  it('苗字だけでも、その拠点に 1 人なら当てる（部署の無い人は数えない）', () => {
    expect(findProfileInBranch(list, '近藤', 'tokyo')?.display_name).toBe('近藤舞紀')
  })
  it('拠点が違えば当てない', () => {
    expect(findProfileInBranch(list, '近藤', 'osaka')).toBeUndefined()
    expect(findProfileInBranch(list, '坂田', 'osaka')?.display_name).toBe('坂田学')
  })
  it('同じ苗字が 2 人いれば決めない。氏名まで書いてあれば当てる（空白は無視）', () => {
    expect(findProfileInBranch(list, '佐藤', 'tokyo')).toBeUndefined()
    expect(findProfileInBranch(list, '佐藤 健文', 'tokyo')?.display_name).toBe('佐藤健文')
  })
  it('空の名前では探さない', () => {
    expect(findProfileInBranch(list, '', 'tokyo')).toBeUndefined()
    expect(findProfileInBranch(list, null, 'tokyo')).toBeUndefined()
  })
})
