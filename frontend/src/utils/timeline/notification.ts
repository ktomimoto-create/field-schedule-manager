import { getShortName } from '../../types'
import { formatElapsed, UNASSIGNED_ALERT_MINUTES } from '../unassignedAlert'

export interface ProgressNotice {
  id: string
  scheduleId: number
  /** start / complete: 現地の開始・完了。unassigned: FTS の予定で担当が決まらないまま 10 分たった（2026-12-21） */
  kind: 'start' | 'complete' | 'unassigned'
  staffName: string
  propertyName: string
  workType: string | null
  /** 押された時刻 "HH:MM"（分からなければ空） */
  at: string
  /** 画面に届いた時刻（Date.now()） */
  receivedAt: number
  /** unassigned: 担当が決まらないままの分（いちばん長いもの） */
  minutes?: number
  /** unassigned: まとめて知らせた件数（2 件以上なら「ほか N 件」） */
  count?: number
}

export const noticeText = (n: ProgressNotice): string => {
  const what = `${n.propertyName || '（物件名なし）'}${n.workType ? `（${n.workType}）` : ''}`
  if (n.kind === 'unassigned') {
    const more = (n.count ?? 1) > 1 ? `ほか ${(n.count ?? 1) - 1} 件` : ''
    const elapsed = n.minutes !== undefined ? formatElapsed(n.minutes) : `${UNASSIGNED_ALERT_MINUTES}分`
    return `${what}${more ? `（${more}）` : ''}の担当が決まらないまま ${elapsed}たっています`
  }
  return `${getShortName(n.staffName)}さんが ${what}を${n.kind === 'start' ? '開始' : '完了'}${n.at ? ` ${n.at}` : ''}`
}

export const unreadCount = (items: ProgressNotice[], lastReadAt: number): number =>
  items.filter(n => n.receivedAt > lastReadAt).length
