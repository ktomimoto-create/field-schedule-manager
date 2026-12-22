// FE動態（fe-dotai）の src/lib/alcohol/month.ts をそのまま移したもの（月・年の表を FE動態と同じにするため、中身は変えない。origin/main 01d946b の版）。
// 月ごとの表と CSV。1 日ずつ judgeDay を回して並べる。副作用なし。
// 土日も判定する（2026-10-08 ユーザー指示「土日も対象」）。土日は行動予定表の対応者で決める（judgeDay・2026-10-09）。

import { getHolidaySet } from '../holidays'
import { judgeDay } from './judge'
import { AC_CATEGORY_META, AC_DATA_SINCE, AC_FLAG_META } from './meta'
import type { AcCell, AcDayInput, AcDriver, AcReservation, AcRow } from './types'

/** Fun-navi・休暇の取り込みを始めた日（meta.ts と同じ値。FE動態ではここで定義している） */
export { AC_DATA_SINCE }

export type AcMonthMark = 'ok' | 'unconfirmed' | 'missing' | 'todo'

export interface AcMonthRow {
  driver: AcDriver
  name: string
  /** 日付 'YYYY-MM-DD' → その日の判定。車なしで測定も無い日は入れない（休暇の日は入れる） */
  days: Map<string, AcRow>
  targetDays: number
  /** 期限までに測った回数（確認済み＋未確認）。実施率の分子 */
  done: number
  missing: number
  unconfirmed: number
}

/** 実施率 = 測った回数 ÷ 測るべき回数（測った＋期限を過ぎて未測定）。期限前の「まだ」は数えない。測るべき回数が 0 なら null（2026-11-04） */
export function acRate(done: number, missing: number): number | null {
  return done + missing > 0 ? done / (done + missing) : null
}
export const rateText = (r: number | null) => (r == null ? '—' : `${Math.round(r * 100)}%`)

export interface AcMonthResult {
  days: string[]
  /** 判定せず、測った記録だけを出す日（AC_DATA_SINCE より前と、スリーゼロ停止日） */
  recordOnly: Set<string>
  /** スリーゼロ停止日 → 理由（2026-10-23） */
  outageDays: Map<string, string>
  /** スリーゼロの運転者に当たらない Fun-navi の予約（日をまたぐ予約は最初の日に 1 回だけ） */
  orphans: { date: string; reservation: AcReservation }[]
  rows: AcMonthRow[]
}

const pad2 = (n: number) => String(n).padStart(2, '0')

export function monthDays(month: string): string[] {
  const [y = 0, m = 1] = month.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return Array.from({ length: last }, (_, i) => `${month}-${pad2(i + 1)}`)
}

export const needsCheck = (r: AcRow) => r.category === 'target' || r.category === 'half'

/** 運転前・運転後の 1 マスの状態。確認済み / 測ったが未確認 / 期限を過ぎて未測定 / まだ */
export function markOf(cell: AcCell): AcMonthMark {
  if (cell.done) return cell.confirmed ? 'ok' : 'unconfirmed'
  return cell.warn ? 'missing' : 'todo'
}

