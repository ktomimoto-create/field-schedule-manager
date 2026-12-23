import { useState } from 'react'
import { remnantCell, type SheetNotice, type SheetNoticeKind, type SheetRemnant } from '../../utils/sheetSync'
import './SheetSync.css'

const KIND_LABEL: Record<SheetNoticeKind, string> = {
  write_in_daily: '行動予定表に書いてください',
  enter_in_system: 'システムで入力してください',
  handed_over: 'システムに引き継ぎました',
  sheet_entry_needed: 'シート記入待ち',
}

/**
 * その日の予定のすぐ下に出す名残（移動済み・キャンセル・戻し）の 1 行。予定表と同じ列で灰色に塗る。
 * 予定ではないので、選択・編集・コピーの対象にせず、件数・FE 画面にも含めない
 */
export function SheetRemnantRow({ item, fields, cellClassName = '', leading }: { item: SheetRemnant; fields: string[]; cellClassName?: string; leading?: React.ReactNode }) {
  return (
    <tr className="sheet-remnant-row" aria-label={`${item.label}の名残`}>
      {/* 表の左端に列を足しているとき（月間予定表の人ごとにまとめる表示の人の枠）の空きのセル */}
      {leading}
      {fields.map(f => {
        const text = remnantCell(item, f)
        // 省略されたセルも、マウスを合わせれば全文を読めるようにする（吹き出しは TooltipLayer が title から出す）
        return (
          <td key={f} className={`sheet-remnant-cell ${f === 'notes' ? 'is-note' : ''} ${cellClassName}`} title={text || undefined}>
            {/* 行の高さを変えない範囲で折り返す（ほかの行の備考・作業内容と同じ 3 行まで） */}
            <div className="cell-clamp-3 is-tight">{text}</div>
          </td>
        )
      })}
    </tr>
  )
}

/** シート取り込みのお知らせの帯（たたんで件数だけ。押すと開く） */
export function SheetNoticeBar({ notices, onResolve }: { notices: SheetNotice[]; onResolve: (id: number) => void }) {
  const [open, setOpen] = useState(false)
  if (notices.length === 0) return null
  return (
    <div className="sheet-notice-bar" role="status">
      <button type="button" className="sheet-notice-summary" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        シート取り込みのお知らせ {notices.length} 件
      </button>
      {open && (
        <ul className="sheet-notice-list">
          {notices.map(n => (
            <li key={n.id} className="sheet-notice-item">
              <span className={`sheet-notice-kind is-${n.kind}`}>{KIND_LABEL[n.kind]}</span>
              <span className="sheet-notice-message">{n.message}</span>
              {/* シート記入待ちは、シートに書かれて取り込まれたときに自動で消える。手で消すとその予定がシート管理に戻れなくなるのでボタンを出さない */}
              {n.kind !== 'sheet_entry_needed' && (
                <button type="button" className="sheet-notice-resolve" onClick={() => onResolve(n.id)}>確認した</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
