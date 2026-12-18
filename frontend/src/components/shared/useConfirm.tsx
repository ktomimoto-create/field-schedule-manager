import { useCallback, useState, type ReactNode } from 'react'
import { ConfirmDialog, type ConfirmOptions } from './ConfirmDialog'

type Answer = { ok: boolean; text?: string }

/**
 * 確認のポップを出す関数と、描く要素を返す。
 *   const [confirm, confirmElement, ask] = useConfirm()
 *   if (!(await confirm({ title: '…' }))) return          // はい・いいえ
 *   const reason = await ask({ title: '…', input: {…} })   // 入力つき。やめたら null
 *   … return <>{…}{confirmElement}</>
 */
export function useConfirm(): [
  (o: ConfirmOptions) => Promise<boolean>,
  ReactNode,
  (o: ConfirmOptions) => Promise<string | null>,
] {
  const [pending, setPending] = useState<{ opts: ConfirmOptions; resolve: (a: Answer) => void } | null>(null)

  const open = useCallback((opts: ConfirmOptions) => new Promise<Answer>(resolve => {
    setPending(prev => {
      prev?.resolve({ ok: false }) // 前のポップが残っていたら「やめる」扱い
      return { opts, resolve }
    })
  }), [])

  const confirm = useCallback(async (opts: ConfirmOptions) => (await open(opts)).ok, [open])
  const ask = useCallback(async (opts: ConfirmOptions) => {
    const a = await open(opts)
    return a.ok ? (a.text ?? '') : null
  }, [open])

  const answer = useCallback((ok: boolean, text?: string) => {
    setPending(prev => {
      prev?.resolve({ ok, text })
      return null
    })
  }, [])

  const element = pending ? <ConfirmDialog {...pending.opts} onAnswer={answer} /> : null
  return [confirm, element, ask]
}
