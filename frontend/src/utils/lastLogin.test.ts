import { describe, it, expect } from 'vitest'
import { formatLastLogin, isOnlineNow, lastLoginMap, onlineEmailSet } from './lastLogin'

// 基準: 2026-12-18 16:20 JST
const NOW = new Date('2026-12-18T07:20:00Z')

describe('formatLastLogin（マスタ管理の最終ログインの出し方）', () => {
  it('今日は「今日 HH:MM」（日本時間）', () => {
    expect(formatLastLogin('2026-12-18T07:05:00Z', NOW)).toBe('今日 16:05')
  })
  it('日本時間で今日になる朝 0 時台も今日', () => {
    expect(formatLastLogin('2026-12-17T15:10:00Z', NOW)).toBe('今日 00:10')
  })
  it('昨日は「昨日 HH:MM」', () => {
    expect(formatLastLogin('2026-12-17T00:30:00Z', NOW)).toBe('昨日 09:30')
  })
  it('今年のそれより前は「M/D HH:MM」', () => {
    expect(formatLastLogin('2026-12-03T23:45:00Z', NOW)).toBe('12/4 08:45')
  })
  it('去年以前は「YYYY/M/D」', () => {
    expect(formatLastLogin('2025-11-30T01:00:00Z', NOW)).toBe('2025/11/30')
  })
  it('記録が無い・読めないときは null', () => {
    expect(formatLastLogin(null, NOW)).toBeNull()
    expect(formatLastLogin('not-a-date', NOW)).toBeNull()
  })
})

describe('lastLoginMap', () => {
  it('メールを小文字・前後の空白なしでそろえて引けるようにする', () => {
    const m = lastLoginMap([{ email: ' K_Ueda@fts.co.jp ', last_sign_in_at: '2026-12-18T07:05:00Z' }, { email: null, last_sign_in_at: null }])
    expect(m.get('k_ueda@fts.co.jp')).toBe('2026-12-18T07:05:00Z')
    expect(m.size).toBe(1)
  })

  it('最後に開いていた時刻があればそちらを使う（サインインが 12/18 でも今日開いていれば今日）', () => {
    const m = lastLoginMap([
      { email: 't_nouyama@fts.co.jp', last_sign_in_at: '2026-12-18T01:29:00Z', last_seen_at: '2026-12-22T01:40:00Z' },
      { email: 'never@fts.co.jp', last_sign_in_at: null, last_seen_at: null },
    ])
    expect(m.get('t_nouyama@fts.co.jp')).toBe('2026-12-22T01:40:00Z')
    expect(m.get('never@fts.co.jp')).toBeNull()
  })
})

describe('onlineEmailSet / isOnlineNow', () => {
  it('いま開いている人をメールで引ける（同じ人の複数のタブは 1 つ）', () => {
    const s = onlineEmailSet([{ email: 'T_Nouyama@fts.co.jp ' }, { email: 't_nouyama@fts.co.jp' }, { email: null }])
    expect(s.size).toBe(1)
    expect(isOnlineNow(s, 't_nouyama@fts.co.jp')).toBe(true)
    expect(isOnlineNow(s, 'k_ueda@fts.co.jp')).toBe(false)
    expect(isOnlineNow(undefined, 't_nouyama@fts.co.jp')).toBe(false)
  })
})
