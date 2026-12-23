import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { LAST_SEEN_INTERVAL_MS, useLastSeenHeartbeat } from './useLastSeenHeartbeat'
import { LAST_ACTIVITY_KEY } from './useIdleLogout'

vi.mock('../supabaseClient', () => ({ supabase: { rpc: vi.fn() } }))

// ずっと操作している人（最後の操作が常に今）
const keepActive = () => vi.spyOn(Storage.prototype, 'getItem').mockImplementation(k => (k === LAST_ACTIVITY_KEY ? String(Date.now()) : null))

describe('useLastSeenHeartbeat', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    keepActive()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('開いたまま操作していない時間は記録しない', () => {
    vi.restoreAllMocks()
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()))
    const touch = vi.fn().mockResolvedValue(true)
    renderHook(() => useLastSeenHeartbeat(true, touch))
    vi.advanceTimersByTime(LAST_SEEN_INTERVAL_MS) // 開いた直後の操作の分
    expect(touch).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(LAST_SEEN_INTERVAL_MS * 5)
    expect(touch).toHaveBeenCalledTimes(2)
  })

  it('開いたときと 5 分おきに記録する', () => {
    const touch = vi.fn().mockResolvedValue(true)
    renderHook(() => useLastSeenHeartbeat(true, touch))
    expect(touch).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(LAST_SEEN_INTERVAL_MS - 1)
    expect(touch).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(touch).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(LAST_SEEN_INTERVAL_MS)
    expect(touch).toHaveBeenCalledTimes(3)
  })

  it('ログインしていない（enabled が false）ときは記録しない', () => {
    const touch = vi.fn().mockResolvedValue(true)
    renderHook(() => useLastSeenHeartbeat(false, touch))
    vi.advanceTimersByTime(LAST_SEEN_INTERVAL_MS * 3)
    expect(touch).not.toHaveBeenCalled()
  })

  it('タブに戻ってきたときにも記録する', () => {
    const touch = vi.fn().mockResolvedValue(true)
    renderHook(() => useLastSeenHeartbeat(true, touch))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(touch).toHaveBeenCalledTimes(2)
  })

  it('ログアウトしたら止める', () => {
    const touch = vi.fn().mockResolvedValue(true)
    const { rerender } = renderHook(({ on }) => useLastSeenHeartbeat(on, touch), { initialProps: { on: true } })
    rerender({ on: false })
    vi.advanceTimersByTime(LAST_SEEN_INTERVAL_MS * 3)
    expect(touch).toHaveBeenCalledTimes(1)
  })

  it('記録できなくても投げない（関数がまだ無いとき）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const touch = vi.fn().mockResolvedValue(false)
    renderHook(() => useLastSeenHeartbeat(true, touch))
    await vi.advanceTimersByTimeAsync(LAST_SEEN_INTERVAL_MS)
    expect(touch).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
