import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  Ban,
  Bell,
  BellOff,
  CalendarDays,
  HardHat,
  FlaskConical,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CornerUpLeft,
  ListChecks,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import type { Branch, Schedule, Staff, UserRole } from '../../types'
import { BRANCH_SHORT, canManageSchedules, getShortName, isLrtSchedule } from '../../types'
import { noticeText, type ProgressNotice } from '../../utils/timeline/notification'
import { dayNoticesOf } from '../../utils/dayNotices'
import { leaveGroupsOf } from '../../utils/leavePeople'
import type { ProfileCard } from '../../utils/staffBranch'
import { appendCancelReason, resultChange, type ResultChoice } from '../../utils/result'
import { isAddedSchedule } from '../../utils/addedSchedule'
import { getHolidaySet } from '../../utils/holidays'
import { addDays, addMonths, monthDays, nowHmJst, todayJst, weekdayJa, weekdayOf } from '../../utils/timeline/dates'
import { useConfirm } from '../shared/useConfirm'
import DatePicker from '../shared/DatePicker'
import { resultConfirmOptions } from '../shared/resultConfirm'
import { SendBackNote } from '../shared/SendBackNote'
import { PushHomeSteps } from './PushCard'
import type { PushControl } from '../../hooks/usePush'
import { sendBackOptions } from '../shared/sendBackConfirm'
import { needsAdminCheck } from '../../utils/adminCheck'
import { canSendBack, sendBackState } from '../../utils/sendBack'
import {
  RUN_STATE_LABEL,
  dayStats,
  isFieldRun,
  monthDayCounts,
  orderRuns,
  peopleOfDay,
  personMonth,
  runState,
  type PersonDay,
  type RunState,
} from './mobileDay'
import { useLiquidTabbar } from './useLiquidTabbar'
import './MobileShell.css'

// スマホ専用の画面（iOS 26 のリキッドグラス風）。2026-12-21 上田さん「スマホはスマホの画面で作りたい」「iOS 純正のリキッドグラスで作り直したい」
// - 予定管理者・閲覧者: 今日（人ごと → 人のページ → 便のシート）・月間（日ごと / 人ごと）・地図・通知
// - 現地対応者: 今日（FE画面）・明日以降（自分の予定）・みんな（今日の全員を見るだけ）
// - 画面の中は縦のスクロールだけ。押す所は 44px 以上。カードは浮かせない（押した間だけ色を付ける）

interface Props {
  role: UserRole
  branch: Branch
  onSwitchBranch: (b: Branch) => void
  date: string
  onDateChange: (d: string) => void
  /** 行動予定（拠点・LRT 込み。行動予定表へ移したもの） */
  daySchedules: Schedule[]
  /** 月間に出す予定（拠点・LRT 込み） */
  monthSchedules: Schedule[]
  /** 全部の予定（LRT の工事も入れる。現地対応者の明日以降に使う） */
  allSchedules: Schedule[]
  staff: Staff[]
  /** エンジ名簿（メンバーにいない公休の人の社員番号を引く） */
  profiles?: ProfileCard[]
  currentStaffId: number | null
  notifications: ProgressNotice[]
  unread: number
  onMarkAllRead: () => void
  onUpdateResult: (
    id: number | string,
    result: string,
    startedAt?: string | null,
    completedAt?: string | null,
    reportNotes?: string | null,
    status?: string,
    notes?: string,
  ) => Promise<void>
  onAdminCheck?: (id: number | string, checked: boolean) => Promise<void>
  /** 差し戻す（コメントを付けて対応者へ返す）。予定管理者で、DB に列があるときだけ渡す */
  onSendBack?: (id: number | string, comment: string) => Promise<void>
  onOpenAdd?: () => void
  /** 「AIに頼む」の窓を開く（予定管理者だけ） */
  onOpenAsk?: () => void
  onOpenSchedule: (s: Schedule) => void
  closedFor: (s: Schedule) => boolean
  onRefresh: () => void
  onLogout: () => void
  /** 差し戻しのスマホの通知 */
  push?: PushControl
  userName: string
  /** ログインした人の写真（ヘッダーのアカウントと同じ） */
  userAvatar?: string
  /** お試しモード（本番の DB に書かない）中か */
  sandbox: boolean
  onToggleSandbox: () => void
  /** 動態マップ（App で作ったものを入れる） */
  mapView: ReactNode
  /** 現地対応者の FE画面（App で作ったものを入れる） */
  feView: ReactNode
}

const AS_FIELD_KEY = 'fsm_m_as_field'

type MgrTab = 'today' | 'month' | 'map' | 'noti'
type FeTab = 'mine' | 'later' | 'everyone'

const AVATAR_COLORS = ['#ff9f9f', '#ffd36e', '#86efac', '#7dd3fc', '#c4b5fd', '#f9a8d4', '#a5f3fc', '#fdba74']
const avatarColor = (key: string): string => {
  let h = 0
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}

