/**
 * 予定の編集の「時間（指定時間）」と「TIME」を、自由入力でなくロール（プルダウン）で選ぶための読み書き。
 * - 時間: 必ず・AM・PM・「9:00」・「17:00迄」・「10:00~15:00」（範囲）。シートから入る別の書き方（12/14迄 など）は other としてそのまま残す
 * - TIME: 数＋単位（m＝分・h＝時・d＝日）。単位は必須
 */

export type TargetTimeValue =
  | { kind: 'none' }
  | { kind: 'preset'; value: '必ず' | 'AM' | 'PM' }
  | { kind: 'clock'; hour: number; minute: number; until: boolean; end?: { hour: number; minute: number } }
  | { kind: 'other'; raw: string }

export const parseTargetTime = (raw: string | null | undefined): TargetTimeValue => {
  const s = (raw || '').trim()
  if (!s) return { kind: 'none' }
  if (s === '必ず' || s === 'AM' || s === 'PM') return { kind: 'preset', value: s }
  const r = s.match(/^(\d{1,2}):(\d{2})\s*[~〜～-]\s*(\d{1,2}):(\d{2})$/)
  if (r) {
    const [hour, minute, eh, em] = [r[1], r[2], r[3], r[4]].map(Number)
    if (hour <= 23 && minute <= 59 && eh <= 23 && em <= 59) return { kind: 'clock', hour, minute, until: false, end: { hour: eh, minute: em } }
  }
  const m = s.match(/^(\d{1,2}):(\d{2})(迄)?$/)
  if (m) {
    const hour = Number(m[1])
    const minute = Number(m[2])
    if (hour <= 23 && minute <= 59) return { kind: 'clock', hour, minute, until: !!m[3] }
  }
  return { kind: 'other', raw: s }
}

const hm = (hour: number, minute: number) => `${hour}:${String(minute).padStart(2, '0')}`

/** 時刻を書く。end があれば範囲（10:00~15:00）、無ければ until で「迄」を付ける */
export const formatClock = (hour: number, minute: number, until: boolean, end?: { hour: number; minute: number }): string =>
  end ? `${hm(hour, minute)}~${hm(end.hour, end.minute)}` : `${hm(hour, minute)}${until ? '迄' : ''}`

/** 時のロール（0〜23 時） */
export const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => h)

/** 分のロール（5 分きざみ。今の値が 5 分きざみでなければ、その分も入れる） */
export const minuteOptions = (current?: number): number[] => {
  const base = Array.from({ length: 12 }, (_, i) => i * 5)
  return current !== undefined && !base.includes(current) ? [...base, current].sort((a, b) => a - b) : base
}

export type DurationUnit = 'm' | 'h' | 'd'
export const DURATION_UNITS: { value: DurationUnit; label: string }[] = [
  { value: 'm', label: 'm（分）' },
  { value: 'h', label: 'h（時）' },
  { value: 'd', label: 'd（日）' },
]
/** TIME の数のロール（1〜60） */
export const DURATION_NUMBERS = Array.from({ length: 60 }, (_, i) => i + 1)

export interface DurationValue {
  amount: number | null
  unit: DurationUnit | null
}

export const parseDuration = (raw: string | null | undefined): DurationValue => {
  const s = (raw || '').trim()
  const amount = s.match(/^(\d+)/)
  const unit = s.match(/([mhd])$/i)
  return {
    amount: amount ? Number(amount[1]) : null,
    unit: unit ? (unit[1].toLowerCase() as DurationUnit) : null,
  }
}

/** 選びかけでもそのまま文字にする（「30」「h」）。保存のときに isDurationComplete で確かめる */
export const formatDuration = (v: DurationValue): string => `${v.amount ?? ''}${v.unit ?? ''}`

/** TIME は空か「数＋単位」のどちらか。数だけ・単位だけは保存できない */
export const isDurationComplete = (raw: string | null | undefined): boolean => {
  const s = (raw || '').trim()
  return s === '' || /^\d+[mhd]$/.test(s)
}
