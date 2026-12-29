import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './ConfirmDialog.css'

// 確認のポップ（誤操作防止）。window.confirm の代わりに、画面の中央に出す。
// 「やめる」・Esc・外側を押すと書き込まない。最初は「やめる」にフォーカスを置く（Enter の押し間違いで変えないように）。
// input を渡すと入力欄を出す（キャンセルの事由など）。required なら、入れるまで「変更する」を押せない。

export interface ConfirmInput {
  label: string
  placeholder?: string
  required?: boolean
}

export interface ConfirmOptions {
  title: string
  /** 本文（変更の中身など） */
  body?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  /** 知らせるだけのとき。「やめる」を出さず、ボタンを 1 つにする */
  noticeOnly?: boolean
  input?: ConfirmInput
  /** false なら外側を押しても閉じない（貼り付けた分をうっかり捨てないように）。既定は true */
  dismissOnBackdrop?: boolean
  /** 変更の一覧など、本文が長いときに広くする */
  wide?: boolean
}

interface DialogProps extends ConfirmOptions {
  /** ok のとき、入力欄があればその中身（前後の空白は取る） */
  onAnswer: (ok: boolean, text?: string) => void
}

export function ConfirmDialog({ title, body, confirmLabel = '変更する', cancelLabel = 'やめる', noticeOnly = false, input, dismissOnBackdrop = true, wide = false, onAnswer }: DialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const missing = !!input?.required && text.trim() === ''

  useEffect(() => {
    // 入力欄があればそこに、無ければ「やめる」にフォーカス
    if (inputRef.current) inputRef.current.focus()
    else (cancelRef.current ?? okRef.current)?.focus()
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
      onMouseDown={e => { stop(e); if (dismissOnBackdrop && e.target === e.currentTarget) onAnswer(false) }}
      onClick={stop}
      onDoubleClick={stop}
    >
      <div className={`cd-panel${wide ? ' is-wide' : ''}`} role="alertdialog" aria-modal="true" aria-labelledby="cd-title">
        <div id="cd-title" className="cd-title">{title}</div>
        {body && <div className="cd-body">{body}</div>}
        {input && (
          <label className="cd-input">
            <span className="cd-input-label">
              {input.label}
              {input.required && <span className="cd-required">必須</span>}
            </span>
            <textarea
              ref={inputRef}
              rows={2}
              value={text}
              placeholder={input.placeholder}
              onChange={e => setText(e.target.value)}
              aria-required={input.required || undefined}
            />
          </label>
        )}
        <div className={`cd-actions${noticeOnly ? ' is-notice' : ''}`}>
          {!noticeOnly && <button ref={cancelRef} type="button" className="cd-btn" onClick={() => onAnswer(false)}>{cancelLabel}</button>}
          <button
            ref={okRef}
            type="button"
            className="cd-btn cd-ok"
            disabled={missing}
            title={missing ? '入力してから押してください' : undefined}
            onClick={() => onAnswer(true, input ? text.trim() : undefined)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
