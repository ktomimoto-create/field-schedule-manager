import { describe, expect, it } from 'vitest'
import { isBikeModel, plateLabel, transportOf, type VehicleUse } from './vehicleDay'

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
