import { describe, expect, it } from 'vitest'
import { navUrl } from './navUrl'

describe('navUrl', () => {
  it('住所を宛先にした車の道案内の URL', () => {
    expect(navUrl('東京都江東区住吉1-2-3')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=%E6%9D%B1%E4%BA%AC%E9%83%BD%E6%B1%9F%E6%9D%B1%E5%8C%BA%E4%BD%8F%E5%90%891-2-3&travelmode=driving'
    )
  })
  it('前後の空白は外す', () => {
    expect(navUrl('  大阪市北区 ')).toContain('destination=%E5%A4%A7%E9%98%AA%E5%B8%82%E5%8C%97%E5%8C%BA&')
  })
  it('住所が無ければ null', () => {
    expect(navUrl(null)).toBeNull()
    expect(navUrl('   ')).toBeNull()
  })
})
