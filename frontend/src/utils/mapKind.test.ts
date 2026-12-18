import { describe, expect, it } from 'vitest'
import { MAP_KINDS, mapKindLabel } from './mapKind'

describe('mapKindLabel', () => {
  it('Google のときは 地図・地形・航空写真', () => {
    expect(MAP_KINDS.map(k => mapKindLabel(k, true))).toEqual(['地図', '地形', '航空写真'])
  })
  it('地理院地図のときは 淡色・標準・写真', () => {
    expect(MAP_KINDS.map(k => mapKindLabel(k, false))).toEqual(['淡色', '標準', '写真'])
  })
})