const mdLabel = (ymd: string): string => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`

const kindTone = (workType: string | null): string => {
  const w = (workType || '').trim()
  if (w.includes('障害')) return 'is-trouble'
  if (w.includes('工事') || w.includes('入替') || w.includes('設置')) return 'is-work'
  if (w.includes('2次') || w.includes('二次')) return 'is-second'
  return 'is-other'
}

const STATE_ICON: Partial<Record<RunState, ReactNode>> = {
  done: <Check size={12} strokeWidth={2.8} />,
  ng: <X size={12} strokeWidth={2.8} />,
  cancel: <Ban size={12} strokeWidth={2.4} />,
}

function Avatar({ name, staff, src, size = 34 }: { name: string; staff?: Staff; src?: string; size?: number }) {
  const [broken, setBroken] = useState(false)
  const url = src || staff?.avatar_url
  if (url && !broken) {
    return <img className="m-avatar" src={url} alt="" width={size} height={size} onError={() => setBroken(true)} />
  }
  return (
    <span className="m-avatar" style={{ width: size, height: size, background: avatarColor(name), fontSize: size * 0.4 }}>
      {name.slice(0, 1)}
    </span>
  )
}

function ResultCell({ s }: { s: Schedule }) {
  const st = runState(s)
  const back = sendBackState(s)
  return (
    <span className="m-res-cell">
      {back === 'waiting' ? (
        <span className="m-res is-sent-back">
          <CornerUpLeft size={12} strokeWidth={2.4} />
          差し戻し中
        </span>
      ) : (
        <span className={`m-res is-${st}`}>
          {STATE_ICON[st]}
          {RUN_STATE_LABEL[st]}
        </span>
      )}
      {back === 'fixed'
        ? <span className="m-res-at is-fixed">直し済み</span>
        : s.completed_at && st !== 'cancel' && <span className="m-res-at num">{s.completed_at}</span>}
    </span>
  )
}

function RunRow({ s, onOpen }: { s: Schedule; onOpen?: () => void }) {
  const st = runState(s)
  const time = (s.target_time || '').trim()
  return (
    <div
      className={`m-cell m-run${onOpen ? ' is-tap' : ''}${st === 'cancel' ? ' is-cancel' : ''}`}
      onClick={onOpen}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
    >
      <span className={`m-run-time${/\d/.test(time || '') ? ' num' : ''}`}>{time && time !== '指定なし' ? time : '—'}</span>
      <span className="m-run-main">
        <span className="m-run-prop">
          {s.property_name || '（物件名なし）'}
          {isAddedSchedule(s) && <span className="m-kind is-added">追加</span>}
        </span>
        <span className="m-run-sub">
          {isLrtSchedule(s) && <span className="m-kind is-lrt">LRT</span>}
          {s.work_type && <span className={`m-kind ${kindTone(s.work_type)}`}>{s.work_type}</span>}
          <span className="m-run-desc">{s.description || s.unit_number || ''}</span>
        </span>
      </span>
      <ResultCell s={s} />
    </div>
  )
}

function PersonRow({ p, onOpen }: { p: PersonDay; onOpen?: () => void }) {
  const w = (n: number) => `${p.total ? (n / p.total) * 100 : 0}%`
  const sub = [p.areas.slice(0, 2).join('・'), p.transport].filter(Boolean).join('・')
  return (
    <div className={`m-cell m-person${onOpen ? ' is-tap' : ''}`} onClick={onOpen} role={onOpen ? 'button' : undefined} tabIndex={onOpen ? 0 : undefined}>
      <Avatar name={p.name} staff={p.staff} />
      <span className="m-pname">
        {p.name}
        {sub && <small>{sub}</small>}
      </span>
      <span className="m-pcount">
        <span className="num">
          {p.total - p.left}/{p.total}
        </span>
        <small>済み</small>
      </span>
      <span className="m-bar" aria-hidden>
        <i style={{ width: w(p.done), background: 'var(--m-green)' }} />
        <i style={{ width: w(p.ng), background: 'var(--m-red)' }} />
        <i style={{ width: w(p.cancel), background: 'var(--m-gray)' }} />
      </span>
      {onOpen ? <ChevronRight className="m-chev" size={14} /> : <span />}
    </div>
  )
}

/** 大きな見出しのあるページ。中身を流すと、上の小さな見出しに変わり上端がぼける */
function Page({
  title,
  topLeft,
  topRight,
  className = '',
  onScrollY,
  children,
  bodyRef,
}: {
  title: ReactNode
  topLeft?: ReactNode
  topRight?: ReactNode
  className?: string
  onScrollY?: (y: number) => void
  children: ReactNode
  bodyRef?: React.Ref<HTMLDivElement>
}) {
  const [scrolled, setScrolled] = useState(false)
  return (
    <div className={`m-page${scrolled ? ' is-scrolled' : ''} ${className}`}>
      {/* 上端のぼかしの帯は、流している間だけ置く（visibility で隠しても iPhone では上がぼやけて見えたので、要素ごと出さない。2026-12-22 上田さん「上がぼやけているの直っていない」） */}
      {scrolled && <div className="m-edge" />}
      <div className="m-top">
        <div className="m-top-side">{topLeft}</div>
        <div className="m-top-mid">{title}</div>
        <div className="m-top-side is-right">{topRight}</div>
      </div>
      <div
        className="m-scroller"
        ref={bodyRef}
        onScroll={e => {
          const y = e.currentTarget.scrollTop
          setScrolled(y > 36)
          onScrollY?.(y)
        }}
      >
        {children}
      </div>
    </div>
  )
}

/** ガラスのメニュー（絞り込み・人の選び方・その他） */
function GlassMenu<K extends string | number>({
  open,
  onClose,
  items,
  value,
  style,
}: {
  open: boolean
  onClose: () => void
  items: { key: K; label: ReactNode; count?: number; icon?: ReactNode; onPick?: () => void }[]
  value?: K
  style?: React.CSSProperties
}) {
  if (!open) return null
  return (
    <>
      <div className="m-menu-scrim" onClick={onClose} />
      <div className="m-menu m-glass" style={style} role="menu">
        {items.map(it => (
          <button
            key={String(it.key)}
            type="button"
            role="menuitem"
            className={value === it.key ? 'is-on' : ''}
            onClick={() => {
              it.onPick?.()
              onClose()
            }}
          >
            <span className="m-menu-ck">{it.icon ?? (value === it.key ? <Check size={16} /> : null)}</span>
            <span className="m-menu-label">{it.label}</span>
            <span className="m-menu-cnt num">{it.count ?? ''}</span>
          </button>
        ))}
      </div>
    </>
  )
}

function TabBar<K extends string>({
  tabs,
  value,
  onChange,
  mini,
}: {
  tabs: { key: K; label: string; icon: ReactNode }[]
  value: K
  onChange: (k: K) => void
  mini: boolean
}) {
  const ref = useRef<HTMLElement>(null)
  const index = Math.max(0, tabs.findIndex(t => t.key === value))
  useLiquidTabbar(ref, tabs.length, index, i => onChange(tabs[i].key))
  return (
    <nav
      ref={ref}
      className={`m-tabbar m-glass${mini ? ' is-mini' : ''}`}
      style={{ '--n': tabs.length } as React.CSSProperties}
      aria-label="画面の切り替え"
    >
      {/* 止まっている間の枠（タブの下）と、動いている間の水のしずく（タブの上）。どちらも useLiquidTabbar が動かす。
          しずくの中はレンズ: 真ん中（is-core）は写しを拡大して透明なまま大きく映し、外の輪ほど（is-mid → is-edge → is-rim）
          写しを縮めて外側の絵を回り込ませ、外へ向かって伸びるように色をにじませる（iOS のリキッドグラスの屈折）。
          輪どうしは重ねない（重ねると写しが二重の残像に見える）。にじむ向きを左右で外向きにするため、
          外の 2 つの輪は左半分（is-l）と右半分（is-r）に分ける */}
      <div className="m-lens" />
      <div className="m-water" aria-hidden="true">
        <div className="m-lens-view">
          {(['is-core', 'is-mid', 'is-edge is-l', 'is-edge is-r', 'is-rim is-l', 'is-rim is-r'] as const).map(band => (
            <div key={band} className={`m-lens-band ${band}`}>
              <div className="m-lens-row">
                {tabs.map(t => (
                  <div key={t.key} className="m-ghost">
                    {t.icon}
                    <span>{t.label}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      {tabs.map(t => (
        <button key={t.key} type="button" className="m-tab" aria-selected={t.key === value} title={t.label}>
          {t.icon}
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  )
}

const FILTERS = [
  { key: 'all', label: '全員' },
  { key: 'left', label: '残りがある人' },
  { key: 'wip', label: '作業中の人' },
  { key: 'ng', label: 'NG・キャンセルがある人' },
] as const
type FilterKey = (typeof FILTERS)[number]['key']
const passes = (p: PersonDay, f: FilterKey): boolean =>
  f === 'all' || (f === 'left' && p.left > 0) || (f === 'wip' && p.wip > 0) || (f === 'ng' && p.ng + p.cancel > 0)

export function MobileShell(props: Props) {
  const {
    role, branch, onSwitchBranch, date, onDateChange, daySchedules, monthSchedules, allSchedules, staff, profiles, currentStaffId,
    notifications, unread, onMarkAllRead, onUpdateResult, onAdminCheck, onSendBack, onOpenAdd, onOpenAsk, onOpenSchedule, closedFor,
    onRefresh, onLogout, push, userName, userAvatar, sandbox, onToggleSandbox, mapView, feView,
  } = props
  // 予定管理者・開発者でも、自分のスタッフの行があれば現地対応者の画面（FE画面）で使える（この端末に残す）
  const canActAsField = role !== 'staff' && role !== 'viewer' && currentStaffId != null
  const [asField, setAsField] = useState(() => {
    try {
      return localStorage.getItem(AS_FIELD_KEY) === '1'
    } catch {
      return false
    }
  })
  const toggleAsField = () => {
    const next = !asField
    setAsField(next)
    try {
      localStorage.setItem(AS_FIELD_KEY, next ? '1' : '0')
    } catch {
      // 保存できなくても画面は切り替える
    }
  }
  const isWorker = role === 'staff' || (canActAsField && asField)
  // 確認のポップ（ConfirmDialog）は body の直下に出るので、スマホの画面の間は body に印を付けてガラスの見た目にする
  useEffect(() => {
    document.body.classList.add('is-m-shell')
    return () => document.body.classList.remove('is-m-shell')
  }, [])
  const canEdit = canManageSchedules(role)
  const [mgrTab, setMgrTab] = useState<MgrTab>('today')
  const [feTab, setFeTab] = useState<FeTab>('mine')
  const [mini, setMini] = useState(false)
  const lastY = useRef(0)
  const onScrollY = (y: number) => {
    if (y > lastY.current + 6 && y > 60) setMini(true)
    else if (y < lastY.current - 6 || y < 30) setMini(false)
    lastY.current = y
  }
  const switchMgr = (t: MgrTab) => {
    setMgrTab(t)
    setMini(false)
    lastY.current = 0
  }
  const switchFe = (t: FeTab) => {
    setFeTab(t)
    setMini(false)
    lastY.current = 0
  }

  const [menuOpen, setMenuOpen] = useState<'filter' | 'more' | 'who' | null>(null)
  const [filter, setFilter] = useState<FilterKey>('all')
  const [personKey, setPersonKey] = useState<string | null>(null)
  const [sheetId, setSheetId] = useState<string | null>(null)
  const [confirm, confirmElement, ask] = useConfirm()

  // 差し戻しのスマホの通知を入れる・止める（メニュー）
  const switchPush = async (p: PushControl) => {
    const notice = (title: string, body?: ReactNode) => confirm({ title, body, confirmLabel: '閉じる', noticeOnly: true })
    if (p.busy) return
    if (p.state === 'needs-home') return void notice('ホーム画面に置くと届きます', <PushHomeSteps />)
    try {
      if (p.state === 'on') {
        await p.stop()
        return
      }
      const next = p.state === 'denied' ? 'denied' : await p.start()
      if (next === 'denied') void notice('通知が止められています', 'スマホの設定で Waypoint の通知を許可してから、もう一度押してください。')
    } catch (e) {
      void notice('通知を変えられませんでした', e instanceof Error ? e.message : undefined)
    }
  }
  // 通知を押して戻ってきたら、「今日」を開いて読み直す
  const openToday = useRef(() => {})
  useEffect(() => {
    openToday.current = () => {
      switchFe('mine')
      onRefresh()
    }
  })
  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    const onMessage = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type === 'fsm-open-today') openToday.current()
    }
    sw.addEventListener('message', onMessage)
    return () => sw.removeEventListener('message', onMessage)
  }, [])

  // ---- その日 ----
  const today = todayJst()
  const onDay = useMemo(() => daySchedules.filter(s => s.date === date), [daySchedules, date])
  const people = useMemo(() => peopleOfDay(onDay, staff), [onDay, staff])
  const stats = dayStats(people)
  const offs = leaveGroupsOf(onDay, staff, profiles)
  const notices = dayNoticesOf(onDay, s => {
    const st = staff.find(x => x.id === s.staff_id)
    return getShortName(st ? st.name : s.staff_name || '')
  })
  const shown = people.filter(p => passes(p, filter))
  const person = people.find(p => p.key === personKey) ?? null

  const allById = useMemo(() => {
    const m = new Map<string, Schedule>()
    for (const s of [...monthSchedules, ...daySchedules]) m.set(String(s.id), s)
    return m
  }, [monthSchedules, daySchedules])
  const sheetSchedule = sheetId ? allById.get(sheetId) ?? null : null

  const dateLabel = (
    <>
      <span className="num">{mdLabel(date)}</span>（{weekdayJa(date)}）
    </>
  )

  const branchBtn = canEdit || role === 'viewer' || role === 'developer' ? (
    <button
      type="button"
      className="m-gbtn m-glass"
      title={`拠点を切り替える（今は${branch === 'tokyo' ? '東京' : '大阪'}）`}
      onClick={() => onSwitchBranch(branch === 'tokyo' ? 'osaka' : 'tokyo')}
    >
      {BRANCH_SHORT[branch]}
    </button>
  ) : null

  const sandboxPill = sandbox ? (
    <span className="m-sandbox-pill" title="お試しモード中（本番のデータには書きません）">
      <FlaskConical size={13} />
      お試し中
    </span>
  ) : null

  const moreBtn = (
    <button type="button" className="m-gbtn m-glass" title="その他" onClick={() => setMenuOpen('more')}>
      <Avatar name={userName || '？'} src={userAvatar} size={30} />
    </button>
  )
  const moreMenu = (
    <GlassMenu
      open={menuOpen === 'more'}
      onClose={() => setMenuOpen(null)}
      style={{ top: 'calc(var(--m-top) + 52px)', right: 14 }}
      items={[
        { key: 'name', label: userName || 'ログイン中', icon: <span /> },
        ...(onOpenAsk ? [{ key: 'ask', label: 'AIに頼む', icon: <Sparkles size={16} />, onPick: onOpenAsk }] : []),
        { key: 'refresh', label: 'データを更新', icon: <RefreshCw size={16} />, onPick: onRefresh },
        ...(canActAsField
          ? [{ key: 'asField', label: asField ? '予定管理の画面に戻る' : '現地対応者の画面にする', icon: <HardHat size={16} />, onPick: toggleAsField }]
          : []),
        ...(push?.available
          ? [{ key: 'push', label: push.state === 'on' ? '通知を止める' : '通知を受け取る', icon: push.state === 'on' ? <BellOff size={16} /> : <Bell size={16} />, onPick: () => void switchPush(push) }]
          : []),
        { key: 'sandbox', label: sandbox ? 'お試しモードを終える' : 'お試しモードを始める', icon: <FlaskConical size={16} />, onPick: onToggleSandbox },
        { key: 'logout', label: 'ログアウト', icon: <LogOut size={16} />, onPick: onLogout },
      ]}
    />
  )

  // ---- 便のシート ----
  const [pick, setPick] = useState<ResultChoice | null>(null)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const openSheet = (s: Schedule) => {
    setPick(null)
    setReason('')
    setSheetId(String(s.id))
  }
  const closeSheet = () => setSheetId(null)
  const sheetReadOnly = (s: Schedule): string | null => {
    if (!canEdit) return role === 'viewer' ? '閲覧者の権限では結果を変えられません' : null
    if (String(s.id).startsWith('lrt:')) return 'LRT の予定は LRT で変更してください'
    if (closedFor(s)) return '完了確定した日の予定です（確定を取り消すと変えられます）'
    return null
  }
  const decide = async () => {
    const s = sheetSchedule
    if (!s || pick === null || saving) return
    if (pick === 'キャンセル' && !reason.trim()) return
    const opts = resultConfirmOptions(s, pick, true)
    if (!(await confirm({ ...opts, input: undefined }))) return
    setSaving(true)
    try {
      const c = resultChange(s, pick, nowHmJst())
      const notes = pick === 'キャンセル' ? appendCancelReason(s.notes, reason) : undefined
      await onUpdateResult(s.id, c.result, c.startedAt, c.completedAt, undefined, c.status, notes)
      // 管理者が自分で完了・NG にしたときは、そのまま確認済みにする（表の結果のボタンと同じ）
      if (onAdminCheck && (pick === '完了' || pick === 'NG')) await onAdminCheck(s.id, true).catch(() => {})
      closeSheet()
    } catch {
      // 失敗は App 側でアラートを出す
    } finally {
      setSaving(false)
    }
  }

  // 確認する・差し戻す（予定管理者。完了・NG の予定だけ）
  const checkFromSheet = async (s: Schedule) => {
    if (!onAdminCheck || saving) return
    setSaving(true)
    try { await onAdminCheck(s.id, true) } finally { setSaving(false) }
  }
  const sendBackFromSheet = async (s: Schedule) => {
    if (!onSendBack || saving) return
    const comment = await ask(sendBackOptions(s))
    if (!comment) return
    setSaving(true)
    try { await onSendBack(s.id, comment) } finally { setSaving(false) }
  }

  const sheet = sheetSchedule && (() => {
    const s = sheetSchedule
    const ro = sheetReadOnly(s)
    const st = runState(s)
    const who = staff.find(x => x.id === s.staff_id)
    const back = sendBackState(s)
    const showCheck = !ro && !!onAdminCheck && (needsAdminCheck(s, todayJst()) || back !== null)
    const showSendBack = !ro && !!onSendBack && canSendBack(s)
    const ok = pick !== null && (pick !== 'キャンセル' || reason.trim() !== '')
    return (
      <>
        <div className="m-scrim" onClick={closeSheet} />
        <div className="m-sheet" role="dialog" aria-label={s.property_name || '予定'}>
          <div className="m-grabber" />
          <div className="m-sheet-top">
            <button type="button" className="m-gbtn m-glass" title="閉じる" onClick={closeSheet}>
              <X size={19} />
            </button>
            <div className="m-sheet-title">{s.property_name || '予定'}</div>
            {!ro && canEdit ? (
              <button type="button" className="m-gbtn m-glass is-tinted" title="決める" disabled={!ok || saving} onClick={() => void decide()}>
                <Check size={19} strokeWidth={2.6} />
              </button>
            ) : (
              <span />
            )}
          </div>
          <div className="m-sheet-body">
            <div className="m-sheet-badges">
              {s.work_type && <span className={`m-kind ${kindTone(s.work_type)}`}>{s.work_type}</span>}
              <ResultCell s={s} />
            </div>
            <div className="m-group">
              <div className="m-cell m-kv"><span className="k">対応者</span><span className="v">{who ? getShortName(who.name) : s.staff_name || '—'}{s.co_worker ? `（同行：${s.co_worker}）` : ''}</span></div>
              <div className="m-cell m-kv"><span className="k">時間</span><span className={`v${/\d/.test(s.target_time || '') ? ' num' : ''}`}>{(s.target_time || '').trim() || '指定なし'}</span></div>
              {s.unit_number && <div className="m-cell m-kv"><span className="k">号機</span><span className="v num">{s.unit_number}</span></div>}
              {s.description && <div className="m-cell m-kv"><span className="k">作業内容</span><span className="v">{s.description}</span></div>}
              {s.notes && <div className="m-cell m-kv"><span className="k">備考</span><span className="v">{s.notes}</span></div>}
              {(s.started_at || s.completed_at) && (
                <div className="m-cell m-kv"><span className="k">時刻</span><span className="v num">{s.started_at || '—'} 〜 {s.completed_at || '—'}</span></div>
              )}
            </div>
            {back && (
              <div className="m-group m-sendback">
                <SendBackNote s={s} />
              </div>
            )}
            {(showCheck || showSendBack) && (
              <>
                <div className="m-sec-h"><span>管理者の確認</span></div>
                <div className={`m-choices${showCheck && showSendBack ? ' is-2' : ' is-1'}`}>
                  {showCheck && (
                    <button type="button" className="m-choice m-glass is-check" disabled={saving} onClick={() => void checkFromSheet(s)}>
                      <UserCheck size={16} />
                      確認する
                    </button>
                  )}
                  {showSendBack && (
                    <button type="button" className="m-choice m-glass is-sent-back" disabled={saving} onClick={() => void sendBackFromSheet(s)}>
                      <CornerUpLeft size={16} />
                      差し戻す
                    </button>
                  )}
                </div>
              </>
            )}
            {ro ? (
              <p className="m-sheet-note">{ro}</p>
            ) : canEdit ? (
              <>
                <div className="m-sec-h"><span>結果を入れる</span></div>
                <div className="m-choices">
                  {(['完了', 'NG', 'キャンセル'] as const).map(c => (
                    <button
                      key={c}
                      type="button"
                      className={`m-choice m-glass is-${c === '完了' ? 'done' : c === 'NG' ? 'ng' : 'cancel'}${pick === c ? ' is-picked' : ''}`}
                      onClick={() => setPick(c)}
                    >
                      {c === '完了' ? <Check size={16} strokeWidth={2.6} /> : c === 'NG' ? <X size={16} strokeWidth={2.6} /> : <Ban size={16} />}
                      {c}
                    </button>
                  ))}
                </div>
                {st !== 'todo' && st !== 'wip' && (
                  <button type="button" className={`m-back-todo${pick === '' ? ' is-picked' : ''}`} onClick={() => setPick('')}>
                    未対応に戻す
                  </button>
                )}
                {pick === 'キャンセル' && (
                  <>
                    <div className="m-sec-h"><span>キャンセルの事由（必須・備考に入ります）</span></div>
                    <div className="m-group">
                      <textarea
                        className="m-reason"
                        value={reason}
                        placeholder="例：先方都合で 12/23 に変更"
                        onChange={e => setReason(e.target.value)}
                      />
                    </div>
                    {!reason.trim() && <p className="m-hint">事由を書かないと ✓ は押せません</p>}
                  </>
                )}
              </>
            ) : null}
            <button type="button" className="m-gcap m-glass m-sheet-open" onClick={() => { closeSheet(); onOpenSchedule(s) }}>
              <SquarePen size={15} />
              {canEdit && !ro ? '予定を開いて直す' : '予定の詳細を開く'}
            </button>
          </div>
        </div>
      </>
    )
  })()

  // ---- 月間 ----
  const [ym, setYm] = useState(date.slice(0, 7))
  const [monthMode, setMonthMode] = useState<'cal' | 'person'>('cal')
  const [selDay, setSelDay] = useState(date)
  const [whoId, setWhoId] = useState<number | null>(null)
  const counts = useMemo(() => monthDayCounts(monthSchedules, ym), [monthSchedules, ym])
  const days = monthDays(ym)
  const holidays = useMemo(() => getHolidaySet(days[0], days[days.length - 1]), [days])
  const dayTone = (d: string) => (weekdayOf(d) === 0 || holidays.has(d) ? 'is-sun' : weekdayOf(d) === 6 ? 'is-sat' : '')
  const selPeople = useMemo(() => peopleOfDay(monthSchedules.filter(s => s.date === selDay), staff), [monthSchedules, selDay, staff])
  const selOffs = leaveGroupsOf(monthSchedules.filter(s => s.date === selDay), staff, profiles)
  const selOffCount = selOffs.reduce((a, g) => a + g.people.length, 0)
  const fieldStaff = staff.filter(s => s.is_active !== 0)
  const who = fieldStaff.find(s => s.id === whoId) ?? fieldStaff[0]
  const whoMonth = who ? personMonth(monthSchedules, staff, who, ym) : new Map<string, ReturnType<typeof personMonth> extends Map<string, infer V> ? V : never>()
  const jumpToPerson = (d: string, key: string) => {
    onDateChange(d)
    setPersonKey(key)
    switchMgr('today')
  }

  // ---- 通知を押したら、その予定のシートを開く ----
  const openNotice = (n: ProgressNotice) => {
    // 完了確定していない日の知らせは、その日の今日の画面へ（確定はPCの表で行う）
    if (n.kind === 'dayclose') {
      if (n.date) onDateChange(n.date)
      switchMgr('today')
      return
    }
    const s = allById.get(String(n.scheduleId))
    if (!s) return
    if (s.date) onDateChange(s.date)
    const st = staff.find(x => x.id === s.staff_id)
    setPersonKey(st ? `id:${st.id}` : null)
    switchMgr('today')
    openSheet(s)
  }

  // ---- 現地対応者 ----
  const myLater = useMemo(() => {
    const mine = allSchedules.filter(s => s.staff_id === currentStaffId && s.date > today && s.date <= addDays(today, 14))
    const byDate = new Map<string, Schedule[]>()
    for (const s of mine) {
      const list = byDate.get(s.date) ?? []
      list.push(s)
      byDate.set(s.date, list)
    }
    return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [allSchedules, currentStaffId, today])

  // ================= 描く =================
  if (isWorker) {
    const todayPeople = peopleOfDay(daySchedules.filter(s => s.date === today), staff)
    return (
      <div className="m-shell">
        {/* 画面の上の端（時刻の帯）を塗る固定の帯。iOS 26 の Safari は、上の端に固定のヘッダーが無いと
            時刻の帯の下の中身を自動でぼかす（スクロールエッジ効果）。この画面は全体が 1 枚の固定の枠で
            ヘッダーと見なされず、上の行のボタンの文字がにじんでいた（2026-12-22 上田さん「ぼやけてる」） */}
        <div className="m-statusbar" aria-hidden="true" />
        {feTab === 'mine' && (
          <Page title="今日" topLeft={sandboxPill} topRight={moreBtn} onScrollY={onScrollY}>
            <h1 className="m-lt">今日</h1>
            <div className="m-lt-sub"><span className="num">{mdLabel(today)}</span>（{weekdayJa(today)}）</div>
            <div className="m-fe-wrap dark-theme">{feView}</div>
          </Page>
        )}
        {feTab === 'later' && (
          <Page title="明日以降" topLeft={sandboxPill} topRight={moreBtn} onScrollY={onScrollY}>
            <h1 className="m-lt">明日以降</h1>
            <div className="m-lt-sub">自分の予定（2 週間先まで）</div>
            {myLater.length === 0 && <div className="m-empty">予定はまだありません</div>}
            {myLater.map(([d, list]) => {
              const off = list.some(s => (s.work_type || '').trim() === '休暇')
              const runs = orderRuns(list.filter(isFieldRun))
              return (
                <section key={d}>
                  <div className="m-sec-h"><span><span className="num">{mdLabel(d)}</span>（{weekdayJa(d)}）</span><span className="num">{runs.length ? `${runs.length} 件` : ''}</span></div>
                  <div className="m-group">
                    {off && <div className="m-cell"><span className="m-off">公休</span></div>}
                    {runs.map(s => <RunRow key={String(s.id)} s={s} onOpen={() => onOpenSchedule(s)} />)}
                  </div>
                </section>
              )
            })}
          </Page>
        )}
        {feTab === 'everyone' && (
          <Page title="みんな" topLeft={sandboxPill} topRight={moreBtn} onScrollY={onScrollY}>
            <h1 className="m-lt">みんな</h1>
            <div className="m-lt-sub"><span className="num">{mdLabel(today)}</span>（{weekdayJa(today)}）の全員・見るだけ</div>
            <div className="m-group">
              {todayPeople.map(p => <PersonRow key={p.key} p={p} />)}
              {todayPeople.length === 0 && <div className="m-empty">今日の予定はありません</div>}
            </div>
          </Page>
        )}
        {moreMenu}
        <TabBar
          tabs={[
            { key: 'mine', label: '今日', icon: <ListChecks size={22} /> },
            { key: 'later', label: '明日以降', icon: <CalendarDays size={22} /> },
            { key: 'everyone', label: 'みんな', icon: <Users size={22} /> },
          ]}
          value={feTab}
          onChange={switchFe}
          mini={mini}
        />
        {confirmElement}
      </div>
    )
  }

  const tabs: { key: MgrTab; label: string; icon: ReactNode }[] = [
    { key: 'today', label: '今日', icon: <ClipboardList size={22} /> },
    { key: 'month', label: '月間', icon: <CalendarDays size={22} /> },
    { key: 'map', label: '地図', icon: <MapPin size={22} /> },
    ...(canEdit ? [{ key: 'noti' as const, label: '通知', icon: <Bell size={22} /> }] : []),
  ]

  return (
    <div className="m-shell">
      {/* 画面の上の端（時刻の帯）を塗る固定の帯。iOS 26 の Safari は、上の端に固定のヘッダーが無いと
          時刻の帯の下の中身を自動でぼかす（スクロールエッジ効果）。この画面は全体が 1 枚の固定の枠で
          ヘッダーと見なされず、上の行のボタンの文字がにじんでいた（2026-12-22 上田さん「ぼやけてる」） */}
      <div className="m-statusbar" aria-hidden="true" />
      {mgrTab === 'today' && (
        <div className="m-stack">
          <Page
            className={person ? 'is-under' : ''}
            title={dateLabel}
            topLeft={<>{branchBtn}{sandboxPill}</>}
            topRight={
              <>
                <button type="button" className="m-gbtn m-glass" title="絞り込み" onClick={() => setMenuOpen('filter')}>
                  <SlidersHorizontal size={18} />
                </button>
                {canEdit && onOpenAdd && (
                  <button type="button" className="m-gbtn m-glass" title="予定を追加" onClick={onOpenAdd}>
                    <Plus size={20} strokeWidth={2.4} />
                  </button>
                )}
                {moreBtn}
              </>
            }
            onScrollY={onScrollY}
          >
            <h1 className="m-lt">{date === today ? '今日' : dateLabel}</h1>
            <div className="m-date-row">
              <button type="button" className="m-gbtn m-glass" title="前の日" onClick={() => onDateChange(addDays(date, -1))}>
                <ChevronLeft size={19} />
              </button>
              <DatePicker
                value={date}
                onChange={v => v && onDateChange(v)}
                noClear
                title="日付を選ぶ"
                triggerClassName="m-date-mid"
                trigger={dateLabel}
              />
              <button type="button" className="m-gbtn m-glass" title="次の日" onClick={() => onDateChange(addDays(date, 1))}>
                <ChevronRight size={19} />
              </button>
            </div>
            {offs.map(g => (
              <div key={g.key} className="m-lt-sub is-center">公休（{g.label}）：{g.people.map(p => p.name).join('・')}</div>
            ))}
            <div className="m-group m-stats">
              <div className="m-stat"><div className="v num">{stats.total}</div><div className="l">予定</div></div>
              <div className="m-stat"><div className="v num" style={{ color: 'var(--m-green)' }}>{stats.done}</div><div className="l">完了</div></div>
              <div className="m-stat"><div className="v num" style={{ color: 'var(--m-red)' }}>{stats.ng}</div><div className="l">NG</div></div>
              <div className="m-stat"><div className="v num" style={{ color: 'var(--m-orange)' }}>{stats.left}</div><div className="l">残り</div></div>
            </div>
            {notices.length > 0 && (
              <div className="m-group m-notice-group">
                <div className="m-notice">
                  <AlertTriangle size={18} />
                  <span>全体事項：{notices.map(n => n.text).join('・')}</span>
                </div>
              </div>
            )}
            <div className="m-sec-h">
              <span>{FILTERS.find(f => f.key === filter)?.label}</span>
              <span className="num">{shown.length} 人</span>
            </div>
            <div className="m-group">
              {shown.map(p => <PersonRow key={p.key} p={p} onOpen={() => setPersonKey(p.key)} />)}
              {shown.length === 0 && <div className="m-empty">{people.length ? '当てはまる人はいません' : 'この日の予定はありません'}</div>}
            </div>
          </Page>
          <GlassMenu
            open={menuOpen === 'filter'}
            onClose={() => setMenuOpen(null)}
            value={filter}
            style={{ top: 'calc(var(--m-top) + 52px)', right: 66 }}
            items={FILTERS.map(f => ({ key: f.key, label: f.label, count: people.filter(p => passes(p, f.key)).length, onPick: () => setFilter(f.key) }))}
          />
          <Page
            className={`is-push${person ? '' : ' is-away'}`}
            title={person?.name ?? ''}
            topLeft={
              <button type="button" className="m-gbtn m-glass" title="戻る" onClick={() => setPersonKey(null)}>
                <ChevronLeft size={21} strokeWidth={2.4} />
              </button>
            }
            onScrollY={onScrollY}
          >
            {person && (
              <>
                <h1 className="m-lt">{person.name}</h1>
                <div className="m-lt-sub">
                  {[person.areas.join('・'), person.transport].filter(Boolean).join('・')}
                  {person.areas.length || person.transport ? '・' : ''}
                  <span className="num">{mdLabel(date)}</span> の <span className="num">{person.total}</span> 件のうち <span className="num">{person.total - person.left}</span> 件済み
                </div>
                <div className="m-group">
                  {person.runs.map(s => <RunRow key={String(s.id)} s={s} onOpen={() => openSheet(s)} />)}
                </div>
              </>
            )}
          </Page>
        </div>
      )}

      {mgrTab === 'month' && (
        <Page
          title={<><span className="num">{Number(ym.slice(5, 7))}</span>月</>}
          topLeft={<>{branchBtn}{sandboxPill}</>}
          topRight={
            <>
              <button type="button" className="m-gbtn m-glass" title="前の月" onClick={() => setYm(addMonths(ym, -1))}>
                <ChevronLeft size={19} />
              </button>
              <button type="button" className="m-gbtn m-glass" title="次の月" onClick={() => setYm(addMonths(ym, 1))}>
                <ChevronRight size={19} />
              </button>
            </>
          }
          onScrollY={onScrollY}
        >
          <h1 className="m-lt"><span className="num">{Number(ym.slice(5, 7))}</span>月</h1>
          <div className="m-lt-sub"><span className="num">{ym.slice(0, 4)}</span>年・{branch === 'tokyo' ? '東京' : '大阪'}・見るだけ</div>
          <div className="m-seg" style={{ '--n': 2, '--i': monthMode === 'cal' ? 0 : 1 } as React.CSSProperties}>
            <div className="m-seg-knob m-glass" />
            <button type="button" className={monthMode === 'cal' ? 'is-on' : ''} onClick={() => setMonthMode('cal')}>日ごと</button>
            <button type="button" className={monthMode === 'person' ? 'is-on' : ''} onClick={() => setMonthMode('person')}>人ごと</button>
          </div>
          {monthMode === 'cal' ? (
            <>
              <div className="m-group">
                <div className="m-cal">
                  {['日', '月', '火', '水', '木', '金', '土'].map((w, i) => (
                    <div key={w} className={`m-dow${i === 0 ? ' is-sun' : i === 6 ? ' is-sat' : ''}`}>{w}</div>
                  ))}
                  {Array.from({ length: weekdayOf(days[0]) }, (_, i) => <span key={`e${i}`} />)}
                  {days.map(d => {
                    const c = counts.get(d)
                    return (
                      <button
                        key={d}
                        type="button"
                        className={`m-day${d === today ? ' is-today' : ''}${d === selDay ? ' is-sel' : ''}`}
                        title={`${mdLabel(d)} の予定`}
                        onClick={() => setSelDay(d)}
                      >
                        <span className={`m-dnum num ${dayTone(d)}`}>{Number(d.slice(8, 10))}</span>
                        <span className="m-dcnt"><span className="num">{c?.runs ?? 0}</span>件</span>
                      </button>
                    )
                  })}
                </div>
              </div>
              <div className="m-sec-h">
                <span><span className="num">{mdLabel(selDay)}</span>（{weekdayJa(selDay)}）</span>
                <span>予定 <span className="num">{selPeople.reduce((a, p) => a + p.total, 0)}</span> 件・公休 <span className="num">{selOffCount}</span> 人</span>
              </div>
              <div className="m-group">
                {selPeople.map(p => <PersonRow key={p.key} p={p} onOpen={() => jumpToPerson(selDay, p.key)} />)}
                {selOffs.map(g => (
                  <div key={g.key} className="m-cell m-offs"><span className="m-off">公休（{g.label}）</span><span>{g.people.map(p => p.name).join('・')}</span></div>
                ))}
                {selPeople.length === 0 && selOffs.length === 0 && <div className="m-empty">この日の予定はありません</div>}
              </div>
            </>
          ) : (
            <>
              <button type="button" className="m-gcap m-glass m-who-btn" onClick={() => setMenuOpen('who')}>
                <span>{who ? `${getShortName(who.name)} さんの ${Number(ym.slice(5, 7))} 月` : '人を選ぶ'}</span>
                <ChevronDown size={16} />
              </button>
              <div className="m-group m-pm-list">
                {who && days.map(d => {
                  const x = whoMonth.get(d)
                  return (
                    <div key={d} className={`m-cell m-pm${d === today ? ' is-today' : ''}`}>
                      <span className="m-pm-date"><b className={`num ${dayTone(d)}`}>{Number(d.slice(8, 10))}</b>{weekdayJa(d)}</span>
                      <span className="m-pm-what">{x?.off ? <span className="m-off">公休</span> : x?.areas.join('・') || ''}</span>
                      <span className="m-pm-n num">{x && !x.off && x.runs ? `${x.runs}件` : ''}</span>
                    </div>
                  )
                })}
              </div>
              <GlassMenu
                open={menuOpen === 'who'}
                onClose={() => setMenuOpen(null)}
                value={who?.id}
                style={{ top: 'calc(var(--m-top) + 52px)', left: 14, right: 14, maxHeight: '60%', overflowY: 'auto' }}
                items={fieldStaff.map(s => ({ key: s.id, label: getShortName(s.name), onPick: () => setWhoId(s.id) }))}
              />
            </>
          )}
        </Page>
      )}

      {mgrTab === 'map' && (
        <div className="m-page is-map">
          <div className="m-top">
            <div className="m-top-side">{branchBtn}{sandboxPill}</div>
            {/* 日付は見出しを押して選ぶ（地図の下の日付の行はやめた。2026-12-22 上田さん「MAPはもっとシンプルに」） */}
            <div className="m-top-mid is-shown is-date">
              <DatePicker
                value={date}
                onChange={v => v && onDateChange(v)}
                noClear
                title="日付を選ぶ"
                triggerClassName="m-map-date"
                trigger={<>{dateLabel}<ChevronDown size={14} aria-hidden /></>}
              />
            </div>
            <div className="m-top-side is-right">{moreBtn}</div>
          </div>
          <div className="m-map-wrap dark-theme">{mapView}</div>
        </div>
      )}

      {mgrTab === 'noti' && (
        <Page title="通知" topLeft={sandboxPill} topRight={moreBtn} onScrollY={onScrollY}>
          <h1 className="m-lt">通知</h1>
          {/* 未読があるときだけ件数と「すべて既読にする」を出す（無いときは下の「通知はまだありません」と重なるので出さない） */}
          {unread > 0 ? (
            <div className="m-lt-sub">
              <span className="num">{unread}</span> 件の未読
              <button type="button" className="m-link" onClick={onMarkAllRead}>すべて既読にする</button>
            </div>
          ) : (
            <div className="m-lt-gap" />
          )}
          <div className="m-group">
            {notifications.map(n => (
              <div key={n.id} className="m-cell m-noti is-tap" role="button" tabIndex={0} onClick={() => openNotice(n)}>
                <i className={`m-noti-dot is-${n.kind}`} />
                <span>
                  {n.kind === 'dayclose'
                    ? noticeText(n)
                    : n.kind === 'unassigned'
                    ? `「${n.propertyName}」の担当がまだ決まっていません${n.minutes ? `（${n.minutes} 分）` : ''}`
                    : n.kind === 'fixed'
                    ? `${n.staffName}さんが「${n.propertyName}」の差し戻しを直しました`
                    : `${n.staffName}さんが「${n.propertyName}」を${n.kind === 'start' ? '開始' : '完了'}しました`}
                </span>
                <span className="m-noti-t num">{n.at}</span>
              </div>
            ))}
            {notifications.length === 0 && <div className="m-empty">通知はまだありません</div>}
          </div>
        </Page>
      )}

      {moreMenu}
      <TabBar tabs={tabs} value={mgrTab} onChange={switchMgr} mini={mini} />
      {sheet}
      {confirmElement}
    </div>
  )
}
