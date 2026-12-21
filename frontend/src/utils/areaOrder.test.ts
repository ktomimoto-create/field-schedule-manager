import { describe, expect, it } from 'vitest'
import { AREA_ORDER, orderPlaces } from './areaOrder'

const p = (key: string, prefLabel: string, distKm: number | null, areaLabel = key) => ({ key, prefLabel, areaLabel, dist: distKm === null ? null : distKm * 1000 })
const keys = (xs: { key: string }[]) => xs.map(x => x.key)

describe('orderPlaces（人の枠の回るエリアを拠点から近い順に）', () => {
  it('東: 23区 → 都下 → 神奈川 → 千葉 → 埼玉、そのあとはいちばん近い物件のある県から。県の中は近い順', () => {
    const items = [
      p('練馬区', '23区', 9),
      p('茨城A', '茨城県', 60),
      p('川口市', '埼玉県', 13),
      p('千代田区', '23区', 1),
      p('静岡A', '静岡県', 120),
      p('都筑区', '神奈川県', 25),
      p('八王子市', '東京都下', 40),
      p('浦安市', '千葉県', 14),
      p('栃木A', '栃木県', 90),
      p('茨城B', '茨城県', 45),
    ]
    expect(keys(orderPlaces(items, 'tokyo'))).toEqual(['千代田区', '練馬区', '八王子市', '都筑区', '浦安市', '川口市', '茨城B', '茨城A', '栃木A', '静岡A'])
  })

  it('西: いちばん近い物件のある県から（大阪府が先）。県の中は近い順', () => {
    const items = [
      p('草津市', '滋賀県', 50),
      p('阿倍野区', '大阪府', 4),
      p('尼崎市', '兵庫県', 12),
      p('城東区', '大阪府', 5),
      p('中央区', '大阪府', 1),
      p('福岡東区', '福岡県', 480),
    ]
    expect(keys(orderPlaces(items, 'osaka'))).toEqual(['中央区', '阿倍野区', '城東区', '尼崎市', '草津市', '福岡東区'])
  })

  it('場所の分からないエリアは県の最後に今の順のまま。県の場所が全部分からなければ最後', () => {
    const items = [
      p('不明1', '23区', null),
      p('練馬区', '23区', 9),
      p('不明2', '23区', null),
      p('千代田区', '23区', 1),
      p('X市', '山形県', null),
      p('Y市', '宮城県', 300),
    ]
    expect(keys(orderPlaces(items, 'tokyo'))).toEqual(['千代田区', '練馬区', '不明1', '不明2', 'Y市', 'X市'])
  })

  it('元の並びを変えない（新しい配列を返す）', () => {
    const items = [p('練馬区', '23区', 9), p('千代田区', '23区', 1)]
    orderPlaces(items, 'tokyo')
    expect(keys(items)).toEqual(['練馬区', '千代田区'])
  })
})

describe('orderPlaces（県の中は役所の一覧の順）', () => {
  it('23区は決まった順（2026-12-21 上田さん「新宿、中野、豊島、練馬では？」）。距離が近くても豊島区は新宿区・中野区のあと', () => {
    const items = [p('練馬区', '23区', 13.5), p('豊島区', '23区', 6.5), p('新宿区', '23区', 6.6), p('中野区', '23区', 10.3), p('千代田区', '23区', 2)]
    expect(keys(orderPlaces(items, 'tokyo'))).toEqual(['千代田区', '新宿区', '中野区', '豊島区', '練馬区'])
  })

  it('市・政令市の区も一覧の順（千葉市の区 → 市川市 → 船橋市、横浜市の区 → 川崎市の区 → 鎌倉市）', () => {
    const items = [
      p('船橋市', '千葉県', 20), p('美浜区', '千葉県', 30), p('市川市', '千葉県', 15), p('稲毛区', '千葉県', 33),
      p('鎌倉市', '神奈川県', 45), p('中原区', '神奈川県', 18), p('青葉区', '神奈川県', 25), p('鶴見区', '神奈川県', 20),
    ]
    expect(keys(orderPlaces(items, 'tokyo'))).toEqual(['鶴見区', '青葉区', '中原区', '鎌倉市', '稲毛区', '美浜区', '市川市', '船橋市'])
  })

  it('一覧に無いエリアは、一覧にあるエリアのあとに距離の順。関東以外の県の中は距離の順', () => {
    const items = [p('X町', '埼玉県', 5), p('川口市', '埼玉県', 13), p('Y村', '埼玉県', 3), p('城東区', '大阪府', 5), p('中央区', '大阪府', 1)]
    expect(keys(orderPlaces(items, 'tokyo'))).toEqual(['川口市', 'Y村', 'X町', '中央区', '城東区'])
  })

  it('23区の一覧は 23 区ぜんぶ、重なりなし', () => {
    expect(AREA_ORDER['23区']).toHaveLength(23)
    for (const list of Object.values(AREA_ORDER)) expect(new Set(list).size).toBe(list.length)
  })
})
