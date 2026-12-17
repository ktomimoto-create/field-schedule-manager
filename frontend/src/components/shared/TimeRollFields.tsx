import { X } from 'lucide-react'
import { Select } from './Select'
import { TimeWheelButton, type HM } from './TimeWheel'
import {
  DURATION_NUMBERS, DURATION_UNITS, formatClock, formatDuration, parseDuration, parseTargetTime,
  type DurationUnit,
} from '../../utils/timeRoll'

// 予定の編集の「時間（指定時間）」と「TIME」。自由入力はやめて、時・分は時計のロール、TIME は共有 Select で選ぶ（2026-12-15 上田さん）

interface TargetProps {
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}

/** 時・分は時計のロール（TimeWheelButton）で選ぶ */
/**
 * 時間（指定時間）: 時・分のロール＋定型（必ず・AM・PM）。
 * 「迄」に ✓ で「17:00迄」、「〜」に ✓ で終わりの時・分が出て「10:00~15:00」（どちらか一方だけ）
 */
export function TargetTimeRoll({ value, onChange, disabled }: TargetProps) {
  const v = parseTargetTime(value)
  const clock = v.kind === 'clock' ? v : null
  const start: HM | null = clock ? { hour: clock.hour, minute: clock.minute } : null
  const write = (s: HM, until: boolean, end?: HM) => onChange(formatClock(s.hour, s.minute, until, end))
  return (
    <div className="time-roll">
      <div className="time-roll-row">
        <TimeWheelButton value={start} onChange={s => write(s, clock?.until ?? false, clock?.end)} disabled={disabled} label="開始の時刻" />
      </div>
      <div className="time-roll-row">
        <label className="time-roll-until" title="その時刻までに対応する（17:00迄）">
          <input
            type="checkbox"
            checked={!!clock?.until}
            onChange={e => start && write(start, e.target.checked)}
            disabled={disabled || !clock}
          />
          迄
        </label>
        <label className="time-roll-until" title="何時から何時までと範囲で指定する（10:00~15:00）">
          <input
            type="checkbox"
            checked={!!clock?.end}
            onChange={e => start && write(start, false, e.target.checked ? { hour: Math.min(start.hour + 1, 23), minute: start.minute } : undefined)}
            disabled={disabled || !clock}
          />
          〜
        </label>
        {v.kind !== 'none' && !disabled && (
          <button type="button" className="time-roll-clear" onClick={() => onChange('')} title="時間を消す" aria-label="時間を消す">
            <X size={16} />
          </button>
        )}
      </div>
      {clock?.end && start && (
        <div className="time-roll-row" title="終わりの時刻">
          <span className="time-roll-hint">〜</span>
          <TimeWheelButton value={clock.end} onChange={e => write(start, false, e)} disabled={disabled} label="終わりの時刻" />
        </div>
      )}
      <div className="time-roll-row">
        <span className="time-roll-hint">定型:</span>
        {(['必ず', 'AM', 'PM'] as const).map(p => (
          <button
            key={p}
            type="button"
            className={`schedule-time-chip ${p === '必ず' ? 'urgent' : 'standard'} ${v.kind === 'preset' && v.value === p ? 'active' : ''}`}
            onClick={() => onChange(p)}
            disabled={disabled}
          >
            {p}
          </button>
        ))}
      </div>
      {v.kind === 'other' && (
        <p className="time-roll-other" title="行動予定表に書かれた値。時・分か定型を選ぶと置き換わります">
          今の値: {v.raw}
        </p>
      )}
    </div>
  )
}

interface DurationProps {
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}

/** TIME: 数のロール＋単位（m・h・d、必須） */
export function DurationRoll({ value, onChange, disabled }: DurationProps) {
  const v = parseDuration(value)
  const missingUnit = v.amount !== null && !v.unit
  const missingAmount = v.amount === null && !!v.unit
  return (
    <div className="time-roll">
      <div className="time-roll-row">
        <Select
          className={`form-control time-roll-num${missingAmount ? ' is-missing' : ''}`}
          value={v.amount !== null ? String(v.amount) : ''}
          options={DURATION_NUMBERS.map(n => ({ value: String(n), label: String(n) }))}
          onChange={n => onChange(formatDuration({ ...v, amount: Number(n) }))}
          placeholder="数"
          aria-label="TIME の数"
          disabled={disabled}
          maxPanelHeight={240}
        />
        <Select
          className={`form-control time-roll-unit${missingUnit ? ' is-missing' : ''}`}
          value={v.unit ?? ''}
          options={DURATION_UNITS.map(u => ({ value: u.value, label: u.label, selectedLabel: u.value }))}
          onChange={u => onChange(formatDuration({ ...v, unit: u as DurationUnit }))}
          placeholder="単位"
          aria-label="TIME の単位（m・h・d）"
          disabled={disabled}
        />
        {(v.amount !== null || v.unit) && !disabled && (
          <button type="button" className="time-roll-clear" onClick={() => onChange('')} title="TIME を消す" aria-label="TIME を消す">
            <X size={16} />
          </button>
        )}
      </div>
      {(missingUnit || missingAmount) && <p className="time-roll-error">{missingUnit ? '単位（m・h・d）を選んでください' : '数を選んでください'}</p>}
    </div>
  )
}
