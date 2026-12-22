import type { Schedule, Staff } from '../../types'
import { findStaffByName, getShortName } from '../../types'
import { isOfficeNotice } from '../../utils/dayNotices'
import { isCancelledSchedule, isResultClosed } from '../../utils/result'
import { orderFinishedFirst } from '../../utils/finishedOrder'
import { hmToMin } from '../../utils/timeline/dates'

// スマホ専用画面（MobileShell）で使う、1 日・1 か月のまとめ方

/** 現地の予定（休暇と全体事項を除く） */
export const isFieldRun = (s: Pick<Schedule, 'work_type' | 'property_name'>): boolean =>
  (s.work_type || '').trim() !== '休暇' && !isOfficeNotice(s)

export type RunState = 'done' | 'ng' | 'cancel' | 'wip' | 'todo'

/** 予定の今の状態（完了・NG・キャンセル・作業中・未対応） */
export const runState = (s: Pick<Schedule, 'status' | 'result' | 'started_at' | 'completed_at'>): RunState => {
  if (isCancelledSchedule(s)) return 'cancel'
  const r = (s.result || '').trim()
  if (r === '完了') return 'done'
  if (r === 'NG') return 'ng'
  if (s.started_at && !s.completed_at) return 'wip'
  return 'todo'
}

export const RUN_STATE_LABEL: Record<RunState, string> = {
  done: '完了',
  ng: 'NG',
  cancel: 'キャンセル',
  wip: '作業中',
  todo: '未対応',
}

export interface PersonDay {
  key: string
  staff?: Staff
  name: string
  runs: Schedule[]
  total: number
  done: number
  ng: number
  cancel: number
  wip: number
  /** まだ済んでいない件数（完了・NG・キャンセル以外） */
  left: number
  /** 回るエリア（重ならないように、出てきた順） */
  areas: string[]
  /** 移動手段（最初に入っているもの） */
  transport: string
}

const staffOf = (s: Schedule, staff: Staff[]): Staff | undefined =>
  staff.find(x => x.id === s.staff_id) ?? findStaffByName(staff, s.staff_name)

/** 時刻の早い順（並び順が入っていればそれを先に見る）。時刻の無い予定は後ろ */
const byPlan = (a: Schedule, b: Schedule): number => {
  const so = (a.sort_order ?? Number.MAX_SAFE_INTEGER) - (b.sort_order ?? Number.MAX_SAFE_INTEGER)
  if (so !== 0) return so
  const ta = hmToMin(a.target_time)
  const tb = hmToMin(b.target_time)
  if (ta != null && tb != null && ta !== tb) return ta - tb
  if (ta == null && tb != null) return 1
  if (ta != null && tb == null) return -1
  return 0
}

/** 人の便の並び: 終わった便（完了・NG）を終わった順に上、まだの便は予定の順、キャンセルはいちばん下 */
export const orderRuns = (runs: Schedule[]): Schedule[] => {
  const live = runs.filter(r => !isCancelledSchedule(r)).sort(byPlan)
  const cancelled = runs.filter(r => isCancelledSchedule(r)).sort(byPlan)
  return [...orderFinishedFirst(live), ...cancelled]
}

/**
 * その日の予定を人ごとにまとめる（名簿の順）。
 * 担当の無い予定は出さない（2026-12-22 上田さん「スマホ側で、担当なしは要らないよね」。件数もこの一覧から数えるので、上の件数からも外れる）
 */
export const peopleOfDay = (daySchedules: Schedule[], staff: Staff[]): PersonDay[] => {
  const groups = new Map<string, { staff?: Staff; name: string; runs: Schedule[] }>()
  for (const s of daySchedules) {
    if (!isFieldRun(s)) continue
    const st = staffOf(s, staff)
    const name = st ? getShortName(st.name) : getShortName(s.staff_name || '')
    if (!name) continue
    const key = st ? `id:${st.id}` : `name:${name}`
    const g = groups.get(key) ?? { staff: st, name, runs: [] }
    g.runs.push(s)
    groups.set(key, g)
  }
  const order = (key: string): number => {
    const g = groups.get(key)
    if (!g?.staff) return Number.MAX_SAFE_INTEGER
    const i = staff.indexOf(g.staff)
    return i < 0 ? Number.MAX_SAFE_INTEGER - 1 : i
  }
  return [...groups.keys()]
    .sort((a, b) => order(a) - order(b))
    .map(key => {
      const g = groups.get(key)!
      const runs = orderRuns(g.runs)
      const states = runs.map(runState)
      const count = (k: RunState) => states.filter(x => x === k).length
      const areas: string[] = []
      for (const r of runs) {
        const a = (r.area || '').trim()
        if (a && !areas.includes(a)) areas.push(a)
      }
      return {
        key,
        staff: g.staff,
        name: g.name,
        runs,
        total: runs.length,
        done: count('done'),
        ng: count('ng'),
        cancel: count('cancel'),
        wip: count('wip'),
        left: runs.filter(r => !isResultClosed(r.result) && !isCancelledSchedule(r)).length,
        areas,
        transport: (runs.find(r => (r.transport || '').trim())?.transport || '').trim(),
      }
    })
}

/** その日の公休の人（短い名前・重なりなし） */
export const holidayNames = (daySchedules: Schedule[], staff: Staff[]): string[] => {
  const names: string[] = []
  for (const s of daySchedules) {
    if ((s.work_type || '').trim() !== '休暇') continue
    const st = staffOf(s, staff)
    const n = st ? getShortName(st.name) : getShortName(s.staff_name || '')
    if (n && !names.includes(n)) names.push(n)
  }
  return names
}

export interface DayStats {
  total: number
  done: number
  ng: number
  left: number
}

export const dayStats = (people: PersonDay[]): DayStats => ({
  total: people.reduce((a, p) => a + p.total, 0),
  done: people.reduce((a, p) => a + p.done, 0),
  ng: people.reduce((a, p) => a + p.ng, 0),
  left: people.reduce((a, p) => a + p.left, 0),
})

/** 1 か月の日ごとの件数（キャンセルを除いた現地の予定）と公休の人数 */
export const monthDayCounts = (schedules: Schedule[], ym: string): Map<string, { runs: number; offs: number }> => {
  const out = new Map<string, { runs: number; offs: number }>()
  for (const s of schedules) {
    if (!s.date || !s.date.startsWith(ym)) continue
    const c = out.get(s.date) ?? { runs: 0, offs: 0 }
    if ((s.work_type || '').trim() === '休暇') c.offs += 1
    else if (isFieldRun(s) && !isCancelledSchedule(s)) c.runs += 1
    out.set(s.date, c)
  }
  return out
}

/** 1 人の 1 日（人ごとの月間で使う）: 公休か、件数と回るエリア */
export interface PersonDate {
  off: boolean
  runs: number
  areas: string[]
}

export const personMonth = (schedules: Schedule[], staff: Staff[], member: Staff, ym: string): Map<string, PersonDate> => {
  const out = new Map<string, PersonDate>()
  for (const s of schedules) {
    if (!s.date || !s.date.startsWith(ym)) continue
    const st = staffOf(s, staff)
    if (st?.id !== member.id) continue
    const d = out.get(s.date) ?? { off: false, runs: 0, areas: [] }
    if ((s.work_type || '').trim() === '休暇') d.off = true
    else if (isFieldRun(s) && !isCancelledSchedule(s)) {
      d.runs += 1
      const a = (s.area || '').trim()
      if (a && !d.areas.includes(a)) d.areas.push(a)
    }
    out.set(s.date, d)
  }
  return out
}
