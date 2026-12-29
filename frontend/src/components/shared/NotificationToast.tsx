import { useEffect, useState } from 'react'
import { AlertTriangle, Bell, Check, Lock, X } from 'lucide-react'
import { noticeText, type ProgressNotice } from '../../utils/timeline/notification'
import './Notification.css'

interface Props {
  notice: ProgressNotice | null
  /** 押したら開く（完了確定の知らせは notice.date の日へ） */
  onOpen: (scheduleId: number, notice: ProgressNotice) => void
  /** 完了の通知に「確認した」（管理者確認）を出す。押すと管理者確認をして閉じる */
  onCheck?: (scheduleId: number) => void
  onClose: () => void
}

// 右下に 5 秒だけ出す。新しい通知が来たら key（notice.id）で作り直して出し直す。
// ホバー中・フォーカス中は消さず、離れたらまた 5 秒数える
export function NotificationToast({ notice, onOpen, onCheck, onClose }: Props) {
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (!notice || paused) return
    const timer = setTimeout(onClose, 5000)
    return () => clearTimeout(timer)
  }, [notice, paused, onClose])

  if (!notice) return null

  return (
    <div
      className={`tl-root nt-toast nt-${notice.kind}`}
      role="status"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <button
        type="button"
        className="nt-toast-body"
        title={notice.kind === 'dayclose' ? 'その日の表へ移る' : '表でこの予定の結果へ移る'}
        onClick={() => {
          onOpen(notice.scheduleId, notice)
          onClose()
        }}
      >
        {notice.kind === 'unassigned' ? <AlertTriangle size={16} /> : notice.kind === 'dayclose' ? <Lock size={16} /> : <Bell size={16} />}
        <span>{noticeText(notice)}</span>
      </button>
      {(notice.kind === 'complete' || notice.kind === 'fixed') && onCheck && (
        <button
          type="button"
          className="nt-check-btn"
          title="中身を見たら押す（管理者確認）"
          onClick={() => {
            onCheck(notice.scheduleId)
            onClose()
          }}
        >
          <Check size={14} />
          確認した
        </button>
      )}
      <button type="button" className="nt-icon-btn" onClick={onClose} title="閉じる" aria-label="閉じる">
        <X size={16} />
      </button>
    </div>
  )
}
