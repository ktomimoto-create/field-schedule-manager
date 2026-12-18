import { describe, expect, it } from 'vitest'
import { matchesPerson, searchTokens } from './dmSearch'

const v = (property_name: string, unit_number: string | null = null, request_number: string | null = null, area: string | null = null, prefecture: string | null = null) => ({ property_name, unit_number, request_number, area, prefecture })

describe('matchesPerson', () => {
  const visits = [v('ルクレ住吉', '7160', 'R-12345', '江東区', '東京都'), v('ヴェッセル木場南Aブロック')]
  it('空の検索は全員', () => {
    expect(matchesPerson('平本 篤', visits, searchTokens('  '))).toBe(true)
  })
  it('氏名・物件名・号機・依頼番号・エリアで探せる', () => {
    expect(matchesPerson('平本 篤', visits, searchTokens('平本'))).toBe(true)
    expect(matchesPerson('平本 篤', visits, searchTokens('木場'))).toBe(true)
    expect(matchesPerson('平本 篤', visits, searchTokens('7160'))).toBe(true)
    expect(matchesPerson('平本 篤', visits, searchTokens('r-12345'))).toBe(true)
    expect(matchesPerson('平本 篤', visits, searchTokens('江東'))).toBe(true)
    expect(matchesPerson('平本 篤', visits, searchTokens('大阪'))).toBe(false)
  })
  it('全角の数字・空白入りの氏名でも当たる', () => {
    expect(matchesPerson('平本 篤', visits, searchTokens('７１６０'))).toBe(true)
    expect(matchesPerson('平本 篤', visits, searchTokens('平本篤'))).toBe(true)
  })
  it('空白で区切った語は全部が当たる人だけ', () => {
    expect(matchesPerson('平本 篤', visits, searchTokens('平本 住吉'))).toBe(true)
    expect(matchesPerson('平本 篤', visits, searchTokens('平本 大阪'))).toBe(false)
  })
})
