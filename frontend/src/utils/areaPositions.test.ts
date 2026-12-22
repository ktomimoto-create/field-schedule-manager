import { describe, expect, it, vi } from 'vitest'

vi.mock('../supabaseClient', () => ({ supabase: {} }))

import { areaKeyOf, areaQueryFallback, areaQueryFromAddress } from './areaPositions'

describe('areaQueryFromAddress（物件の住所から県＋市＋区を切り出す）', () => {
  it('エリアの名前までを切り出す。見分けの印は外して探す', () => {
    expect(areaQueryFromAddress('大阪府大阪市城東区野江2丁目1-1', '城東区')).toBe('大阪府大阪市城東区')
    expect(areaQueryFromAddress('神奈川県横浜市中区山下町1', '中区')).toBe('神奈川県横浜市中区')
    expect(areaQueryFromAddress('東京都中央区晴海1-1', '中央区T')).toBe('東京都中央区')
    expect(areaQueryFromAddress('千葉県流山市おおたかの森1', '流山市')).toBe('千葉県流山市')
  })
  it('住所にエリアの名前が無い・空なら空', () => {
    expect(areaQueryFromAddress('東京都江東区1-1', '港区')).toBe('')
    expect(areaQueryFromAddress('', '港区')).toBe('')
    expect(areaQueryFromAddress('東京都江東区1-1', '')).toBe('')
  })
})

describe('areaQueryFallback（住所が無いときの県＋エリア）', () => {
  it('23区・都下は東京都、市は県名を付ける', () => {
    expect(areaQueryFallback('23', '練馬区')).toBe('東京都練馬区')
    expect(areaQueryFallback('', '中央区T')).toBe('東京都中央区')
    expect(areaQueryFallback('都下', '府中市')).toBe('東京都府中市')
    expect(areaQueryFallback('千葉', '流山市')).toBe('千葉県流山市')
    expect(areaQueryFallback('大阪府', '草津市')).toBe('大阪府草津市')
  })
  it('23区以外の区は市が分からず外れるので調べない', () => {
    expect(areaQueryFallback('神奈川', '中区')).toBe('')
    expect(areaQueryFallback('大阪府', '城東区')).toBe('')
  })
})

describe('areaKeyOf', () => {
  it('県別|エリア', () => {
    expect(areaKeyOf({ prefecture: ' 23 ', area: '練馬区' })).toBe('23|練馬区')
    expect(areaKeyOf({ prefecture: null, area: null })).toBe('|')
  })
})
