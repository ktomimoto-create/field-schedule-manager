import { useEffect, useRef } from 'react'

// 操作が無いまま 2 時間たったらログアウトする（PC・スマホとも。2026-12-21 上田さん）。
// 最後に操作した時刻は localStorage に置く。同じブラウザのほかのタブで操作していれば、その操作も数える。
// スマホは画面を消すとタイマーが止まるので、画面に戻ったとき（visibilitychange・focus）にも確かめる。
export const IDLE_LIMIT_MS = 2 * 60 * 60 * 1000
export const LAST_ACTIVITY_KEY = 'fsm_last_activity_at'

// 操作の時刻を書く間隔（動かすたびに書かない）
const WRITE_EVERY_MS = 15 * 1000
// 確かめる間隔
const CHECK_EVERY_MS = 60 * 1000

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const

export const readLastActivity = (): number | null => {
  try {
    const v = Number(localStorage.getItem(LAST_ACTIVITY_KEY))
    return Number.isFinite(v) && v > 0 ? v : null
  } catch {
    return null
  }
}

const writeLastActivity = (at: number) => {
  try {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(at))
  } catch {
    /* 保存できない環境では、このタブの中だけで数える */
  }
}

// ログインし直したとき・ログアウトしたときに時計を戻す（古い時刻のままだと、ログインした直後にまた出されるため）
export const resetIdleClock = (now = Date.now()) => writeLastActivity(now)

// 最後の操作から limit 以上たっているか。記録が無いときは「たっていない」
export const idleExpired = (lastAt: number | null, now: number, limit = IDLE_LIMIT_MS): boolean =>
  lastAt != null && now - lastAt >= limit

// active の間、操作を記録し、2 時間操作が無ければ onExpire を 1 回呼ぶ
export function useIdleLogout(active: boolean, onExpire: () => void, limit = IDLE_LIMIT_MS) {
  const onExpireRef = useRef(onExpire)
  useEffect(() => {
    onExpireRef.current = onExpire
  }, [onExpire])

  useEffect(() => {
    if (!active) return
    let fired = false
    let lastWrite = 0
    const check = () => {
      if (fired) return
      if (idleExpired(readLastActivity(), Date.now(), limit)) {
        fired = true
        onExpireRef.current()
      }
    }
    // 開いた時点で（前回のまま 2 時間以上たっていれば）すぐ出す。記録が無ければ今から数える
    if (readLastActivity() == null) writeLastActivity(Date.now())
    check()
    if (fired) return

    const onActivity = () => {
      const now = Date.now()
      if (now - lastWrite < WRITE_EVERY_MS) return
      // 画面に戻った最初の操作より先に、放置していた時間で確かめる
      check()
      if (fired) return
      lastWrite = now
      writeLastActivity(now)
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, onActivity, { passive: true, capture: true })
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', check)
    const timer = window.setInterval(check, CHECK_EVERY_MS)
    return () => {
      for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, onActivity, { capture: true })
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', check)
      window.clearInterval(timer)
    }
  }, [active, limit])
}
