import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { IDLE_LIMIT_MS, LAST_ACTIVITY_KEY, idleExpired, readLastActivity, resetIdleClock, useIdleLogout } from './useIdleLogout'

const T0 = new Date('2026-12-21T09:00:00+09:00').getTime()

describe('idleExpired', () => {
  it('記録が無いときは出さない', () => {
    expect(idleExpired(null, T0)).toBe(false)
  })
  it('2 時間ちょうどで出す・1 秒前は出さない', () => {
    expect(idleExpired(T0, T0 + IDLE_LIMIT_MS)).toBe(true)
    expect(idleExpired(T0, T0 + IDLE_LIMIT_MS - 1000)).toBe(false)
  })
})

describe('useIdleLogout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    localStorage.clear()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('記録が無ければ今から数え始める', () => {
    const onExpire = vi.fn()
    renderHook(() => useIdleLogout(true, onExpire))
    expect(readLastActivity()).toBe(T0)
    expect(onExpire).not.toHaveBeenCalled()
  })

  it('開いた時点で前回の操作から 2 時間以上たっていれば、すぐ出す（スマホで翌日開いたとき）', () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(T0 - IDLE_LIMIT_MS - 1))
    const onExpire = vi.fn()
    renderHook(() => useIdleLogout(true, onExpire))
    expect(onExpire).toHaveBeenCalledTimes(1)
  })

  it('操作が無いまま 2 時間たつと 1 回だけ出す', () => {
    const onExpire = vi.fn()
    renderHook(() => useIdleLogout(true, onExpire))
    vi.advanceTimersByTime(IDLE_LIMIT_MS - 60 * 1000)
    expect(onExpire).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2 * 60 * 1000)
    expect(onExpire).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(10 * 60 * 1000)
    expect(onExpire).toHaveBeenCalledTimes(1)
  })

  it('途中で操作すれば、そこから数え直す', () => {
    const onExpire = vi.fn()
    renderHook(() => useIdleLogout(true, onExpire))
    vi.advanceTimersByTime(90 * 60 * 1000)
    window.dispatchEvent(new Event('pointerdown'))
    expect(readLastActivity()).toBe(T0 + 90 * 60 * 1000)
    vi.advanceTimersByTime(90 * 60 * 1000)
    expect(onExpire).not.toHaveBeenCalled()
    vi.advanceTimersByTime(31 * 60 * 1000)
    expect(onExpire).toHaveBeenCalledTimes(1)
  })

  it('ほかのタブの操作（localStorage の時刻）も数える', () => {
    const onExpire = vi.fn()
    renderHook(() => useIdleLogout(true, onExpire))
    vi.advanceTimersByTime(110 * 60 * 1000)
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()))
    vi.advanceTimersByTime(30 * 60 * 1000)
    expect(onExpire).not.toHaveBeenCalled()
  })

  it('ログインし直したら時計を戻す（古い時刻のまま出されない）', () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(T0 - 5 * IDLE_LIMIT_MS))
    resetIdleClock()
    const onExpire = vi.fn()
    renderHook(() => useIdleLogout(true, onExpire))
    expect(onExpire).not.toHaveBeenCalled()
  })

  it('ログインしていない間は何もしない', () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(T0 - 5 * IDLE_LIMIT_MS))
    const onExpire = vi.fn()
    renderHook(() => useIdleLogout(false, onExpire))
    vi.advanceTimersByTime(IDLE_LIMIT_MS)
    expect(onExpire).not.toHaveBeenCalled()
  })
})
