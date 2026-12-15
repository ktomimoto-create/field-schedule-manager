import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Clock } from 'lucide-react'
import { HOUR_OPTIONS, minuteOptions } from '../../utils/timeRoll'

// 時・分を時計のロール（ホイール）で選ぶ部品。ロールの枠は border-box で高さ ITEM*VISIBLE（上下の PAD は内側）（2026-12-15 上田さん「時計みたいにロールモーダルで選ぶようにしたい」）。
// ボタンを押すと小さなパネルが開き、時・分の 2 本のロールを回して（スクロール・ドラッグ・クリック・上下キー）選ぶ。
// 「決定」で書き込み、外を押す・Esc・「キャンセル」では書き込まない。

const ITEM = 36 // ロール 1 段の高さ（px）
const VISIBLE = 5 // 見える段数（真ん中が選択）
const PAD = ITEM * Math.floor(VISIBLE / 2)
const GAP = 6
const MARGIN = 8

export type HM = { hour: number; minute: number }

interface ColumnProps {
  values: number[]
  value: number
  onChange: (v: number) => void
  format: (v: number) => string
  label: string
}

/** ロール 1 本。スクロールが止まった位置の値を選ぶ（scroll-snap で段にぴったり止まる） */
function WheelColumn({ values, value, onChange, format, label }: ColumnProps) {
  const ref = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const index = Math.max(0, values.indexOf(value))

  // 開いたとき、今の値を真ん中に置く
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = index * ITEM
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const goTo = (i: number) => {
    const n = Math.min(values.length - 1, Math.max(0, i))
    if (values[n] !== value) onChange(values[n])
    ref.current?.scrollTo?.({ top: n * ITEM, behavior: 'smooth' })
  }

  const onScroll = () => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      if (!ref.current) return
      const i = Math.min(values.length - 1, Math.max(0, Math.round(ref.current.scrollTop / ITEM)))
      if (values[i] !== value) onChange(values[i])
    }, 90)
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); goTo(index + 1) }
    if (e.key === 'ArrowUp') { e.preventDefault(); goTo(index - 1) }
  }

  return (
    <div className="time-wheel-col">
      <div className="time-wheel-col-label">{label}</div>
      <div className="time-wheel-window">
        <div className="time-wheel-band" aria-hidden />
        <div
          ref={ref}
          className="time-wheel-scroll"
          style={{ height: ITEM * VISIBLE, paddingTop: PAD, paddingBottom: PAD }}
          onScroll={onScroll}
          onKeyDown={onKey}
          tabIndex={0}
          role="listbox"
          aria-label={label}
          aria-activedescendant={undefined}
        >
          {values.map((v, i) => (
            <div
              key={v}
              role="option"
              aria-selected={i === index}
              className={`time-wheel-item${i === index ? ' is-selected' : ''}`}
              style={{ height: ITEM }}
              onClick={() => goTo(i)}
            >
              {format(v)}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

interface Props {
  value: HM | null
  onChange: (v: HM) => void
  disabled?: boolean
  /** パネルの見出しとボタンの読み上げ（「開始の時刻」など） */
  label: string
  /** 値が無いときにロールを置いておく時刻 */
  initial?: HM
}

const pad2 = (n: number) => String(n).padStart(2, '0')

/** 時刻のボタン。押すと時・分のロールのパネルが開く */
export function TimeWheelButton({ value, onChange, disabled, label, initial = { hour: 9, minute: 0 } }: Props) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<HM>(value ?? initial)
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const openPanel = () => {
    setDraft(value ?? initial)
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    btnRef.current?.focus()
  }
  const commit = () => {
    onChange(draft)
    close()
  }

  // 位置: ボタンの下（画面の下半分なら上）。左右は画面内に収める
  useLayoutEffect(() => {
    if (!open || !btnRef.current) return
    const r = btnRef.current.getBoundingClientRect()
    const vw = document.documentElement.clientWidth
    const width = 220
    const left = Math.min(Math.max(MARGIN, r.left), vw - width - MARGIN)
    const above = r.top + r.height / 2 > window.innerHeight / 2
    setPos(above ? { left, width, bottom: window.innerHeight - r.top + GAP } : { left, width, top: r.bottom + GAP })
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!btnRef.current?.contains(t) && !panelRef.current?.contains(t)) setOpen(false)
    }
    const onKey = (e: globalThis.KeyboardEvent) => {
      // モーダルの中で使うので、先にモーダルが閉じないよう capture で受けて止める
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commit() }
    }
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && panelRef.current?.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft])

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`form-control time-wheel-trigger${value ? '' : ' is-empty'}`}
        onClick={() => (open ? close() : openPanel())}
        disabled={disabled}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${label}をロールで選ぶ`}
      >
        <Clock size={16} />
        <span className="time-wheel-value">{value ? `${value.hour}:${pad2(value.minute)}` : '--:--'}</span>
      </button>
      {open && pos && createPortal(
        <div ref={panelRef} className="time-wheel-panel" style={pos} role="dialog" aria-label={label}>
          <div className="time-wheel-title">{label}</div>
          <div className="time-wheel-cols">
            <WheelColumn
              label="時"
              values={HOUR_OPTIONS}
              value={draft.hour}
              onChange={hour => setDraft(d => ({ ...d, hour }))}
              format={h => String(h)}
            />
            <span className="time-wheel-colon">:</span>
            <WheelColumn
              label="分"
              values={minuteOptions(draft.minute)}
              value={draft.minute}
              onChange={minute => setDraft(d => ({ ...d, minute }))}
              format={pad2}
            />
          </div>
          <div className="time-wheel-actions">
            <button type="button" className="time-wheel-btn" onClick={close}>キャンセル</button>
            <button type="button" className="time-wheel-btn is-primary" onClick={commit}>決定</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
