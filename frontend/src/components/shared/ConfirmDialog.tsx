import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './ConfirmDialog.css'

// 確認のポップ（誤操作防止）。window.confirm の代わりに、画面の中央に出す。
// 「やめる」・Esc・外側を押すと書き込まない。最初は「やめる」にフォーカスを置く（Enter の押し間違いで変えないように）。

export interface ConfirmOptions {
  title: string
  /** 本文（変更の中身など） */
  body?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
}

interface DialogProps extends ConfirmOptions {
  onAnswer: (ok: boolean) => void
}

export function ConfirmDialog({ title, body, confirmLabel = '変更する', cancelLabel = 'やめる', onAnswer }: DialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onAnswer(false) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onAnswer])

  // 後ろの表・カードに押した・ダブルクリックが届かないようにする
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()

  return createPortal(
    <div
      className="cd-backdrop"
      onMouseDown={e => { stop(e); if (e.target === e.currentTarget) onAnswer(false) }}
      onClick={stop}
      onDoubleClick={stop}
    >
      <div className="cd-panel" role="alertdialog" aria-modal="true" aria-labelledby="cd-title">
        <div id="cd-title" className="cd-title">{title}</div>
        {body && <div className="cd-body">{body}</div>}
        <div className="cd-actions">
          <button ref={cancelRef} type="button" className="cd-btn" onClick={() => onAnswer(false)}>{cancelLabel}</button>
          <button type="button" className="cd-btn cd-ok" onClick={() => onAnswer(true)}>{confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
