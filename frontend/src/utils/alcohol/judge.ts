// FE動態（fe-dotai）の src/lib/alcohol/judge.ts をそのまま移したもの（判定を FE動態と同じにするため、中身は変えない）。
/* eslint-disable no-irregular-whitespace -- 文面と正規表現で全角スペースを使う（FE動態と同じ中身） */
// 1 日分のアルコールチェックの判定。副作用なし・引数だけで決まる（画面が毎回計算する）。
// 決まりは docs/superpowers/specs/2026-10-07-alcohol-check-design.md の 6 節。

import { findNamesInText, resolveName } from './names'
import type {
  AcCategory, AcCell, AcCheck, AcDayInput, AcDayResult, AcDuty, AcEvidence, AcFlag, AcLeave,
  AcReservation, AcRow, AcSource, AcTiming, AcUnresolved,
} from './types'

const LEAVE_SOURCE_LABEL: Record<AcLeave['source'], string> = { schedule: '行動予定表', mail: 'メール', manual: '手入力' }

/** 'YYYY-MM-DD' のローカル日付の 0 時と翌日 0 時 */
function dayBounds(date: string): { start: Date; end: Date } {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number)
  return { start: new Date(y, m - 1, d), end: new Date(y, m - 1, d + 1) }
}

const pad2 = (n: number) => String(n).padStart(2, '0')
const hm = (iso: string) => {
  const t = new Date(iso)
  return `${pad2(t.getHours())}:${pad2(t.getMinutes())}`
}

