import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { usePresenceState } from './usePresenceState'
import { LAST_ACTIVITY_KEY } from './useIdleLogout'

const T0 = new Date('2026-12-23T09:00:00+09:00').getTime()
const MIN = 60 * 1000
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

describe('usePresenceState', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    localStorage.clear()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('操作が無ければ 15 分で退席中、30 分でオフラインになり、最後の操作の時刻を持つ', () => {
    const { result } = renderHook(() => usePresenceState(true))
    expect(result.current.state).toBe('online')
    wait(15 * MIN)
    expect(result.current).toEqual({ state: 'away', activeAt: T0 })
    wait(15 * MIN)
    expect(result.current).toEqual({ state: 'offline', activeAt: T0 })
  })

  it('操作したらすぐオンラインに戻る', () => {
    const { result } = renderHook(() => usePresenceState(true))
    wait(20 * MIN)
    expect(result.current.state).toBe('away')
    act(() => { window.dispatchEvent(new Event('pointerdown')) })
    expect(result.current).toEqual({ state: 'online', activeAt: T0 + 20 * MIN })
  })

  it('同じブラウザのほかのタブで操作していればオンラインのまま', () => {
    const { result } = renderHook(() => usePresenceState(true))
    wait(14 * MIN)
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()))
    wait(5 * MIN)
    expect(result.current.state).toBe('online')
  })
})
