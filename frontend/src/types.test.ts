import { describe, expect, it } from 'vitest'
import { compareSchedules, getShortName, splitKnownSurname, findScheduleStaff, findStaffByName, resolveStaffBranch, branchFromDepartment, type Staff, type Schedule, getFullName } from './types'

const staff: Staff[] = [
  { id: 50, name: '原 拓平', role: 'manager', is_active: 0 },
  { id: 5, name: '原 悠介', role: 'staff', is_active: 1 },
  { id: 61, name: '高田晴規', role: 'staff', is_active: 1 },
  { id: 70, name: '杉山 一郎', role: 'staff', is_active: 0 },
  { id: 71, name: '杉山 二郎', role: 'manager', is_active: 1 },
]

describe('findStaffByName', () => {
  it('苗字が複数の人に当たるときは、現役の現地対応者を選ぶ（名簿の順ではない）', () => {
    expect(findStaffByName(staff, '原')?.id).toBe(5)
  })

  it('現役の現地対応者がいなければ、現役の人を選ぶ', () => {
    expect(findStaffByName(staff, '杉山')?.id).toBe(71)
  })

  it('氏名まで書いてあれば、現役でなくてもその人を選ぶ', () => {
    expect(findStaffByName(staff, '原 拓平')?.id).toBe(50)
    expect(findStaffByName(staff, '原拓平')?.id).toBe(50)
  })

  it('1 人にしか当たらない苗字はそのまま選ぶ', () => {
    expect(findStaffByName(staff, '高田')?.id).toBe(61)
  })

  it('名簿に無い名前は選ばない', () => {
    expect(findStaffByName(staff, 'アンドアンビエンス阿部')).toBeUndefined()
  })
})

describe('findScheduleStaff', () => {
  const roster: Staff[] = [
    { id: 22, name: '清水 孔達', role: 'staff', is_active: 1 },
    { id: 29, name: 'FR岡崎', role: 'staff', is_active: 1 },
  ]

  it('委託の行の苗字だけの名前は、自社の FE に結び付けない（委託先の別人）', () => {
    expect(findScheduleStaff(roster, { staff_id: null, staff_name: '清水', division: '委託' })).toBeUndefined()
  })

  it('委託の行でも、名簿の名前と完全に一致すればその人', () => {
    expect(findScheduleStaff(roster, { staff_id: null, staff_name: 'FR岡崎', division: '委託' })?.id).toBe(29)
  })

  it('委託以外の行は苗字だけでも名簿の人に当てる', () => {
    expect(findScheduleStaff(roster, { staff_id: null, staff_name: '清水', division: 'FTS' })?.id).toBe(22)
  })

  it('担当の ID があればそれを使う', () => {
    expect(findScheduleStaff(roster, { staff_id: 22, staff_name: '清水', division: '委託' })?.id).toBe(22)
  })
})

describe('名簿の拠点（東／西）', () => {
  it('エンジ名簿の部署から決める（大阪が付けば西、それ以外のエンジニアリング事業部は東）', () => {
    expect(branchFromDepartment('エンジニアリング事業部')).toBe('tokyo')
    expect(branchFromDepartment('エンジニアリング事業部（大阪）')).toBe('osaka')
    expect(branchFromDepartment('エンジニアリング事業部(大阪)')).toBe('osaka')
  })

  it('福岡・広島の支店も西', () => {
    expect(branchFromDepartment('福岡支店')).toBe('osaka')
    expect(branchFromDepartment('広島支店')).toBe('osaka')
  })

  it('西日本の地名が無いエンジニアリング事業部以外・空は判定しない', () => {
    expect(branchFromDepartment('名古屋支店')).toBeUndefined()
    expect(branchFromDepartment(null)).toBeUndefined()
    expect(branchFromDepartment('')).toBeUndefined()
  })

  it('部署から付けた拠点を優先し、無ければ東（エンジ名簿に無いときは黒川さんだけ西）', () => {
    expect(resolveStaffBranch({ id: 1, name: 'A', branch: 'osaka' })).toBe('osaka')
    expect(resolveStaffBranch({ id: 2, name: 'B' })).toBe('tokyo')
    expect(resolveStaffBranch({ id: 3, name: '黒川', email: 'h_kurokawa@fts.co.jp' })).toBe('osaka')
  })
})

