import { describe, expect, it } from 'vitest'
import { orderPlaces } from './areaOrder'

const p = (key: string, prefLabel: string, distKm: number | null) => ({ key, prefLabel, dist: distKm === null ? null : distKm * 1000 })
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
