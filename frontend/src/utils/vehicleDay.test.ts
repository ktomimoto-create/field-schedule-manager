import { describe, expect, it } from 'vitest'
import { isBikeModel, personTransportOf, plateLabel, transportOf, TRANSPORT_SVG, type VehicleUse } from './vehicleDay'
import type { Staff } from '../types'

const use = (o: Partial<VehicleUse>): VehicleUse => ({ reg_no: '8991', model: 'N-BOX', users: ['池宮'], funnavi: true, starts_at: '2026-12-17T23:00:00Z', ends_at: '2026-12-18T11:00:00Z', ...o })

describe('plateLabel・isBikeModel', () => {
  it('4 桁のナンバーは「89-91」の形、それ以外はそのまま', () => {
    expect(plateLabel('8991')).toBe('89-91')
    expect(plateLabel('130')).toBe('130')
  })
  it('バイクの車種を見分ける', () => {
    expect(isBikeModel('CBF600S')).toBe(true)
    expect(isBikeModel('PCX150')).toBe(true)
    expect(isBikeModel('トリシティ155')).toBe(true)
    expect(isBikeModel('フォルツァ')).toBe(true)
    expect(isBikeModel('N-BOX')).toBe(false)
  })
})

describe('transportOf（その人のその日の移動）', () => {
  const today = '2026-12-18'
  it('Funnavi の予約があればその車（ナンバー）', () => {
    const t = transportOf('池宮 拓也', [use({})], today, today)
    expect(t).toMatchObject({ kind: 'car', label: '89-91' })
    expect(t?.title).toContain('N-BOX 8991')
    expect(t?.title).toContain('8:00〜20:00')
  })
  it('予約が無く、専用のバイクの基本利用者ならバイク', () => {
    const t = transportOf('阿部 光男', [use({ reg_no: '6692', model: 'フォルツァ', users: ['阿部'], funnavi: false, starts_at: null, ends_at: null })], today, today)
    expect(t).toMatchObject({ kind: 'bike', label: 'バイク' })
  })
  it('予約の車と専用のバイクの両方なら、予約の車を優先する', () => {
    const t = transportOf('阿部 光男', [
      use({ reg_no: '6692', model: 'フォルツァ', users: ['阿部'], funnavi: false, starts_at: null, ends_at: null }),
      use({ reg_no: '130', model: 'NV100', users: ['阿部'] }),
    ], today, today)
    expect(t).toMatchObject({ kind: 'car', label: '130' })
  })
  it('朝 9:00 までに返す予約は、その日の車に数えない（2026-12-23 藤井さんの 100、0:00〜8:30）', () => {
    const d = '2026-12-23'
    const morning = use({ reg_no: '100', model: 'NV100', users: ['藤井'], starts_at: '2026-12-22T15:00:00Z', ends_at: '2026-12-22T23:30:00Z' })
    expect(transportOf('藤井 翔平', [morning], d, d)).toEqual({ kind: 'train', label: '電車', title: '100 の予約は朝 8:30 まで（電車・徒歩）' })
    // ちょうど 9:00 も返却。9:00 を過ぎれば、その日の車
    expect(transportOf('藤井 翔平', [{ ...morning, ends_at: '2026-12-23T00:00:00Z' }], d, d)?.kind).toBe('train')
    expect(transportOf('藤井 翔平', [{ ...morning, ends_at: '2026-12-23T00:30:00Z' }], d, d)).toMatchObject({ kind: 'car', label: '100' })
    // 返したあとに別の車を借りていれば、そちら。専用の車・バイクがあれば、そちら
    expect(transportOf('藤井 翔平', [morning, use({ reg_no: '8991', users: ['藤井'], starts_at: '2026-12-23T00:00:00Z', ends_at: '2026-12-23T09:00:00Z' })], d, d)?.label).toBe('89-91')
    expect(transportOf('藤井 翔平', [morning, use({ reg_no: '6692', model: 'フォルツァ', users: ['藤井'], funnavi: false, starts_at: null, ends_at: null })], d, d)?.kind).toBe('bike')
    // 前の日の画面では、翌朝まで借りている車としてそのまま出す
    expect(transportOf('藤井 翔平', [{ ...morning, starts_at: '2026-12-22T00:00:00Z' }], '2026-12-22', d)).toMatchObject({ kind: 'car', label: '100' })
  })
  it('今日・過去で車もバイクも無ければ電車', () => {
    expect(transportOf('鈴木 花子', [use({})], today, today)).toMatchObject({ kind: 'train', label: '電車' })
    expect(transportOf('鈴木 花子', [use({})], '2026-12-17', today)).toMatchObject({ kind: 'train' })
  })
  it('明日以降は Funnavi の予約がまだ取り込まれていないので、電車とは言わない（専用車・専用バイクは出す）', () => {
    expect(transportOf('鈴木 花子', [], '2026-12-19', today)).toBeNull()
    expect(transportOf('阿部 光男', [use({ reg_no: '6692', model: 'フォルツァ', users: ['阿部'], funnavi: false, starts_at: null, ends_at: null })], '2026-12-19', today)).toMatchObject({ kind: 'bike' })
  })
  it('読めないとき（null）・名前が無いときは出さない', () => {
    expect(transportOf('池宮 拓也', null, today, today)).toBeNull()
    expect(transportOf('', [use({})], today, today)).toBeNull()
  })
  it('FR の共用車は、名前が FR で始まる人', () => {
    expect(transportOf('FR中村', [use({ reg_no: '6750', model: 'HIACE', users: ['FR'], funnavi: false, starts_at: null, ends_at: null })], today, today)).toMatchObject({ kind: 'car', label: '67-50' })
  })
})

