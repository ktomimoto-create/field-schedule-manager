import { useCallback, useEffect, useReducer, useState } from 'react'
import { fetchPushKey, pushState, refreshPush, startPush, stopPush, type PushState } from '../utils/push'

const LATER_KEY = 'fsm_push_later'

const readLater = (): boolean => {
  try {
    return localStorage.getItem(LATER_KEY) === '1'
  } catch {
    return false
  }
}

export interface PushControl {
  state: PushState
  /** 中継の準備ができていて、この端末で受け取れる（または、ホーム画面に置けば受け取れる） */
  available: boolean
  busy: boolean
  /** 案内のカードを × で閉じた（メニューからはいつでも入れられる） */
  later: boolean
  closeCard: () => void
  /** 失敗したら理由を投げる */
  start: () => Promise<PushState>
  stop: () => Promise<void>
}

/** 差し戻しのスマホの通知の状態。email が空（ログイン前・デモ・お試しモード・PC）の間は何もしない */
export function usePush(email: string): PushControl {
  // 許可の状態はブラウザが持っているので、毎回そのまま読む。変わったはずのときに reread で描き直す
  const [, reread] = useReducer((n: number) => n + 1, 0)
  const state: PushState = email ? pushState(email) : 'unsupported'
  const [publicKey, setPublicKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [later, setLater] = useState(readLater)

  useEffect(() => {
    const now = email ? pushState(email) : 'unsupported'
    if (now === 'unsupported') return
    let alive = true
    if (now === 'on') void refreshPush(email).catch(() => undefined)
    void fetchPushKey().then(key => { if (alive) setPublicKey(key) })
    // スマホの設定で通知を変えて戻ってきたとき
    const onVisible = () => { if (document.visibilityState === 'visible') reread() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [email])

  const start = useCallback(async () => {
    if (!publicKey) return pushState(email)
    setBusy(true)
    try {
      return await startPush(publicKey, email)
    } finally {
      setBusy(false)
    }
  }, [publicKey, email])

  const stop = useCallback(async () => {
    setBusy(true)
    try {
      await stopPush()
    } finally {
      setBusy(false)
    }
  }, [])

  const closeCard = useCallback(() => {
    setLater(true)
    try {
      localStorage.setItem(LATER_KEY, '1')
    } catch {
      // 保存できなくても、開いている間は閉じておく
    }
  }, [])

  return { state, available: !!email && !!publicKey && state !== 'unsupported', busy, later, closeCard, start, stop }
}
