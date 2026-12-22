import { useEffect, useRef } from 'react'

// サーバー側でログインのセッションが消えていないか確かめる（2026-12-22）。
// ほかの端末で signOut()（既定の scope は global）されると、この端末のトークンは期限（約 1 時間）まで手元では有効なまま、
// /auth/v1/user だけが 403 session_not_found を返す。予定表の読み書きは動くのに、LRT・アルコールチェックだけ 401 になる。
// そのため、開いたとき・画面に戻ったとき・5 分ごとに確かめ、消えていたらログイン前の画面に戻す。
export const SESSION_CHECK_EVERY_MS = 5 * 60 * 1000
// 画面に戻ったときに確かめる間隔の下限（focus と visibilitychange が続けて来るため）
export const SESSION_CHECK_MIN_GAP_MS = 60 * 1000

// gone: サーバー側にセッションが無い / ok: ある / unknown: 通信できないなどで分からない（何もしない）
export type SessionCheckResult = 'gone' | 'ok' | 'unknown'

export function useSessionWatch(
  active: boolean,
  verify: () => Promise<SessionCheckResult>,
  onGone: () => void,
) {
  const verifyRef = useRef(verify)
  const onGoneRef = useRef(onGone)
  useEffect(() => {
    verifyRef.current = verify
    onGoneRef.current = onGone
  }, [verify, onGone])

  useEffect(() => {
    if (!active) return
    let stopped = false
    let inFlight = false
    let lastAt = 0
    let gone = false

    const check = async (force = false) => {
      if (stopped || inFlight || gone) return
      const now = Date.now()
      if (!force && now - lastAt < SESSION_CHECK_MIN_GAP_MS) return
      inFlight = true
      lastAt = now
      try {
        const result = await verifyRef.current()
        // verify の中でセッションが消えると、画面はログイン前に戻り、この effect は片付く（stopped）。
        // それでも「消えていた」ことはログイン画面で知らせたいので、onGone は stopped でも呼ぶ
        if (result === 'gone' && !gone) {
          gone = true
          onGoneRef.current()
        }
      } catch {
        /* 確かめられないときは何もしない（通信が戻れば次に確かめる） */
      } finally {
        inFlight = false
      }
    }

    void check(true)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check()
    }
    const onFocus = () => void check()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onFocus)
    const timer = window.setInterval(() => void check(true), SESSION_CHECK_EVERY_MS)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onFocus)
      window.clearInterval(timer)
    }
  }, [active])
}

// supabase.auth.getUser() の結果を読む。session_not_found は auth-js が AuthSessionMissingError にし、
// 手元のセッションも消して SIGNED_OUT を出す（auth-js 2.108.1 の _getUser）
export const classifyGetUserError = (error: unknown): SessionCheckResult => {
  if (!error) return 'ok'
  if (typeof error === 'object' && error !== null) {
    const e = error as { name?: unknown; code?: unknown }
    if (e.name === 'AuthSessionMissingError') return 'gone'
    if (e.code === 'session_not_found') return 'gone'
  }
  return 'unknown'
}
