import { describe, it, expect } from 'vitest'
import { isAlsokName, tidyConsignName, usedConsignNames } from './consignNames'

describe('tidyConsignName（委託先の名前の書き方）', () => {
  it('ALSOK のいろいろな書き方を「ALSOK＋地域名」にそろえる', () => {
    for (const n of ['ALSOK大阪', 'ALSOk大阪', 'SOK大阪', 'sok大阪', 'AALSOK大阪', 'alsok 大阪', 'ＡＬＳＯＫ　大阪', 'ｓｏｋ大阪', ' SOK大阪 ']) {
      expect(tidyConsignName(n)).toBe('ALSOK大阪')
    }
  })
  it('ほかの名前は変えない', () => {
    for (const n of ['トーヨー', '株式会社アンドアンビエンス', 'FTE', 'Sokolov', '佐藤 正治', '大阪SOK', '']) {
      expect(tidyConsignName(n)).toBe(n)
      expect(isAlsokName(n)).toBe(false)
    }
    expect(tidyConsignName(null)).toBe('')
  })
})

describe('usedConsignNames（使った委託先の候補）', () => {
  const s = (staff_name: string, over = {}) => ({ staff_id: null, staff_name, division: '委託', date: '2026-12-29', ...over })
  it('書き方の違う同じ名前は 1 つにまとめ、よく使う順に出す', () => {
    expect(usedConsignNames([
      s('トーヨー'), s('ALSOK大阪'), s('sok大阪'), s('ALSOk大阪'), s('SOK福岡'), s('ALSOK福岡'), s('fte'), s('FTE'), s('FTE'), s('FTE'), s('FTE'),
    ])).toEqual(['FTE', 'ALSOK大阪', 'ALSOK福岡', 'トーヨー'])
  })
  it('名簿の人・委託でない予定・事由・空は出さない', () => {
    expect(usedConsignNames([
      s('武田', { staff_id: 5 }), s('ソシオ', { division: 'FTS' }), s('12/25へ'), s('延期'), s(''),
    ])).toEqual([])
  })
})
