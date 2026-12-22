import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import type { Branch, Schedule, Staff } from '../types'
import { resolveScheduleBranch } from '../types'
import { detectProgressEvent } from '../utils/timeline/progress'
import { unreadCount, type ProgressNotice } from '../utils/timeline/notification'
import { requestOsNotifyPermission, showOsNotice } from '../utils/osNotify'
import { pickNewUnassigned, readNotifiedUnassigned, saveNotifiedUnassigned } from '../utils/unassignedAlert'
import { todayJst } from '../utils/timeline/dates'
import type { OverdueDay } from '../utils/dayCloseReminder'

const DAY_CLOSE_NOTIFIED_KEY = 'field_app_dayclose_notified'
/** 完了確定の知らせを出した「日付|拠点」（今日の分だけ残す） */
const readDayCloseNotified = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(DAY_CLOSE_NOTIFIED_KEY) || '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

const LAST_READ_KEY = 'field_app_last_read_notification_at'
const MAX_ITEMS = 50

const readLastRead = (): number => {
  try {
    return Number(localStorage.getItem(LAST_READ_KEY)) || 0
  } catch {
    return 0
  }
}

interface Options {
  /** 管理側・本番モード・ログイン中のときだけ true */
  enabled: boolean
  branch: Branch
  schedules: Schedule[]
  staff: Staff[]
  /** 自分の名前（updated_by に入る名前）。自分が押したものは通知しない */
  selfName: string
  /** 画面を見ていないときに出す Windows の通知を押したときに、その予定を開く */
  onOpenNotice?: (scheduleId: number) => void
  /** 翌営業日 10:00 を過ぎても完了確定していない日（今の拠点・古い順）。あれば 1 日 1 回知らせる */
  dayCloseOverdue?: OverdueDay[]
  /** 完了確定の知らせを押したら、その日の表を開く */
  onOpenDay?: (date: string, branch: Branch) => void
}

