import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { CHECK_EVERY_MS, QUIET_MS, SNOOZE_MS, useNewVersion } from './useNewVersion'

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('useNewVersion', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-29T09:00:00+09:00'))
  })
  afterEach(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    vi.useRealTimers()
  })

  it('5 分ごとに見て、新しい版が出たら知らせる。見つけたあとは見に行かない', async () => {
    const check = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    const { result } = renderHook(() => useNewVersion(true, check))
    await wait(CHECK_EVERY_MS)
    expect(result.current.show).toBe(false)
    await wait(CHECK_EVERY_MS)
    await wait(QUIET_MS)
    expect(result.current.show).toBe(true)
    await wait(CHECK_EVERY_MS * 3)
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('「あとで」を押すと消えて、1 時間たつとまた出る', async () => {
    const check = vi.fn().mockResolvedValue(true)
    const { result } = renderHook(() => useNewVersion(true, check))
    await wait(CHECK_EVERY_MS)
    await wait(QUIET_MS)
    act(() => result.current.later())
    expect(result.current.show).toBe(false)
    await wait(SNOOZE_MS - 1000)
    expect(result.current.show).toBe(false)
    await wait(1000)
    await wait(QUIET_MS)
    expect(result.current.show).toBe(true)
  })

  it('見えていない間は見に行かず、戻ったら見に行く（続けて戻っても 1 分に 1 回まで）', async () => {
    const check = vi.fn().mockResolvedValue(false)
    renderHook(() => useNewVersion(true, check))
    act(() => setHidden(true))
    await wait(CHECK_EVERY_MS * 2)
    expect(check).not.toHaveBeenCalled()
    act(() => setHidden(false))
    await wait(0)
    act(() => setHidden(true))
    act(() => setHidden(false))
    await wait(0)
    expect(check).toHaveBeenCalledTimes(1)
  })

  it('読めなくても止まらず、次の回で見る。ログイン前は見ない', async () => {
    const check = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(true)
    const { result, rerender } = renderHook(({ on }) => useNewVersion(on, check), { initialProps: { on: false } })
    await wait(CHECK_EVERY_MS)
    expect(check).not.toHaveBeenCalled()
    rerender({ on: true })
    await wait(CHECK_EVERY_MS)
    expect(result.current.show).toBe(false)
    await wait(CHECK_EVERY_MS)
    await wait(QUIET_MS)
    expect(result.current.show).toBe(true)
  })

  it('入力している間は出さず、手が止まって 10 秒たってから出す。出したあとは入力しても消えない', async () => {
    const { result } = renderHook(() => useNewVersion(true, vi.fn().mockResolvedValue(true)))
    await wait(CHECK_EVERY_MS)
    for (let i = 0; i < 6; i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
      await wait(5000)
      expect(result.current.show).toBe(false)
    }
    await wait(QUIET_MS)
    expect(result.current.show).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    await wait(1000)
    expect(result.current.show).toBe(true)
  })
})