describe('transportOf（自家用車に決めている人）', () => {
  it('清水さんは Fun-navi の予約や日付に関係なく自家用車', () => {
    const want = { kind: 'car', label: '自家用車', title: '自家用車（固定）', fixed: true }
    expect(transportOf('清水 孔達', [], '2026-12-21', '2026-12-21')).toEqual(want)
    expect(transportOf('清水　孔達', null, '2026-12-24', '2026-12-21')).toEqual(want)
  })
  it('同じ苗字でも名前が違えば今までどおり', () => {
    expect(transportOf('清水 太郎', [], '2026-12-21', '2026-12-21')?.label).toBe('電車')
  })
})

describe('personTransportOf（動態マップ・FE画面の人ごとの移動）', () => {
  const today = '2026-12-18'
  const fts = { id: 1, name: '池宮 拓也', employee_code: '1234', default_course: '3', branch: 'tokyo' } as unknown as Staff
  const visit = (o: { transport?: string | null; division?: string | null; work_type?: string | null } = {}) => ({ transport: null, division: '障害', work_type: '障害', ...o })
  it('東京の FTS の人は Fun-navi から（表と同じ）', () => {
    expect(personTransportOf(fts, [visit()], [use({})], today, today)).toMatchObject({ kind: 'car', label: '89-91' })
  })
  it('予定に手で入れた移動があれば、それを出す（種類は文字から）', () => {
    expect(personTransportOf(fts, [visit(), visit({ transport: '電車' })], [use({})], today, today)).toMatchObject({ kind: 'train', label: '電車', manual: true })
    expect(personTransportOf(fts, [visit({ transport: '社用車 12-34' })], null, today, today)).toMatchObject({ kind: 'car', label: '社用車 12-34', manual: true })
  })
  it('大阪の人・委託の人・委託の予定だけの人には自動で出さない', () => {
    expect(personTransportOf({ ...fts, branch: 'osaka' } as Staff, [visit()], [use({})], today, today)).toBeNull()
    expect(personTransportOf({ ...fts, default_course: '95' } as Staff, [visit()], [use({})], today, today)).toBeNull()
    expect(personTransportOf(fts, [visit({ division: '委託' })], [use({})], today, today)).toBeNull()
  })
  it('予定が無い日・名簿に無い人', () => {
    expect(personTransportOf(fts, [], [use({})], today, today)).toMatchObject({ kind: 'car' })
    expect(personTransportOf(undefined, [visit()], [use({})], today, today)).toBeNull()
  })
  it('ピンの印は 3 種類とも線の形がある', () => {
    for (const k of ['car', 'bike', 'train'] as const) expect(TRANSPORT_SVG[k]).toMatch(/<(path|circle) /)
  })
})
