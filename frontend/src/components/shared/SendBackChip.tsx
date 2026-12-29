import { useEffect, useRef, useState } from 'react'
import { CornerUpLeft } from 'lucide-react'
import { getShortName, type Schedule } from '../../types'
import { SendBackNote } from './SendBackNote'

interface Props {
  /** 差し戻し中（対応者が直すのを待っている） */
  waiting: Schedule[]
  /** 直し済み（管理者の確認待ち） */
  fixed: Schedule[]
  /** 押した予定の日の表へ移り、結果の欄に合わせる */
  onOpen: (scheduleId: number) => void
}

const md = (ymd: string): string => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`

/** 表の右上の「差し戻し」。見ている日だけでなく全部の日を数える（次の日に直したものを見落とさないように） */
export function SendBackChip({ waiting, fixed, onOpen }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  if (waiting.length === 0 && fixed.length === 0) return null

  const list = (title: string, items: Schedule[]) => items.length > 0 && (
    <>
      <div className="sb-pop-h">{title}</div>
      {items.map(s => (
        <button key={s.id} type="button" className="sb-item" onClick={() => { setOpen(false); onOpen(Number(s.id)) }}>
          <span className="sb-item-top">
            <span className="sb-item-date">{md(s.date)}</span>
            <span className="sb-item-name">{s.property_name || '（物件名なし）'}</span>
            <span className="sb-item-who">{getShortName(s.staff_name || '')}</span>
          </span>
          <SendBackNote s={s} />
        </button>
      ))}
    </>
  )

  return (
    <div className="sb-chip-wrap" ref={ref}>
      <button
        type="button"
        className="sb-chip"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        title="差し戻しの一覧を開く（全部の日。待ち＝対応者が直すのを待っている、直し済み＝確認待ち）"
      >
        <CornerUpLeft size={16} aria-hidden />
        <span>差し戻し</span>
        {waiting.length > 0 && <span className="sb-chip-seg">待ち<span className="sb-chip-n">{waiting.length}</span></span>}
        {fixed.length > 0 && <span className="sb-chip-seg is-fixed">直し済み<span className="sb-chip-n">{fixed.length}</span></span>}
      </button>
      {open && (
        <div className="sb-pop" role="dialog" aria-label="差し戻しの一覧">
          {list('直し済み（確認してください）', fixed)}
          {list('対応者が直すのを待っています', waiting)}
        </div>
      )}
    </div>
  )
}
