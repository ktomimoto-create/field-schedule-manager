import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError } from '@supabase/supabase-js'
import {
  SESSION_CHECK_EVERY_MS,
  SESSION_CHECK_MIN_GAP_MS,
  classifyGetUserError,
  useSessionWatch,
  type SessionCheckResult,
} from './useSessionWatch'

const T0 = new Date('2026-12-22T09:00:00+09:00').getTime()

// verify の Promise を片付ける
const flush = async () => {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe('classifyGetUserError', () => {
  it('エラーが無ければ ok', () => {
    expect(classifyGetUserError(null)).toBe('ok')
  })
  it('session_not_found（auth-js が AuthSessionMissingError にしたもの）は gone', () => {
    expect(classifyGetUserError(new AuthSessionMissingError())).toBe('gone')
  })
  it('code が session_not_found の API エラーも gone', () => {
    expect(classifyGetUserError(new AuthApiError('Session from session_id claim in JWT does not exist', 403, 'session_not_found'))).toBe('gone')
  })
  it('通信できない・ほかのエラーは unknown（ログアウトさせない）', () => {
    expect(classifyGetUserError(new AuthRetryableFetchError('Failed to fetch', 0))).toBe('unknown')
    expect(classifyGetUserError(new AuthApiError('Internal error', 500, 'unexpected_failure'))).toBe('unknown')
  })
})

describe('useSessionWatch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('開いた時点で確かめ、セッションが無ければ onGone を 1 回呼ぶ', async () => {
    const verify = vi.fn(async (): Promise<SessionCheckResult> => 'gone')
    const onGone = vi.fn()
    renderHook(() => useSessionWatch(true, verify, onGone))
    await flush()
    expect(verify).toHaveBeenCalledTimes(1)
    expect(onGone).toHaveBeenCalledTimes(1)
    // 一度消えたと分かったら、それ以上は確かめない
    act(() => {
      vi.advanceTimersByTime(SESSION_CHECK_EVERY_MS)
    })
    await flush()
    expect(onGone).toHaveBeenCalledTimes(1)
  })

  it('セッションがあれば何もしない・5 分ごとに確かめ直す', async () => {
    const verify = vi.fn(async (): Promise<SessionCheckResult> => 'ok')
    const onGone = vi.fn()
    renderHook(() => useSessionWatch(true, verify, onGone))
    await flush()
    act(() => {
      vi.advanceTimersByTime(SESSION_CHECK_EVERY_MS)
    })
    await flush()
    expect(verify).toHaveBeenCalledTimes(2)
    expect(onGone).not.toHaveBeenCalled()
  })

  it('通信できない（unknown）ときはログイン前に戻さない', async () => {
    const verify = vi.fn(async (): Promise<SessionCheckResult> => 'unknown')
    const onGone = vi.fn()
    renderHook(() => useSessionWatch(true, verify, onGone))
    await flush()
    expect(onGone).not.toHaveBeenCalled()
  })

  it('画面に戻ったとき（focus）にも確かめる。ただし 1 分以内の続けての確認はしない', async () => {
    const verify = vi.fn(async (): Promise<SessionCheckResult> => 'ok')
    renderHook(() => useSessionWatch(true, verify, vi.fn()))
    await flush()
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    await flush()
    expect(verify).toHaveBeenCalledTimes(1)
    act(() => {
      vi.advanceTimersByTime(SESSION_CHECK_MIN_GAP_MS)
      window.dispatchEvent(new Event('focus'))
    })
    await flush()
    expect(verify).toHaveBeenCalledTimes(2)
  })

  it('ログインしていない（デモを含む）ときは確かめない', async () => {
    const verify = vi.fn(async (): Promise<SessionCheckResult> => 'gone')
    const onGone = vi.fn()
    renderHook(() => useSessionWatch(false, verify, onGone))
    await flush()
    expect(verify).not.toHaveBeenCalled()
    expect(onGone).not.toHaveBeenCalled()
  })

  it('確かめている間に画面がログイン前に戻っても（片付いても）、消えていたことは知らせる', async () => {
    let resolve: (r: SessionCheckResult) => void = () => {}
    const verify = vi.fn(() => new Promise<SessionCheckResult>(r => { resolve = r }))
    const onGone = vi.fn()
    const { unmount } = renderHook(() => useSessionWatch(true, verify, onGone))
    unmount()
    await act(async () => {
      resolve('gone')
      await Promise.resolve()
    })
    expect(onGone).toHaveBeenCalledTimes(1)
  })
})
