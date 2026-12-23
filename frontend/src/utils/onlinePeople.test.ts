import { describe, it, expect } from 'vitest'
import { groupOnline } from './onlinePeople'
import type { Staff } from '../types'

const st = (o: Partial<Staff>) => ({ id: 1, name: '', email: '', is_active: 1, role: 'staff', ...o }) as Staff

describe('groupOnline（オンラインの人を東西に分ける）', () => {
  const staff = [
    st({ id: 1, name: '上田 晃平', email: 'k_ueda@example.com', branch: 'tokyo' }),
    st({ id: 2, name: '黒川 太郎', email: 'kurokawa@example.com', branch: 'osaka' }),
  ]

  it('名簿の拠点で東西に分け、同じ人の複数のタブは 1 人にする', () => {
    const g = groupOnline([
      { email: 'K_Ueda@example.com', name: '上田' },
      { email: 'k_ueda@example.com', name: '上田' },
      { email: 'kurokawa@example.com', name: '黒川' },
    ], staff, 'k_ueda@example.com')
    expect(g.east.map(p => [p.shortName, p.isMe, p.member?.id])).toEqual([['上田', true, 1]])
    expect(g.west.map(p => [p.shortName, p.isMe, p.member?.id])).toEqual([['黒川', false, 2]])
  })

  it('名簿にいない人は送られてきた名前で東に出し、メールも名前も無い presence は飛ばす', () => {
    const g = groupOnline([{ email: 'guest@example.com', name: 'ゲスト' }, { email: '', name: '' }], staff)
    expect(g.east.map(p => p.name)).toEqual(['ゲスト'])
    expect(g.west).toEqual([])
  })

  it('退席中の人は残し、オフライン（長く操作なし）の人は出さない。別の端末で動いていればオンライン', () => {
    const g = groupOnline([
      { email: 'k_ueda@example.com', state: 'offline', activeAt: 1 },
      { email: 'kurokawa@example.com', state: 'offline', activeAt: 1 },
      { email: 'kurokawa@example.com', state: 'away', activeAt: 5 },
      { email: 'guest@example.com', name: 'ゲスト', state: 'away', activeAt: 5 },
      { email: 'guest@example.com', name: 'ゲスト', state: 'online', activeAt: 9 },
    ], staff)
    expect(g.east.map(p => [p.name, p.state])).toEqual([['ゲスト', 'online']])
    expect(g.west.map(p => [p.shortName, p.state, p.activeAt])).toEqual([['黒川', 'away', 5]])
  })
})
