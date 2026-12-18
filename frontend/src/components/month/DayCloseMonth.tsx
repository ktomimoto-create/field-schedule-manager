import { useMemo, useState } from 'react'
import { CalendarCheck, ChevronLeft, ChevronRight, Lock } from 'lucide-react'
import type { Branch, Schedule } from '../../types'
import { resolveScheduleBranch } from '../../types'
import { addMonths } from '../../utils/timeline/dates'
import { dayCloseHm, dayCloseState, findDayClose, type DayClose } from '../../utils/dayClose'
import './MonthView.css'
import './DayCloseMonth.css'

interface Props {
  closes: DayClose[]
  /** 東京・大阪の両方の予定（その日に予定があったかを見る） */
  schedules: Schedule[]
  today: string
  /** 最初に開く月（YYYY-MM） */
  initialMonth: string
  /** DB の準備（sql/day_close.sql）がまだ */
  unavailable: boolean
  /** 日・拠点を押したら、その日の行動予定（表）へ */
  onJumpToDay: (date: string, branch: Branch) => void
}

const BRANCHES: Branch[] = ['tokyo', 'osaka']
// マスの中は短い名前（BRANCH_NAMES は「東京 (東日本)」と長い）
const BRANCH_NAMES: Record<Branch, string> = { tokyo: '東京', osaka: '大阪' }
const WEEKDAYS = ['月', '火', '水', '木', '金', '土', '日']
const STATE_LABEL = { closed: '確定', open: '未確定', none: '予定なし', future: '' } as const

const pad2 = (n: number) => String(n).padStart(2, '0')

