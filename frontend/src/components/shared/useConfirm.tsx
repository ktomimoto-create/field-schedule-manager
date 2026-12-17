import { useCallback, useState, type ReactNode } from 'react'
import { ConfirmDialog, type ConfirmOptions } from './ConfirmDialog'

/**
 * 確認のポップを出す関数と、描く要素を返す。
 *   const [confirm, confirmElement] = useConfirm()
 *   if (!(await confirm({ title: '…' }))) return
 *   … return <>{…}{confirmElement}</>
 */
export function useConfirm(): [(o: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [pending, setPending] = useState<{ opts: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null)

  const confirm = useCallback((opts: ConfirmOptions) => new Promise<boolean>(resolve => {
    setPending(prev => {
      prev?.resolve(false) // 前のポップが残っていたら「やめる」扱い
      return { opts, resolve }
    })
  }), [])

  const answer = useCallback((ok: boolean) => {
    setPending(prev => {
      prev?.resolve(ok)
      return null
    })
  }, [])

  const element = pending ? <ConfirmDialog {...pending.opts} onAnswer={answer} /> : null
  return [confirm, element]
}
