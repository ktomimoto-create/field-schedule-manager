import { CornerDownRight, CornerUpLeft } from 'lucide-react'
import { getShortName, type Schedule } from '../../types'
import { sendBackTime } from '../../utils/sendBack'
import './SendBack.css'

/** 差し戻しのコメントと、対応者の「直しました」のひとこと */
export function SendBackNote({ s }: { s: Schedule }) {
  if (!s.send_back_at) return null
  return (
    <div className="sb-note">
      <span className="sb-line">
        <CornerUpLeft size={12} aria-hidden />
        <span>差し戻し {getShortName(s.send_back_by || '')} {sendBackTime(s.send_back_at)}</span>
      </span>
      <p className="sb-text">{s.send_back_comment}</p>
      {s.send_back_fixed_at && (
        <>
          <span className="sb-line is-fixed">
            <CornerDownRight size={12} aria-hidden />
            <span>直しました {sendBackTime(s.send_back_fixed_at)}</span>
          </span>
          {s.send_back_reply && <p className="sb-text">{s.send_back_reply}</p>}
        </>
      )}
    </div>
  )
}
