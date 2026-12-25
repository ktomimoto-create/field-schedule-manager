import { describe, expect, it } from 'vitest'
import { overzoomTile } from './overzoom'

describe('overzoomTile', () => {
  it('タイルがある細かさまではそのまま', () => {
    expect(overzoomTile(900, 400, 10, 10, 9)).toEqual({ z: 10, x: 900, y: 400, scale: 1, left: -0, top: -0 })
  })
  it('1 段拡大すると、親のタイルを 2 倍にして 4 分の 1 を切り出す', () => {
    expect(overzoomTile(1801, 800, 11, 10, 9)).toEqual({ z: 10, x: 900, y: 400, scale: 2, left: -256, top: -0 })
  })
  it('3 段拡大すると 8 倍', () => {
    const t = overzoomTile(7205, 3203, 13, 10, 9)!
    expect([t.z, t.x, t.y, t.scale, t.left, t.top]).toEqual([10, 900, 400, 8, -5 * 256, -3 * 256])
  })
  it('上限より拡大したら出さない・範囲の外も出さない', () => {
    expect(overzoomTile(0, 0, 20, 10, 9)).toBeNull()
    expect(overzoomTile(0, -1, 10, 10, 9)).toBeNull()
  })
  it('偶数の拡大にしかタイルが無いとき、奇数の拡大では 1 段粗いタイルを 2 倍にする', () => {
    expect(overzoomTile(455, 201, 9, 10, 9, 2)).toEqual({ z: 8, x: 227, y: 100, scale: 2, left: -256, top: -256 })
    expect(overzoomTile(227, 100, 8, 10, 9, 2)).toEqual({ z: 8, x: 227, y: 100, scale: 1, left: -0, top: -0 })
    // 拡大 11 からは、これまでどおり 10 のタイルから
    expect(overzoomTile(1801, 800, 11, 10, 9, 2)).toMatchObject({ z: 10, scale: 2 })
  })
  it('経度方向ははみ出しても折り返す', () => {
    expect(overzoomTile(-1, 0, 1, 10, 9)!.x).toBe(1)
  })
})
