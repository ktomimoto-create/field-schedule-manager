import { useEffect, useState } from 'react'
import { KEY_PREFIX } from './client'
import { expireReason, fetchSessionPlace, IDLE_LIMIT_MS } from './sessionPlace'

// 社外で使っているときのログインの見張り（2026-12-28 決定）。
//   - 社外: 操作が無いまま 2 時間でログアウト（PC・スマホとも）
//   - 社内でログインした端末を社外で使った: すぐに入り直し
//   - 社外でログインした: 認証アプリの6桁コードを通すまで中に入れない（社員の Microsoft ログインも）
//   - 社内の 2 時間は、今までどおり hooks/useIdleLogout.ts が見る（ここでは時計を戻さない）
// 最後に操作した時刻は localStorage に置く。同じブラウザのほかのタブでの操作も数える。
// 原本: app-template src/hooks/useSessionGuard.ts。操作の数え方の原本: field-schedule-manager frontend/src/hooks/useIdleLogout.ts

const LAST_ACTIVITY_KEY = `${KEY_PREFIX}_last_activity_at`
/** ログアウトした理由を、ログイン画面で伝えるための印（sessionStorage） */
export const SESSION_EXPIRED_FLAG = `${KEY_PREFIX}_session_expired`
const WRITE_EVERY_MS = 15_000
const TICK_MS = 60_000
/** 社内か社外かを見直す間隔。画面に戻ったときと、2 時間たっていそうなときは、これを待たずに見る */
const PLACE_EVERY_MS = 5 * 60_000
const PLACE_MIN_GAP_MS = 30_000
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const

function readLastActivity(): number | null {
  try {
    const v = Number(localStorage.getItem(LAST_ACTIVITY_KEY))
    return Number.isFinite(v) && v > 0 ? v : null
  } catch {
    return null
  }
}

function writeLastActivity(at: number): void {
  try {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(at))
  } catch {
    /* 保存できない環境では見張れない */
  }
}

/** ログアウトしたら時計を捨てる（残すと、次にログインした直後にまた切れる） */
export function clearActivityClock(): void {
  try {
    localStorage.removeItem(LAST_ACTIVITY_KEY)
  } catch {
    /* 何もしない */
  }
}

const idleMs = () => Date.now() - (readLastActivity() ?? Date.now())

/** active（ログイン中）の間だけ見張る。true を返している間は、確かめ終わるまで中身を出さない
 *  （6桁コードがまだの人と、2 時間以上放置した画面を開き直したとき）。
 *  passed は、6桁コードを通したログインか。onNeedCode は社外なのに通していないとき、onExpire はログアウトさせるときに呼ぶ */
export function useSessionGuard(active: boolean, passed: boolean, onNeedCode: () => void, onExpire: () => void): boolean {
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    if (!active) return
    let stopped = false
    let running = false
    let lastPlaceAt = 0
    let lastWrite = 0
    let placeKnown = true
    if (readLastActivity() == null) writeLastActivity(Date.now())

    const check = async (minGap: number) => {
      if (stopped || running || Date.now() - lastPlaceAt < minGap) return
      running = true
      lastPlaceAt = Date.now()
      const place = await fetchSessionPlace()
      running = false
      if (stopped) return
      placeKnown = place != null
      const reason = expireReason(place, idleMs())
      if (reason) {
        stopped = true
        try {
          window.sessionStorage.setItem(SESSION_EXPIRED_FLAG, reason)
        } catch {
          /* 理由を出せないだけで、ログアウトはする */
        }
        onExpire()
        return
      }
      if (place === 'outside' && !passed) {
        stopped = true
        onNeedCode()
        return
      }
      setChecked(true)
    }

    const gap = () => (idleMs() >= IDLE_LIMIT_MS || !placeKnown ? PLACE_MIN_GAP_MS : PLACE_EVERY_MS)
    const tick = () => void check(gap())
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check(PLACE_MIN_GAP_MS)
    }
    const onActivity = () => {
      // 放置していた時間を、戻ってきた最初の操作で消さない。先に確かめる
      if (idleMs() >= IDLE_LIMIT_MS) {
        void check(PLACE_MIN_GAP_MS)
        return
      }
      const now = Date.now()
      if (now - lastWrite < WRITE_EVERY_MS) return
      lastWrite = now
      writeLastActivity(now)
    }

    void check(0)
    const timer = window.setInterval(tick, TICK_MS)
    for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, onActivity, { passive: true, capture: true })
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      stopped = true
      setChecked(false)
      window.clearInterval(timer)
      for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, onActivity, { capture: true })
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [active, passed, onNeedCode, onExpire])

  return active && !checked && (!passed || idleMs() >= IDLE_LIMIT_MS)
}
