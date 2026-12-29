import { describe, it, expect } from 'vitest'
import { LOCK_GRACE_MS, staleLockIds, type EditLock } from './editLocks'
import { presenceByEmail } from './presenceState'

const lock = (userEmail: string, seenAt = 0): EditLock => ({ userEmail, userName: '例田 二郎', startedAt: 0, seenAt })
const now = LOCK_GRACE_MS

describe('staleLockIds（いない人の編集中の印）', () => {
  const here = presenceByEmail([{ email: 'a@example.com' }, { email: 'away@example.com', state: 'away' }, { email: 'off@example.com', state: 'offline' }])
  it('在席の一覧にいない人・オフラインの人の印だけを選ぶ', () => {
    expect(staleLockIds({ 1: lock('a@example.com'), 2: lock('gone@example.com'), 3: lock('off@example.com'), 4: lock('away@example.com') }, here, now)).toEqual([2, 3])
  })
  it('メールは大文字・小文字を区別しない', () => {
    expect(staleLockIds({ 1: lock('A@Example.com') }, here, now)).toEqual([])
  })
  it('受け取ってすぐ・在席の一覧が届く前・メールが無いときは残す', () => {
    expect(staleLockIds({ 2: lock('gone@example.com', 1) }, here, now)).toEqual([])
    expect(staleLockIds({ 2: lock('gone@example.com') }, null, now)).toEqual([])
    expect(staleLockIds({ 2: lock('') }, here, now)).toEqual([])
  })
})