export function judgeDay(input: AcDayInput, now: Date): AcDayResult {
  const { start, end } = dayBounds(input.date)
  const unresolved = new Map<string, AcUnresolved>()
  const addUnresolved = (u: AcUnresolved) => {
    const key = `${u.source}\u0000${u.raw}`
    if (!unresolved.has(key)) unresolved.set(key, u)
  }
  const pushTo = <T>(m: Map<string, T[]>, id: string, v: T) => {
    const list = m.get(id)
    if (list) list.push(v)
    else m.set(id, [v])
  }

  // 休暇
  const leavesBy = new Map<string, AcLeave[]>()
  for (const l of input.leaves) {
    if (!l.active || l.work_date !== input.date) continue
    let id = l.driver_id
    if (!id) {
      const source: AcSource = l.source === 'mail' ? 'mail' : 'schedule'
      const r = resolveName(l.raw_name, source, input.drivers, input.nameLinks)
      if (r.kind === 'ok') id = r.driverId
      // スリーゼロに居ない人（運転しない人）の名前は出さない。決められないのは同じ姓が複数いるときだけ
      else if (r.kind === 'ambiguous') addUnresolved({ source, raw: l.raw_name, candidates: r.candidates })
    }
    if (id) pushTo(leavesBy, id, l)
  }

  // 土日は行動予定表の対応者だけを対象にする（2026-10-09 ユーザー指示。横浜などは Fun-navi が無く予約では決められない）。
  // その日の対応者が取り込めていなければ、平日と同じ決め方に戻す
  const wd = start.getDay()
  const duties = (input.duties ?? []).filter(x => x.active && x.work_date === input.date)
  const byDuty = (wd === 0 || wd === 6) && duties.length > 0
  const dutyBy = new Map<string, AcDuty>()
  if (byDuty) {
    for (const x of duties) {
      const r = resolveName(x.raw_name, 'schedule', input.drivers, input.nameLinks)
      if (r.kind === 'ok') dutyBy.set(r.driverId, x)
      // 運転者に当たらない語（「ビル」など）は出さない
      else if (r.kind === 'ambiguous') addUnresolved({ source: 'schedule', raw: x.raw_name, candidates: r.candidates })
    }
  }

  // 予約（その日にかかっているもの）。利用目的で誰も拾えなければ、その施設の車の基本利用者とみなす
  const vehicleByFacilityName = new Map(input.vehicles.filter(v => v.funnavi_facility).map(v => [v.funnavi_facility, v]))
  // 施設名の指定が無ければ登録番号で結び付ける（'プレオプラス150…' → 150。'NV1001620…' の頭の 100 は車種名なので外す）
  const vehicleByFacility = {
    get(facility: string) {
      const exact = vehicleByFacilityName.get(facility)
      if (exact) return exact
      const num = /\d{3,4}/.exec(facility.normalize('NFKC').replace(/NV100/gi, ''))?.[0]
      return num ? input.vehicles.find(v => v.reg_no === num) : undefined
    },
  }
  const resBy = new Map<string, AcReservation[]>()
  for (const r of input.reservations) {
    if (!(new Date(r.starts_at) < end && new Date(r.ends_at) > start)) continue
    const found = findNamesInText(r.purpose, 'purpose', input.drivers, input.nameLinks)
    let owners = found.driverIds
    if (owners.length === 0) {
      const v = vehicleByFacility.get(r.facility)
      const byBase = v?.base_user ? resolveName(v.base_user, 'vehicle', input.drivers, input.nameLinks) : null
      if (byBase?.kind === 'ok') owners = [byBase.driverId]
      else {
        for (const u of found.unresolved) addUnresolved(u)
        if (byBase?.kind === 'ambiguous' && v) addUnresolved({ source: 'vehicle', raw: v.base_user, candidates: byBase.candidates })
      }
    } else {
      for (const u of found.unresolved) addUnresolved(u)
    }
    for (const id of owners) pushTo(resBy, id, r)
  }

  // Fun-navi に無い車（専用車・自家用車）は予約が無いので、基本利用者が毎日使うとみなす（2026-10-08 決定）。
  // どれが Fun-navi の車か 1 台も分からないうちは、全員を毎日の対象にしてしまうので使わない
  const dedicatedBy = new Map<string, string[]>()
  if (input.vehicles.some(v => v.funnavi_facility)) {
    for (const v of input.vehicles) {
      // daily_exempt は人が外すと決めた車（露木さんのバイクなど・2026-10-08）
      if (v.funnavi_facility || v.daily_exempt || !v.base_user) continue
      const r = resolveName(v.base_user, 'vehicle', input.drivers, input.nameLinks)
      if (r.kind === 'ok') pushTo(dedicatedBy, r.driverId, `${v.model} ${v.reg_no}`.trim())
      else if (r.kind === 'ambiguous') addUnresolved({ source: 'vehicle', raw: v.base_user, candidates: r.candidates })
    }
  }

  // 測定（その日のもの）
  const checksBy = new Map<string, AcCheck[]>()
  for (const c of input.checks) {
    const t = new Date(c.measured_at)
    if (t >= start && t < end) pushTo(checksBy, c.driver_id, c)
  }

  const rows: AcRow[] = []
  for (const driver of input.drivers) {
    // excluded は人が一覧から外すと決めた運転者（共通運転者アカウントなど・2026-10-08）
    if (driver.status !== 'active' || driver.excluded) continue
    const leaves = leavesBy.get(driver.id) ?? []
    const res = [...(resBy.get(driver.id) ?? [])].sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    const checks = [...(checksBy.get(driver.id) ?? [])].sort((a, b) => a.measured_at.localeCompare(b.measured_at))
    const override = input.overrides.find(o => o.work_date === input.date && o.driver_id === driver.id)
    const dedicated = dedicatedBy.get(driver.id) ?? []
    const duty = dutyBy.get(driver.id)

    let category: AcCategory
    if (override) category = override.category
    else if (leaves.some(l => l.kind === 'full')) category = 'leave'
    else if (byDuty ? !duty : res.length === 0 && dedicated.length === 0) category = 'novehicle'
    else if (leaves.some(l => l.kind === 'half')) category = 'half'
    else category = 'target'

    const startsAt = res[0]?.starts_at ?? null
    const endsAt = res.reduce<string | null>((max, r) => (max == null || r.ends_at > max ? r.ends_at : max), null)
    const needsCheck = category === 'target' || category === 'half'
    const cell = (timing: AcTiming, boundary: Date | null): AcCell => {
      const list = checks.filter(c => c.timing === timing)
      const pick = timing === 'after' ? list[list.length - 1] : list[0]
      const done = list.length > 0
      return { done, at: pick?.measured_at ?? null, warn: needsCheck && !done && boundary != null && now >= boundary, confirmed: !!pick?.confirmed_at }
    }
    // 期限: 運転前は 12:00。Fun-navi の予約が 12:00 より後に始まるなら、その開始時刻（途中から車を使う）。
    // 運転後は予約の終了。翌日まで続く（終日を含む）予約・専用車は夜 19:00（2026-10-08 決定）
    const at12 = new Date(start.getTime() + 12 * 3600_000)
    const at19 = new Date(start.getTime() + 19 * 3600_000)
    // 予約の無い対応者は専用車と同じく 12:00・19:00
    const daily = dedicated.length > 0 || (duty != null && res.length === 0)
    const befores = [...res.map(r => new Date(Math.max(at12.getTime(), new Date(r.starts_at).getTime()))), ...(daily ? [at12] : [])]
    const afters = [...res.map(r => (new Date(r.ends_at) >= end ? at19 : new Date(r.ends_at))), ...(daily ? [at19] : [])]
    const beforeBoundary = befores.length ? new Date(Math.min(...befores.map(t => t.getTime()))) : null
    const endBoundary = afters.length ? new Date(Math.max(...afters.map(t => t.getTime()))) : null

    const flags: AcFlag[] = []
    if (category === 'leave' && checks.length > 0) flags.push('leave_but_checked')
    if (category === 'novehicle' && checks.length > 0) flags.push('novehicle_but_checked')
    if (checks.some(c => c.detected)) flags.push('alcohol_detected')
    if (checks.some(c => !c.confirm_method.trim())) flags.push('method_missing')

    const evidence: AcEvidence[] = [
      ...(override ? [{ kind: 'override' as const, text: `人が修正: ${override.reason}` }] : []),
      ...leaves.map(l => ({ kind: 'leave' as const, text: `${l.kind === 'full' ? '休暇' : '半休'}（${LEAVE_SOURCE_LABEL[l.source]}）: ${l.evidence}` })),
      ...(byDuty ? [{ kind: 'duty' as const, text: duty ? `土日の対応者（${duty.evidence}）` : '土日は対応者だけが対象（行動予定表の対応者に名前なし）' }] : []),
      ...res.map(r => ({ kind: 'reservation' as const, text: `予約 ${r.facility} ${hm(r.starts_at)}〜${hm(r.ends_at)}　利用目的「${r.purpose}」` })),
      ...dedicated.map(v => ({ kind: 'reservation' as const, text: `専用車・自家用車 ${v}（Fun-navi に無い車。車両管理表の基本利用者）` })),
      ...checks.map(c => ({ kind: 'check' as const, text: `測定 ${hm(c.measured_at)} ${c.timing === 'before' ? '運転前' : c.timing === 'after' ? '運転後' : 'その他'}　検知量 ${c.alcohol_mg ?? '-'}　確認 ${c.confirmed_at ? `${c.confirmer || '-'} ${hm(c.confirmed_at)}` : 'まだ'}（${c.confirm_method || '方法なし'}）` })),
    ]

    rows.push({
      driver,
      name: `${driver.last_name} ${driver.first_name}`.trim(),
      category,
      overridden: Boolean(override),
      vehicles: [...new Set([...res.map(r => r.facility), ...dedicated])],
      startsAt,
      endsAt,
      before: cell('before', beforeBoundary),
      after: cell('after', endBoundary),
      flags,
      evidence,
    })
  }

  const rank = (r: AcRow) => {
    if (r.category === 'leave' || r.category === 'novehicle') return 3
    if (r.before.warn || r.after.warn || r.flags.length > 0) return 0
    if (!r.before.done || !r.after.done) return 1
    return 2
  }
  rows.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ja'))

  return { rows, unresolved: [...unresolved.values()] }
}