describe('予定の並び（compareSchedules）', () => {
  const row = (id: number, o: Partial<Schedule>): Schedule => ({ id, status: 'free', date: '2026-12-08', property_name: '', staff_id: null, course: null, area: null, unit_number: null, ...o } as Schedule)

  it('コースが空欄でも、担当者のいる予定を委託より先にし、同じ担当者の予定をまとめる', () => {
    const rows = [
      row(1, { division: '委託', area: '三鷹市' }),
      row(2, { staff_id: 27, area: '神奈川区' }),
      row(3, { division: '委託', area: '世田谷区' }),
      row(4, { staff_id: 27, area: '川崎区' }),
      row(5, { staff_id: 27, area: '神奈川区' }),
    ]
    expect([...rows].sort(compareSchedules).map(r => r.id)).toEqual([2, 5, 4, 1, 3])
  })

  it('担当者のいない予定（委託など）は、種別が「委託」の予定を「設置」などのあとにまとめる（それぞれの中はエリア順のまま）', () => {
    const rows = [
      row(1, { work_type: '設置', area: '荒川区' }),
      row(2, { work_type: '委託', area: '市川市' }),
      row(3, { work_type: '設置', area: '杉並区' }),
      row(4, { work_type: '委託', area: '世田谷区' }),
      row(5, { work_type: '設置', area: '西区S' }),
      row(6, { staff_id: 27, work_type: '委託', area: '港区' }),
    ]
    expect([...rows].sort(compareSchedules).map(r => r.id)).toEqual([6, 1, 3, 5, 2, 4])
  })

  it('担当の決まっていない FTS の予定は、区分が委託の予定より上（FTS の一番下）に並べる（2026-12-21 上田さん「委託と委託に挟まれてる」）', () => {
    const rows = [
      row(1, { division: '委託', work_type: '工事', staff_name: '金谷', area: '西区K' }),
      row(2, { division: 'FTS', work_type: '障害', area: '東金市' }),
      row(3, { division: '委託', work_type: 'フリー', area: '中野区' }),
      row(4, { division: 'FTS', work_type: '依頼者承認済', staff_name: '田村(龍)', area: '札幌市' }),
      row(5, { division: '委託', work_type: '委託', staff_name: 'アンドアンビエンス', area: '宇都宮市' }),
      row(6, { staff_id: 27, division: 'FTS', area: '港区' }),
      row(7, { staff_id: 90, division: '委託', course: '91', staff_name: '岡崎', area: '江東区' }),
      row(8, { staff_id: 12, division: 'FTS', course: '5', area: '練馬区' }),
    ]
    // FTS（コース順 → コースの無い人 → 名前だけの人（名簿に当たらない）→ 担当未設定）→ 委託（コースのある人 → エリア順、種別が委託の予定は最後）
    expect([...rows].sort(compareSchedules).map(r => r.id)).toEqual([8, 6, 4, 2, 7, 1, 3, 5])
  })

  it('コースがある予定はコース順のまま', () => {
    const rows = [row(1, { staff_id: 9, course: '3' }), row(2, { staff_id: 1, course: '10' }), row(3, { staff_id: 5, course: '1' })]
    expect([...rows].sort(compareSchedules).map(r => r.id)).toEqual([3, 1, 2])
  })

  it('結果だけキャンセルの予定も、予定がキャンセルの予定と同じく一番下へ（2026-12-21 上田さん「キャンセルにしたら下に自動で行くのでは？」）', () => {
    const rows = [
      row(1, { staff_id: 9, course: '1' }),
      row(2, { course: '1', result: 'キャンセル' }),
      row(3, { staff_id: 5, course: '2' }),
      row(4, { status: 'cancelled' }),
    ]
    expect([...rows].sort(compareSchedules).map(r => r.id)).toEqual([1, 3, 2, 4])
  })
})

describe('getShortName（佐藤が 2 人）', () => {
  it('大阪の佐藤 正治さんは「佐藤正治」、東京の佐藤 健文さんは「佐藤」', () => {
    expect(getShortName('佐藤正治')).toBe('佐藤正治')
    expect(getShortName('佐藤 正治')).toBe('佐藤正治')
    expect(getShortName('佐藤 健文')).toBe('佐藤')
  })
})

describe('getShortName / splitKnownSurname（原と原口）', () => {
  it('空白の無い「原口幸士」は「原」ではなく「原口」、「原 悠介」は「原」', () => {
    expect(getShortName('原口幸士')).toBe('原口')
    expect(getShortName('原口 幸士')).toBe('原口')
    expect(getShortName('原 悠介')).toBe('原')
    expect(getShortName('原悠介')).toBe('原')
  })
  it('名簿の名前に空白を入れるときも長い姓から合わせる（「原 口幸士」にしない）', () => {
    expect(splitKnownSurname('原口幸士')).toBe('原口 幸士')
    expect(splitKnownSurname('原悠介')).toBe('原 悠介')
    expect(splitKnownSurname('原 悠介')).toBe('原 悠介')
    expect(splitKnownSurname('山田太郎')).toBe('山田太郎')
    expect(splitKnownSurname('原')).toBe('原')
  })
})

describe('getShortName（名簿で空白の無い人も苗字だけ）', () => {
  it('2026-12-21 上田さん「川上さんがなぜ川上だけ？他フルネームなのに」: 渡部・農山なども苗字だけにする', () => {
    expect(getShortName('川上秀一郎')).toBe('川上')
    expect(getShortName('渡部凌平')).toBe('渡部')
    expect(getShortName('農山剛司')).toBe('農山')
    expect(getShortName('佐々部恵理')).toBe('佐々部')
    expect(getShortName('森久典')).toBe('森')
    expect(getShortName('米田岳人')).toBe('米田')
    expect(splitKnownSurname('片山章太')).toBe('片山 章太')
  })
})

describe('getFullName', () => {
  it('姓名を半角の空白 1 つで出す（空白の無い名前は既知の苗字で切る）', () => {
    expect(getFullName('原口幸士')).toBe('原口 幸士')
    expect(getFullName('平本 篤')).toBe('平本 篤')
    expect(getFullName('佐藤　正治')).toBe('佐藤 正治')
  })
  it('委託の呼び名・フーギーさん・空は短い名前のまま', () => {
    expect(getFullName('FR宮本')).toBe('宮本')
    expect(getFullName('FE 武田')).toBe('武田')
    expect(getFullName('フーギー')).toBe('フーギー')
    expect(getFullName('')).toBe('')
    expect(getFullName(null)).toBe('')
  })
})
