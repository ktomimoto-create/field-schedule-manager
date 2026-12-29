import { RefreshCw } from 'lucide-react'
import './NewVersionBar.css'

interface Props {
  onReload: () => void
  onLater: () => void
  /** スマホ: 画面の上に浮かせて出す */
  floating?: boolean
}

/** 新しい版が出たことを知らせる帯。押すまで更新しない（入力中のものを消さないため） */
export function NewVersionBar({ onReload, onLater, floating }: Props) {
  return (
    <div className={`nvb-bar${floating ? ' is-floating' : ''}`} role="status">
      <span className="nvb-text">
        <strong>新しい版があります。</strong>
        <span>入力中のものは、保存してから更新してください。</span>
      </span>
      <span className="nvb-actions">
        <button type="button" className="nvb-reload" onClick={onReload}>
          <RefreshCw size={14} aria-hidden="true" />
          更新する
        </button>
        <button type="button" className="nvb-later" onClick={onLater} title="1 時間たつと、もう一度出ます">あとで</button>
      </span>
    </div>
  )
}
