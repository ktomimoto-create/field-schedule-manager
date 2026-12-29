import { useEffect, useRef, useState, type FormEvent } from 'react'
import { signOutHere } from './client'
import { enrollTotp, findVerifiedTotp, isWrongCode, TOTP_ISSUER, verifyTotp } from './mfa'

// ログインの2段目。初回は認証アプリを登録（QR コード）、2回目以降は6桁コードを入れるだけ。
// 通ると onAuthStateChange が aal2 のセッションを届け、SessionGate が中に入れる（この画面からは遷移しない）。

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e))

export type MfaStep =
  | { kind: 'loading' }
  | { kind: 'enroll'; factorId: string; qrCode: string; secret: string }
  | { kind: 'verify'; factorId: string }
  | { kind: 'failed'; text: string }

export default function MfaScreen() {
  const [step, setStep] = useState<MfaStep>({ kind: 'loading' })
  // StrictMode の二重実行で登録が2件できないようにする
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    void (async () => {
      try {
        const factor = await findVerifiedTotp()
        if (factor) {
          setStep({ kind: 'verify', factorId: factor.id })
        } else {
          setStep({ kind: 'enroll', ...(await enrollTotp()) })
        }
      } catch (e) {
        setStep({ kind: 'failed', text: errorMessage(e) })
      }
    })()
  }, [])

  return (
    <div className="sg-overlay">
      <MfaCard step={step} onVerify={verifyTotp} onSignOut={() => void signOutHere()} />
    </div>
  )
}

/** スマートフォンで開いているか。自分の画面の QR コードは読めないので、キーのコピーを先に出す */
const ON_PHONE = window.matchMedia('(max-width: 767px) and (pointer: coarse)').matches

/** 名前や値を1つずつコピーする行 */
function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState<boolean | null>(null)
  const copy = () => {
    navigator.clipboard.writeText(value).then(() => setCopied(true), () => setCopied(false))
  }
  return (
    <div className="mfa-copy">
      <span>{label}</span>
      <code className="sg-key">{value}</code>
      <button type="button" className="sg-btn" aria-label={`${label}をコピー`} onClick={copy}>
        {copied ? 'コピー済み' : 'コピー'}
      </button>
      {copied === false && <span role="alert">コピーできませんでした。文字を長押しして選んでください。</span>}
    </div>
  )
}

/** 認証アプリに手で登録する手順（Microsoft Authenticator の表示に合わせる） */
function ManualKey({ secret }: { secret: string }) {
  return (
    <>
      <ol className="mfa-steps">
        <li>Microsoft Authenticator を開き、「＋」→「その他」→「コードを手動で入力」と進みます。</li>
        <li>下のアカウント名とキーを、1つずつコピーして貼り付けます。</li>
      </ol>
      <CopyRow label="アカウント名" value={TOTP_ISSUER} />
      <CopyRow label="キー（秘密鍵）" value={secret} />
    </>
  )
}

/** 画面の中身。通信は親から受け取る */
export function MfaCard({
  step,
  onVerify,
  onSignOut,
}: {
  step: MfaStep
  onVerify: (factorId: string, code: string) => Promise<void>
  onSignOut: () => void
}) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (step.kind !== 'enroll' && step.kind !== 'verify') return
    setBusy(true)
    setError(null)
    try {
      await onVerify(step.factorId, code)
    } catch (e) {
      if (isWrongCode(e)) {
        setError('コードが違うか、時間切れです。アプリに表示されている最新の6桁を入れてください。')
        setCode('')
      } else {
        setError(`確認できませんでした。もう一度お試しください。（${errorMessage(e)}）`)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sg-card">
      <h1>2段階認証</h1>

      {step.kind === 'loading' && <span className="sg-spinner" role="status" aria-label="確認中" />}

      {step.kind === 'failed' && (
        <p style={{ color: 'var(--sg-danger)' }}>
          2段階認証の準備ができませんでした。いったんログアウトして、やり直してください。（{step.text}）
        </p>
      )}

      {step.kind === 'enroll' && (
        <>
          <p>
            {ON_PHONE
              ? 'はじめに、スマートフォンの認証アプリに登録します。'
              : 'はじめに、スマートフォンの認証アプリ（Microsoft Authenticator、Google 認証システムなど）でこの QR コードを読み取ってください。'}
          </p>
          {ON_PHONE ? (
            <>
              <ManualKey secret={step.secret} />
              <details className="sg-secret">
                <summary>別のスマートフォンで読み取るとき</summary>
                <img className="sg-qr mfa-qr" src={step.qrCode} alt="認証アプリ登録用の QR コード" />
              </details>
            </>
          ) : (
            <>
              <img className="sg-qr mfa-qr" src={step.qrCode} alt="認証アプリ登録用の QR コード" />
              <details className="sg-secret">
                <summary>QR コードを読み取れないとき</summary>
                <ManualKey secret={step.secret} />
              </details>
            </>
          )}
        </>
      )}

      {step.kind === 'verify' && <p>認証アプリに表示されている6桁のコードを入れてください。</p>}

      {(step.kind === 'enroll' || step.kind === 'verify') && (
        <form className="sg-form" onSubmit={submit}>
          <input
            className="sg-code mfa-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            required
            placeholder="6桁のコード"
            value={code}
            // 「123 456」のような貼り付けもあるので、数字だけにしてから6桁で切る（maxLength だと空白込みで切れる）
            onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          />
          <button type="submit" className="sg-btn" disabled={busy || code.length !== 6}>
            {busy && <span className="sg-spinner sg-spinner-small" role="status" aria-label="確認中" />}
            {step.kind === 'enroll' ? '登録してログイン' : 'ログイン'}
          </button>
        </form>
      )}

      {error && <p style={{ color: 'var(--sg-danger)' }}>{error}</p>}

      <p className="sg-note">スマートフォンを替えた・なくした場合は、管理者に登録の解除を頼んでください。</p>
      <button type="button" className="sg-link" onClick={onSignOut}>
        ログアウト
      </button>
    </div>
  )
}
