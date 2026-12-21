import type { Schedule } from '../types'
import { cleanMetadata } from '../types'

/**
 * 行動予定表の 1 行目から入る社内予定（（社内用務）: 「吉沼：営業」「賞与授与式：9:00（本社3F）」など）。
 * 現地の予定ではないので、予定の表・残件数には入れず、公休の右に「全体事項」として出す。
 */
export const isOfficeNotice = (s: { work_type?: string | null; property_name?: string | null }): boolean =>
  (s.work_type || '').trim() === '社内' && (s.property_name || '').trim() === '（社内用務）'

/** 用務の言い方をそろえる（「吉沼：営業」は「営業対応：吉沼」と出す） */
const TASK_LABEL: Record<string, string> = { 営業: '営業対応' }
const taskLabel = (desc: string): string => TASK_LABEL[desc] ?? desc

const timeOf = (s: Pick<Schedule, 'target_time'>): string => {
  const t = (s.target_time || '').trim()
  return t && t !== '指定なし' ? t : ''
}

const TIME_ONLY = /^\d{1,2}([:：]\d{2}|時(\d{1,2}分)?)\s*([～〜~-]\s*(\d{1,2}([:：]\d{2}|時))?)?$/

export interface DayNoticePerson {
  /** 名簿から顔写真を引くための予定 */
  schedule: Schedule
  name: string
  /** 名前のあとに付ける時刻・場所（「 8:30」「（本社）」） */
  extra: string
}

export interface DayNotice {
  key: string
  /** task: 人の用務（営業対応：吉沼）、event: 全員の行事（賞与授与式） */
  kind: 'task' | 'event'
  /** 「営業対応」「賞与授与式」 */
  title: string
  /** task のときの人（顔写真付きで出す） */
  people: DayNoticePerson[]
  /** event のときの時刻・場所（「9:00（本社3F）」） */
  detail: string
  /** 「営業対応：吉沼」「健康診断：下田 8:30・池宮 10:00」「賞与授与式 9:00（本社3F）」 */
  text: string
}

/**
 * その日の全体事項。同じ用務の人は 1 つにまとめる（「健康診断：下田 8:30・池宮 10:00」）。
 * 担当の無いもの（全員の行事）は「賞与授与式 9:00（本社3F）」のように時刻と場所を付ける。
 */
export const dayNoticesOf = (
  daySchedules: Schedule[],
  nameOf: (s: Schedule) => string,
): DayNotice[] => {
  const groups = new Map<string, DayNoticePerson[]>()
  const order: string[] = []
  const events: DayNotice[] = []
  for (const s of daySchedules) {
    if (!isOfficeNotice(s) || s.status === 'cancelled') continue
    const desc = (s.description || '').trim() || '社内用務'
    const note = cleanMetadata(s.notes)
    // 担当の欄が時刻だけ（前の取り込みで「9:00」を人として読んだもの）は人がいない扱い。時間が空ならその時刻を時間にする
    const rawStaff = (s.staff_name || '').trim()
    const staffIsTime = !s.staff_id && TIME_ONLY.test(rawStaff)
    const time = timeOf(s) || (staffIsTime ? rawStaff.replace(/：/g, ':') : '')
    const name = s.staff_id || (rawStaff && !staffIsTime) ? nameOf(s) : ''
    if (!name) {
      const detail = `${time}${note ? `（${note}）` : ''}`
      events.push({ key: `event-${s.id}`, kind: 'event', title: desc, people: [], detail, text: `${desc}${detail ? ` ${detail}` : ''}` })
      continue
    }
    const task = taskLabel(desc)
    if (!groups.has(task)) {
      groups.set(task, [])
      order.push(task)
    }
    groups.get(task)!.push({ schedule: s, name, extra: `${time ? ` ${time}` : ''}${note ? `（${note}）` : ''}` })
  }
  const tasks: DayNotice[] = order.map(task => {
    const people = groups.get(task)!
    return { key: `task-${task}`, kind: 'task', title: task, people, detail: '', text: `${task}：${people.map(p => p.name + p.extra).join('・')}` }
  })
  return [...tasks, ...events]
}