/** 月曜はじまりの週ごとの日付（前後の月の日は null） */
const monthWeeks = (ym: string): (string | null)[][] => {
  const [y, m] = ym.split('-').map(Number)
  const days = new Date(y, m, 0).getDate()
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const cells: (string | null)[] = Array(lead).fill(null)
  for (let d = 1; d <= days; d++) cells.push(`${y}-${pad2(m)}-${pad2(d)}`)
  while (cells.length % 7) cells.push(null)
  const weeks: (string | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

/** 月間予定の「完了確定」: 月のカレンダーで、日ごと・拠点ごとに確定したかを見る */
export function DayCloseMonth({ closes, schedules, today, initialMonth, unavailable, onJumpToDay }: Props) {
  const [month, setMonth] = useState(initialMonth)
  const weeks = useMemo(() => monthWeeks(month), [month])

  // その月に予定（キャンセル以外）がある日・拠点
  const hasSchedules = useMemo(() => {
    const set = new Set<string>()
    for (const s of schedules) {
      if (!s.date || !s.date.startsWith(month) || s.status === 'cancelled') continue
      set.add(`${s.date}|${resolveScheduleBranch(s)}`)
    }
    return set
  }, [schedules, month])

  // 拠点ごとの「確定した日 / 確定が要る日（今日までで予定がある日・確定した日）」
  const summary = useMemo(() => BRANCHES.map(b => {
    let closed = 0
    let target = 0
    for (const w of weeks) for (const d of w) {
      if (!d) continue
      const st = dayCloseState(closes, d, b, today, hasSchedules.has(`${d}|${b}`))
      if (st === 'closed') { closed++; target++ } else if (st === 'open') target++
    }
    return { branch: b, closed, target }
  }), [weeks, closes, today, hasSchedules])

  const [y, m] = month.split('-')

  return (
    <div className="tl-root mv-root dcm-root">
      <div className="mv-bar">
        <div className="mv-month">
          <button type="button" className="tl-ghost-btn tl-icon-btn" onClick={() => setMonth(addMonths(month, -1))} title="前の月" aria-label="前の月">
            <ChevronLeft size={16} />
          </button>
          <span className="mv-month-label tl-num">{y}年{Number(m)}月</span>
          <button type="button" className="tl-ghost-btn tl-icon-btn" onClick={() => setMonth(addMonths(month, 1))} title="次の月" aria-label="次の月">
            <ChevronRight size={16} />
          </button>
          {month !== today.slice(0, 7) && (
            <button type="button" className="tl-ghost-btn tl-icon-btn" onClick={() => setMonth(today.slice(0, 7))} title="今月に戻る" aria-label="今月に戻る">
              <CalendarCheck size={16} />
            </button>
          )}
        </div>
        <div className="dcm-summary" aria-label="確定した日数">
          {summary.map(s => (
            <span key={s.branch} className="dcm-summary-item" title={`${BRANCH_NAMES[s.branch]}: 今日までで予定のある日のうち、確定した日`}>
              <span className="dcm-summary-branch">{BRANCH_NAMES[s.branch]}</span>
              <span className="dcm-num">{s.closed}</span>
              <span className="dcm-summary-sep">/</span>
              <span className="dcm-num">{s.target}</span>
              <span className="dcm-summary-unit">日</span>
            </span>
          ))}
        </div>
        <div className="dcm-legend" aria-label="凡例">
          <span className="dcm-legend-item"><span className="dcm-dot is-closed" />確定</span>
          <span className="dcm-legend-item"><span className="dcm-dot is-open" />未確定</span>
          <span className="dcm-legend-item"><span className="dcm-dot is-none" />予定なし</span>
        </div>
      </div>

      {unavailable && (
        <p className="dcm-note">予定完了確定の DB の準備（sql/day_close.sql）がまだなので、確定した日はまだ記録されません。</p>
      )}

      <div className="dcm-grid" role="grid" aria-label={`${y}年${Number(m)}月の予定完了確定`}>
        {WEEKDAYS.map((w, i) => (
          <div key={w} className={`dcm-weekday${i === 5 ? ' is-sat' : i === 6 ? ' is-sun' : ''}`} role="columnheader">{w}</div>
        ))}
        {weeks.flat().map((d, i) => {
          if (!d) return <div key={`blank-${i}`} className="dcm-cell is-blank" aria-hidden="true" />
          const col = i % 7
          return (
            <div
              key={d}
              className={`dcm-cell${d === today ? ' is-today' : ''}${d > today ? ' is-future' : ''}`}
              role="gridcell"
            >
              <div className={`dcm-date${col === 5 ? ' is-sat' : col === 6 ? ' is-sun' : ''}`}>
                <span className="dcm-num">{Number(d.slice(8))}</span>
                {d === today && <span className="dcm-today-tag">今日</span>}
              </div>
              {BRANCHES.map(b => {
                const st = dayCloseState(closes, d, b, today, hasSchedules.has(`${d}|${b}`))
                const c = st === 'closed' ? findDayClose(closes, d, b) : null
                const tip = c
                  ? `${BRANCH_NAMES[b]}: ${c.closed_by ?? '管理者'} が ${dayCloseHm(c)} に確定（押すとこの日の表へ）`
                  : st === 'open'
                    ? `${BRANCH_NAMES[b]}: まだ確定していません（押すとこの日の表へ）`
                    : st === 'none'
                      ? `${BRANCH_NAMES[b]}: この日の予定はありません`
                      : `${BRANCH_NAMES[b]}: 先の日（押すとこの日の表へ）`
                return (
                  <button
                    key={b}
                    type="button"
                    className={`dcm-branch is-${st}`}
                    onClick={() => onJumpToDay(d, b)}
                    title={tip}
                    aria-label={tip}
                  >
                    <span className="dcm-branch-name">{BRANCH_NAMES[b]}</span>
                    {st === 'closed' ? (
                      <span className="dcm-branch-state">
                        <Lock size={12} />
                        <span className="dcm-num">{c ? dayCloseHm(c) : ''}</span>
                      </span>
                    ) : (
                      <span className="dcm-branch-state">{STATE_LABEL[st]}</span>
                    )}
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}
