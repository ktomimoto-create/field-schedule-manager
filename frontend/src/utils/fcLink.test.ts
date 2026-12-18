import { describe, it, expect } from 'vitest'
import { fcRequestUrl } from './fcLink'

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