/** input は月全体の測定・予約・休暇・修正を持つ（date は使わない） */
export function judgeMonth(input: AcDayInput, month: string, now: Date): AcMonthResult {
  const days = monthDays(month)
  const today = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
  const byDriver = new Map<string, AcMonthRow>()
  // 取り込み前の日でも、土日・祝日で行動予定表の対応者が分かる日は判定できる（土日・祝日は予約ではなく対応者で決めるため）
  const holidays = getHolidaySet(days[0] ?? month, days.at(-1) ?? month)
  const dutyDays = new Set((input.duties ?? []).filter(x => x.active).map(x => x.work_date))
  const judgeable = (date: string) => {
    const wd = new Date(`${date}T00:00:00`).getDay()
    return (wd === 0 || wd === 6 || holidays.has(date)) && dutyDays.has(date)
  }
  // スリーゼロが止まっていた日も、測れなかったので判定しない（未測定と数えない）
  const outageDays = new Map((input.outages ?? []).map(o => [o.work_date, o.reason]))
  const recordOnly = new Set(days.filter(d => (d < AC_DATA_SINCE && !judgeable(d)) || outageDays.has(d)))
  const orphans: AcMonthResult['orphans'] = []
  for (const date of days) {
    // まだ来ていない日は判定しない。取り込み前の日は測った人だけ記録として出す（数えない）
    if (date > today) continue
    if (recordOnly.has(date)) {
      for (const r of judgeDay({ ...input, date }, now).rows) {
        if (!r.before.done && !r.after.done) continue
        let row = byDriver.get(r.driver.id)
        if (!row) {
          row = { driver: r.driver, name: r.name, days: new Map(), targetDays: 0, done: 0, missing: 0, unconfirmed: 0 }
          byDriver.set(r.driver.id, row)
        }
        row.days.set(date, r)
      }
      continue
    }
    const day = judgeDay({ ...input, date }, now)
    for (const o of day.orphans ?? []) {
      if (!orphans.some(x => x.reservation.rsv_no === o.rsv_no)) orphans.push({ date, reservation: o })
    }
    for (const r of day.rows) {
      // 対象外の人も載せる（誰がいつ休んだかを表で見るため。2026-10-14）。車なしの日は空欄になる
      let row = byDriver.get(r.driver.id)
      if (!row) {
        row = { driver: r.driver, name: r.name, days: new Map(), targetDays: 0, done: 0, missing: 0, unconfirmed: 0 }
        byDriver.set(r.driver.id, row)
      }
      row.days.set(date, r)
      if (!needsCheck(r)) continue
      row.targetDays++
      for (const c of [r.before, r.after]) {
        const m = markOf(c)
        if (m === 'missing') row.missing++
        else if (m === 'unconfirmed') row.unconfirmed++
        if (m === 'ok' || m === 'unconfirmed') row.done++
      }
    }
  }
  const rows = [...byDriver.values()].sort((a, b) => b.missing - a.missing || a.name.localeCompare(b.name, 'ja'))
  return { days, recordOnly, outageDays, orphans, rows }
}

const hm = (iso: string | null) => {
  if (!iso) return ''
  const t = new Date(iso)
  return `${pad2(t.getHours())}:${pad2(t.getMinutes())}`
}
/** 予約の時間。日をまたぐ予約は日付も付ける */
const spanText = (from: string, to: string) => {
  const a = new Date(from)
  const b = new Date(to)
  const md = (t: Date) => `${t.getMonth() + 1}/${t.getDate()} `
  return a.toDateString() !== new Date(b.getTime() - 1).toDateString() ? `${md(a)}${hm(from)}〜${md(b)}${hm(to)}` : `${hm(from)}〜${hm(to)}`
}
const MARK_LABEL: Record<AcMonthMark, string> = { ok: '確認済み', unconfirmed: '未確認', missing: '未測定', todo: '' }
const WEEK = ['日', '月', '火', '水', '木', '金', '土']

/** 1 行 = 1 人の 1 日。Excel で開けるよう BOM 付き・CRLF */
export function monthCsv(result: AcMonthResult): string {
  const head = ['日付', '曜日', '氏名', '区分', '車両', '予約', '運転前', '運転前の状態', '運転後', '運転後の状態', '印']
  const lines = [head]
  for (const date of result.days) {
    for (const row of result.rows) {
      const r = row.days.get(date)
      // 車なしで測定も無い日は出さない。休暇の日は出す（誰がいつ休んだか分かるように）
      if (!r || (r.category === 'novehicle' && r.flags.length === 0 && !result.recordOnly.has(date))) continue
      const rec = result.recordOnly.has(date)
      const state = (c: AcRow['before']) => (rec ? (c.done ? MARK_LABEL[markOf(c)] : '') : needsCheck(r) ? MARK_LABEL[markOf(c)] : '')
      const [y = 0, m = 1, d = 1] = date.split('-').map(Number)
      lines.push([
        date.replaceAll('-', '/'),
        WEEK[new Date(y, m - 1, d).getDay()] ?? '',
        row.name,
        result.outageDays.has(date) ? 'スリーゼロ停止のため判定なし' : rec ? '（予約の取り込み前）' : AC_CATEGORY_META[r.category].label,
        r.vehicles.join('、'),
        r.startsAt && r.endsAt ? spanText(r.startsAt, r.endsAt) : '',
        hm(r.before.at),
        state(r.before),
        hm(r.after.at),
        state(r.after),
        rec ? '' : r.flags.map(f => AC_FLAG_META[f].label).join('、'),
      ])
    }
  }
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)
  return '﻿' + lines.map(l => l.map(esc).join(',')).join('\r\n') + '\r\n'
}