export const useRealtimeNotifications = ({ enabled, branch, schedules, staff, selfName, onOpenNotice, dayCloseOverdue, onOpenDay }: Options) => {
  const [items, setItems] = useState<ProgressNotice[]>([])
  const [latest, setLatest] = useState<ProgressNotice | null>(null)
  const [lastReadAt, setLastReadAt] = useState<number>(readLastRead)

  // 最新の値は ref に持ち、購読の effect は enabled だけで作り直す（拠点切替で購読が止まらないように）
  const branchRef = useRef(branch)
  const selfNameRef = useRef(selfName)
  const staffRef = useRef(staff)
  const schedulesRef = useRef(schedules)
  const onOpenRef = useRef(onOpenNotice)
  const onOpenDayRef = useRef(onOpenDay)
  useEffect(() => {
    onOpenRef.current = onOpenNotice
    onOpenDayRef.current = onOpenDay
  }, [onOpenNotice, onOpenDay])
  useEffect(() => {
    branchRef.current = branch
    selfNameRef.current = selfName
    staffRef.current = staff
  }, [branch, selfName, staff])

  // Realtime の UPDATE には変更前の値が入らないので、直前の状態を持って比べる。
  // 持ち主は Realtime 側。再取得の結果では未知の id を足すだけで、既存の行は上書きしない
  const prevRef = useRef(new Map<number, Schedule>())
  useEffect(() => {
    schedulesRef.current = schedules
    for (const s of schedules) {
      const id = Number(s.id)
      if (!prevRef.current.has(id)) prevRef.current.set(id, s)
    }
  }, [schedules])

  // 通知を受け取る人には、最小化中も Windows の通知を出せるよう、最初に一度だけ許可を聞く（Contact と同じ）
  useEffect(() => {
    if (enabled) void requestOsNotifyPermission()
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    // 同じ名前だと leave 中の古いチャンネルが返り subscribe が空振りするので、毎回変える
    const topic = `schedules-progress-notify-${Math.random().toString(36).slice(2)}`
    const channel = supabase
      .channel(topic)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'schedules' }, payload => {
        const id = Number((payload.new as Partial<Schedule>).id)
        const prev = prevRef.current.get(id)
        // 欠けた列があっても判定が崩れないよう、直前の状態に重ねる
        const next = { ...prev, ...(payload.new as Partial<Schedule>) } as Schedule
        const event = detectProgressEvent(prev, next)
        prevRef.current.set(id, next)
        if (!event) return
        if (resolveScheduleBranch(next) !== branchRef.current) return
        if (selfNameRef.current && next.updated_by === selfNameRef.current) return

        const member = staffRef.current.find(st => st.id === Number(next.staff_id))
        const notice: ProgressNotice = {
          id: `${id}-${event.kind}-${Date.now()}`,
          scheduleId: id,
          kind: event.kind,
          staffName: member?.name ?? '担当者',
          propertyName: next.property_name,
          workType: next.work_type,
          at: event.at,
          receivedAt: Date.now(),
        }
        setItems(list => [notice, ...list].slice(0, MAX_ITEMS))
        setLatest(notice)
        // 最小化・別タブ・別のアプリを見ているときは、Windows の通知でも知らせる
        showOsNotice(notice, scheduleId => onOpenRef.current?.(scheduleId))
      })
      .subscribe(status => {
        // 接続できた時点の最新一覧で作り直す
        if (status === 'SUBSCRIBED') {
          prevRef.current = new Map(schedulesRef.current.map(s => [Number(s.id), s]))
        }
      })
    return () => {
      supabase.removeChannel(channel)
    }
  }, [enabled])

  // FTS の予定で担当が決まらないまま 10 分たったら知らせる（2026-12-21 上田さん「未設定の行も通知してほしい」）。
  // 30 秒ごとに見て、1 つの予定は 1 日 1 回だけ。同時に何件もあれば 1 つにまとめる（「ほか N 件」）
  useEffect(() => {
    if (!enabled) return
    const check = () => {
      const now = Date.now()
      const today = todayJst()
      const notified = readNotifiedUnassigned(today)
      const fresh = pickNewUnassigned(
        schedulesRef.current.filter(s => resolveScheduleBranch(s) === branchRef.current),
        notified,
        now,
        today,
      )
      if (!fresh.length) return
      saveNotifiedUnassigned(today, [...notified, ...fresh.map(f => f.id)])
      const first = fresh[0]
      const notice: ProgressNotice = {
        id: `${first.id}-unassigned-${now}`,
        scheduleId: first.id,
        kind: 'unassigned',
        staffName: '',
        propertyName: first.schedule.property_name,
        workType: first.schedule.work_type,
        at: '',
        receivedAt: now,
        minutes: first.minutes,
        count: fresh.length,
      }
      setItems(list => [notice, ...list].slice(0, MAX_ITEMS))
      setLatest(notice)
      showOsNotice(notice, scheduleId => onOpenRef.current?.(scheduleId))
    }
    check()
    const timer = window.setInterval(check, 30_000)
    return () => window.clearInterval(timer)
  }, [enabled])

  // 予定完了確定の押し忘れ（2026-12-22 上田さん「完了確定が押されていない日を気づかせたい」）。
  // 翌営業日 10:00 を過ぎても確定していない日があれば、拠点ごとに 1 日 1 回だけ知らせる（表の上の帯は確定するまで出し続ける）
  useEffect(() => {
    if (!enabled || !dayCloseOverdue?.length) return
    const today = todayJst()
    const key = `${today}|${branch}`
    const done = readDayCloseNotified()
    if (done.includes(key)) return
    try {
      localStorage.setItem(DAY_CLOSE_NOTIFIED_KEY, JSON.stringify([...done.filter(k => k.startsWith(today)), key]))
    } catch {
      // 保存できなくても知らせる（この端末で開き直すとまた出る）
    }
    const first = dayCloseOverdue[0]
    const now = Date.now()
    const notice: ProgressNotice = {
      id: `dayclose-${key}-${now}`,
      scheduleId: 0,
      kind: 'dayclose',
      staffName: '',
      propertyName: '',
      workType: null,
      at: '',
      receivedAt: now,
      count: dayCloseOverdue.length,
      date: first.date,
      branch: first.branch,
    }
    // 画面の描き直しが終わってから出す（effect の中で続けて state を変えない）
    const timer = window.setTimeout(() => {
      setItems(list => [notice, ...list].slice(0, MAX_ITEMS))
      setLatest(notice)
      showOsNotice(notice, () => onOpenDayRef.current?.(first.date, first.branch))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [enabled, dayCloseOverdue, branch])

  const markAllRead = useCallback(() => {
    const now = Date.now()
    setLastReadAt(now)
    try {
      localStorage.setItem(LAST_READ_KEY, String(now))
    } catch {
      // 保存できなくても画面は動かす（このタブの中では既読になる）
    }
  }, [])

  const dismissLatest = useCallback(() => setLatest(null), [])

  // 画面を隠している間（モーダル表示中など）に古くなった通知が、閉じた後に出し直されないよう、
  // 受信から 60 秒たったら表示の対象から外す（一覧には残る）
  useEffect(() => {
    if (!latest) return
    const timer = setTimeout(() => setLatest(cur => (cur?.id === latest.id ? null : cur)), Math.max(0, latest.receivedAt + 60_000 - Date.now()))
    return () => clearTimeout(timer)
  }, [latest])

  return { items, latest, unread: unreadCount(items, lastReadAt), markAllRead, dismissLatest }
}
