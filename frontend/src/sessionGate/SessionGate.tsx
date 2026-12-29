import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { onSession, signOutHere } from './client'
import { sessionPassesMfa, tokenIsAal2 } from './mfa'
import { clearActivityClock, SESSION_EXPIRED_FLAG, useSessionGuard } from './useSessionGuard'
import MfaScreen from './MfaScreen'
import './sessionGate.css'

// アプリ全体の門番（2026-12-28 決定）。中に入れてよいと決まるまで、App を出さない＝データも読まない。
// どのアプリにも同じものを入れる。アプリごとに違うのは client だけ。原本: construction-chart src/components/SessionGate.tsx
//   - 社外（会社の回線以外）と、協力会社のメールリンク: 認証アプリの6桁コードを求める
//   - 社外で2時間操作が無い・社内でログインした端末を社外で使った: ログアウト
// ログインしていないときは App をそのまま出す（App がログイン画面を出す）。

const NOTICE: Record<string, string> = {
  idle: '社外で2時間操作が無かったため、ログアウトしました。もう一度ログインしてください。',
  moved: '社外での利用に切り替わったため、もう一度ログインしてください。',
}

/** 自動でログアウトした理由を 1 回だけ取り出す */
function takeNotice(): string | null {
  try {
    const reason = window.sessionStorage.getItem(SESSION_EXPIRED_FLAG)
    window.sessionStorage.removeItem(SESSION_EXPIRED_FLAG)
    return NOTICE[reason ?? ''] ?? null
  } catch {
    return null
  }
}

type Phase = 'loading' | 'signedOut' | 'mfa' | 'in'
/** ログイン状態の知らせが来ないときに、読み込み中のまま止まらないための上限 */
const AUTH_WAIT_MS = 5_000

export default function SessionGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('loading')
  const [passed, setPassed] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  // 社外と分かったら立てる。token の更新などでセッションの知らせが届き直しても、コードを通すまで中に戻さない
  const codeRequired = useRef(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setPhase(p => (p === 'loading' ? 'signedOut' : p)), AUTH_WAIT_MS)
    const unsubscribe = onSession(session => {
      window.clearTimeout(timer)
      if (!session) {
        clearActivityClock()
        codeRequired.current = false
        setPassed(false)
        const text = takeNotice()
        if (text) setNotice(text)
        setPhase('signedOut')
        return
      }
      setNotice(null)
      const aal2 = tokenIsAal2(session.access_token)
      setPassed(aal2)
      setPhase(!sessionPassesMfa(session) || (codeRequired.current && !aal2) ? 'mfa' : 'in')
    })
    return () => {
      window.clearTimeout(timer)
      unsubscribe()
    }
  }, [])

  const needCode = useCallback(() => {
    codeRequired.current = true
    setPhase('mfa')
  }, [])
  const expire = useCallback(() => {
    clearActivityClock()
    void signOutHere().catch(() => {})
  }, [])
  const checking = useSessionGuard(phase === 'in', passed, needCode, expire)

  if (phase === 'mfa') return <MfaScreen />
  if (phase === 'loading' || checking) {
    return (
      <div className="sg-overlay">
        <span className="sg-spinner" role="status" aria-label="読み込み中" />
      </div>
    )
  }
  return (
    <>
      {children}
      {phase === 'signedOut' && notice && (
        <div className="sg-notice" role="status">
          <span>{notice}</span>
          <button type="button" className="sg-link" onClick={() => setNotice(null)}>閉じる</button>
        </div>
      )}
    </>
  )
}
