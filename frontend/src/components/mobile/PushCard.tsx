import { useState } from 'react'
import { Bell, X } from 'lucide-react'
import type { PushControl } from '../../hooks/usePush'

/** スマホの「今日」に出す、通知の案内。入れたとき・× で閉じたときは出さない（メニューからはいつでも入れられる） */
export function PushCard({ push }: { push: PushControl }) {
  const [error, setError] = useState('')
  if (!push.available || push.later || (push.state !== 'off' && push.state !== 'needs-home')) return null
  return (
    <section className="m-push" aria-label="通知の案内">
      <div className="m-push-head">
        <Bell size={16} aria-hidden />
        <span className="m-push-title">差し戻しを通知で受け取る</span>
        <button type="button" className="m-push-close" title="閉じる" aria-label="閉じる" onClick={push.closeCard}>
          <X size={16} aria-hidden />
        </button>
      </div>
      {push.state === 'needs-home' ? (
        <PushHomeSteps />
      ) : (
        <button
          type="button"
          className="m-push-btn"
          disabled={push.busy}
          onClick={() => {
            setError('')
            push.start().catch((e: unknown) => setError(e instanceof Error ? e.message : '通知を入れられませんでした'))
          }}
        >
          通知を受け取る
        </button>
      )}
      {error && <p className="m-push-error" role="alert">{error}</p>}
    </section>
  )
}

/** iPhone は、ホーム画面から開いたときだけ通知を受け取れる */
export function PushHomeSteps() {
  return (
    <ol className="m-push-steps">
      <li>共有ボタンの「ホーム画面に追加」</li>
      <li>置いた Waypoint からログイン</li>
      <li>「通知を受け取る」を押す</li>
    </ol>
  )
}
