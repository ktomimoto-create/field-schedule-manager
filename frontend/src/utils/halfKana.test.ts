import { describe, expect, it } from 'vitest'
import { companyLabel, textEm, toHalfKana } from './halfKana'

describe('toHalfKana', () => {
  it('会社名のカタカナだけを半角にし、人の名字の漢字は残す', () => {
    expect(toHalfKana('アンドアンビエンス堀江')).toBe('ｱﾝﾄﾞｱﾝﾋﾞｴﾝｽ堀江')
    expect(toHalfKana('サンライフ小林')).toBe('ｻﾝﾗｲﾌ小林')
    expect(toHalfKana('トーヨー')).toBe('ﾄｰﾖｰ')
  })
  it('濁点・半濁点・小さい字・ヴも半角にする', () => {
    expect(toHalfKana('ジェットパワーヴァッョ')).toBe('ｼﾞｪｯﾄﾊﾟﾜｰｳﾞｧｯｮ')
  })
  it('半角に無い字・漢字・ひらがな・英数字は変えない', () => {
    expect(toHalfKana('ALSOK大阪 ヵヶ さくら １')).toBe('ALSOK大阪 ヵヶ さくら １')
    expect(toHalfKana('')).toBe('')
  })
  it('companyLabel は 6 文字以上の名前だけ半角にする', () => {
    expect(companyLabel('アンドアンビエンス堀江')).toBe('ｱﾝﾄﾞｱﾝﾋﾞｴﾝｽ堀江')
    expect(companyLabel('サンライフ小林')).toBe('ｻﾝﾗｲﾌ小林')
    expect(companyLabel('トーヨー')).toBe('トーヨー')
    expect(companyLabel('ALSOK北九州')).toBe('ALSOK北九州')
  })
  it('textEm は半角カナを半分の幅に数える', () => {
    expect(textEm('アンドアンビエンス堀江')).toBe(11)
    expect(textEm('ｱﾝﾄﾞｱﾝﾋﾞｴﾝｽ堀江')).toBe(7.5)
  })
})
