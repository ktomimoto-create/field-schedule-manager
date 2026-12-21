import { describe, it, expect } from 'vitest'
import { fcPropertyUrl, fcRequestUrl } from './fcLink'

describe('fcRequestUrl', () => {
  it('依頼番号と号機から FC の依頼の画面の URL を作る（号機は 7 桁にゼロ埋め）', () => {
    expect(fcRequestUrl('12612170288', '42106')).toBe('http://fcweb.ftsosa/fc/main/chk_irai.php?refno=12612170288&sflg=1&lcr=0042106')
  })
  it('号機が無い・数字でないときは lcr=0', () => {
    expect(fcRequestUrl(' 12612180120 ', '')).toBe('http://fcweb.ftsosa/fc/main/chk_irai.php?refno=12612180120&sflg=1&lcr=0')
    expect(fcRequestUrl('12612180120', 'FRCL-1')).toBe('http://fcweb.ftsosa/fc/main/chk_irai.php?refno=12612180120&sflg=1&lcr=0')
  })
  it('依頼番号として読めないものは null', () => {
    expect(fcRequestUrl('')).toBeNull()
    expect(fcRequestUrl(null)).toBeNull()
    expect(fcRequestUrl('未定')).toBeNull()
    expect(fcRequestUrl('1234')).toBeNull()
  })
})

describe('fcPropertyUrl', () => {
  it('号機を 8 桁にゼロ埋めして FC の物件情報の URL を作る', () => {
    expect(fcPropertyUrl('70826')).toBe('http://fcweb.ftsosa/fc/main/search_lcr.php?lcrno=00070826')
    expect(fcPropertyUrl(' 751128 ')).toBe('http://fcweb.ftsosa/fc/main/search_lcr.php?lcrno=00751128')
  })
  it('号機が範囲・並びで書かれていたら先頭の号機で開く', () => {
    expect(fcPropertyUrl('751275～751277')).toBe('http://fcweb.ftsosa/fc/main/search_lcr.php?lcrno=00751275')
    expect(fcPropertyUrl('4270・4273')).toBe('http://fcweb.ftsosa/fc/main/search_lcr.php?lcrno=00004270')
  })
  it('号機が無い・数字でない・9 桁以上なら null', () => {
    expect(fcPropertyUrl('')).toBeNull()
    expect(fcPropertyUrl(null)).toBeNull()
    expect(fcPropertyUrl('FRCL-1')).toBeNull()
    expect(fcPropertyUrl('123456789')).toBeNull()
  })
})
