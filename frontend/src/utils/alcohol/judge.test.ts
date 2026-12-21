import { test } from 'vitest'
import assert from './testAssert'
import { judgeDay } from './judge'
import type { AcCheck, AcDayInput, AcDriver, AcLeave, AcReservation } from './types'

// 判定は日本時間の画面で動く前提（FE動態のテストと同じ）。vitest も日本時間で回す
;(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'Asia/Tokyo'

const DATE = '2026-10-07'
const at = (hm: string, date = DATE) => new Date(`${date}T${hm}:00+09:00`).toISOString()
const d = (id: string, last: string, first: string, status = 'active'): AcDriver =>
  ({ id, last_name: last, first_name: first, email: `${id}@fts.co.jp`, status })
const rsv = (no: string, facility: string, from: string, to: string, purpose: string): AcReservation =>
  ({ rsv_no: no, facility, starts_at: at(from), ends_at: at(to), purpose, status: '先着確定' })
const chk = (id: string, driver: string, hm: string, timing: AcCheck['timing'], extra: Partial<AcCheck> = {}): AcCheck =>
  ({ id, driver_id: driver, measured_at: at(hm), timing, alcohol_mg: 0, detected: false, confirmer: '上田', confirm_method: '対面', vehicle_no: '150', ...extra })
const leave = (raw: string, kind: AcLeave['kind'], source: AcLeave['source'] = 'schedule', driver_id: string | null = null): AcLeave =>
  ({ id: `${raw}-${kind}`, work_date: DATE, raw_name: raw, driver_id, kind, source, evidence: `休暇：${raw}`, active: true })

const base = (over: Partial<AcDayInput> = {}): AcDayInput => ({
  date: DATE,
  drivers: [d('fujii', '藤井', '翔平'), d('abe', '阿部', '太郎'), d('sato', '佐藤', '次郎'), d('hara', '原', '三郎')],
  checks: [],
  reservations: [],
  leaves: [],
  vehicles: [
    { reg_no: '150', model: 'PLEO', base_user: '佐藤', funnavi_facility: 'プレオプラス150タワーパーキング' },
    { reg_no: '100', model: 'NV100', base_user: '藤井', funnavi_facility: 'NV100100コンクリ' },
  ],
  nameLinks: [],
  overrides: [],
  ...over,
})

const row = (r: ReturnType<typeof judgeDay>, id: string) => {
  const x = r.rows.find(v => v.driver.id === id)
  assert.ok(x, `row ${id} がない`)
  return x
}

test('予約が無い人は対象外（車なし）', () => {
  const r = judgeDay(base(), new Date(at('09:00')))
  assert.equal(row(r, 'abe').category, 'novehicle')
})

test('利用目的に名前がある人が対象になる', () => {
  const r = judgeDay(base({ reservations: [rsv('1', 'NV100100コンクリ', '08:00', '19:00', '阿部')] }), new Date(at('07:00')))
  assert.equal(row(r, 'abe').category, 'target')
  assert.deepEqual(row(r, 'abe').vehicles, ['NV100100コンクリ'])
  // 利用目的に名前があるので、基本利用者（藤井）には付けない
  assert.equal(row(r, 'fujii').category, 'novehicle')
})

test('利用目的で誰も拾えなければ、基本利用者の車の予約とみなす', () => {
  const r = judgeDay(base({ reservations: [rsv('1', 'プレオプラス150タワーパーキング', '08:00', '19:00', '')] }), new Date(at('07:00')))
  assert.equal(row(r, 'sato').category, 'target')
})

test('Fun-navi の施設名と車両管理表は登録番号で結び付ける（NV100 の 100 は車種名）', () => {
  const vehicles = [
    { reg_no: '150', model: 'PLEO', base_user: '佐藤', funnavi_facility: '' },
    { reg_no: '100', model: 'NV100', base_user: '藤井', funnavi_facility: '' },
    { reg_no: '1620', model: 'NV100', base_user: '阿部', funnavi_facility: '' },
  ]
  const r = judgeDay(base({ vehicles, reservations: [
    rsv('1', 'プレオプラス150タワーパーキング', '08:00', '19:00', ''),
    rsv('2', 'NV1001620タワーパーキング', '08:00', '19:00', ''),
  ] }), new Date(at('07:00')))
  assert.equal(row(r, 'sato').category, 'target')
  assert.equal(row(r, 'abe').category, 'target')
  assert.equal(row(r, 'fujii').category, 'novehicle')
})

test('終日の休暇は予約があっても休暇', () => {
  const r = judgeDay(base({
    reservations: [rsv('1', 'NV100100コンクリ', '08:00', '19:00', '藤井')],
    leaves: [leave('藤井', 'full')],
  }), new Date(at('09:00')))
  assert.equal(row(r, 'fujii').category, 'leave')
})

test('半休で予約があれば半休、予約が無ければ車なし', () => {
  const r = judgeDay(base({
    reservations: [rsv('1', 'NV100100コンクリ', '13:00', '19:00', '藤井')],
    leaves: [leave('藤井', 'half', 'mail', 'fujii'), leave('阿部', 'half', 'mail', 'abe')],
  }), new Date(at('09:00')))
  assert.equal(row(r, 'fujii').category, 'half')
  assert.equal(row(r, 'abe').category, 'novehicle')
})

test('運転前: 12:00 を過ぎて未測定なら警告（予約が朝からでも 12:00 まで待つ）、測定があれば済', () => {
  const input = base({ reservations: [rsv('1', 'NV100100コンクリ', '08:00', '19:00', '藤井'), rsv('2', 'プレオプラス150タワーパーキング', '08:00', '19:00', '阿部')] })
  input.checks = [chk('c1', 'abe', '07:50', 'before')]
  const before = judgeDay(input, new Date(at('11:50')))
  assert.equal(row(before, 'fujii').before.warn, false)
  const after = judgeDay(input, new Date(at('12:05')))
  assert.equal(row(after, 'fujii').before.warn, true)
  assert.equal(row(after, 'abe').before.done, true)
  assert.equal(row(after, 'abe').before.at, at('07:50'))
})

test('運転前: 予約が 12:00 より後に始まるなら、その開始時刻が期限', () => {
  const input = base({ reservations: [rsv('1', 'NV100100コンクリ', '14:00', '18:00', '藤井')] })
  assert.equal(row(judgeDay(input, new Date(at('13:50'))), 'fujii').before.warn, false)
  assert.equal(row(judgeDay(input, new Date(at('14:05'))), 'fujii').before.warn, true)
})

test('運転後: 予約の終了を過ぎて未測定なら警告。翌日まで続く予約は 20:00 を夜の期限にする', () => {
  const input = base({ reservations: [rsv('1', 'NV100100コンクリ', '08:00', '20:00', '藤井')] })
  input.reservations.push({ rsv_no: '2', facility: 'プレオプラス150タワーパーキング', starts_at: at('08:00'), ends_at: at('08:00', '2026-10-08'), purpose: '阿部', status: '先着確定' })
  const r1 = judgeDay(input, new Date(at('18:30')))
  assert.equal(row(r1, 'abe').after.warn, false)
  const r2 = judgeDay(input, new Date(at('19:30')))
  assert.equal(row(r2, 'abe').after.warn, false)
  assert.equal(row(r2, 'fujii').after.warn, false)
  assert.equal(row(judgeDay(input, new Date(at('20:05'))), 'abe').after.warn, true)
  // その日のうちに終わる予約（20:00 終わり）は 2 時間後の 22:00 まで
  assert.equal(row(judgeDay(input, new Date(at('21:50'))), 'fujii').after.warn, false)
  const r3 = judgeDay(input, new Date(at('22:10')))
  assert.equal(row(r3, 'fujii').after.warn, true)
})

test('夕方から翌朝までの予約（通勤）: 夕方は開始までに運転前、20:00 か開始の 2 時間後の遅い方までに運転後。翌朝は 12:00 までに運転前、予約の終わりの 2 時間後までに運転後', () => {
  const evening = base({ reservations: [{ rsv_no: '1', facility: 'NV100100コンクリ', starts_at: at('18:30'), ends_at: at('07:30', '2026-10-08'), purpose: '藤井', status: '先着確定' }] })
  assert.equal(row(judgeDay(evening, new Date(at('18:20'))), 'fujii').before.warn, false)
  assert.equal(row(judgeDay(evening, new Date(at('18:40'))), 'fujii').before.warn, true)
  assert.equal(row(judgeDay(evening, new Date(at('20:20'))), 'fujii').after.warn, false)
  assert.equal(row(judgeDay(evening, new Date(at('20:40'))), 'fujii').after.warn, true)
  const morning = { ...evening, date: '2026-10-08' }
  // 翌朝 7:30 に終わるので、運転後はその 2 時間後の 9:30 まで
  assert.equal(row(judgeDay(morning, new Date(at('09:20', '2026-10-08'))), 'fujii').after.warn, false)
  assert.equal(row(judgeDay(morning, new Date(at('09:40', '2026-10-08'))), 'fujii').after.warn, true)
  assert.equal(row(judgeDay(morning, new Date(at('11:50', '2026-10-08'))), 'fujii').before.warn, false)
  assert.equal(row(judgeDay(morning, new Date(at('12:10', '2026-10-08'))), 'fujii').before.warn, true)
})

test('夜勤（行動予定表「藤井：夜間作業」）: 予約があっても運転前は 20:00、運転後は翌朝 9:00 まで。翌朝の測定は夜勤の日に数え、翌日には数えない', () => {
  const NEXT = '2026-10-08'
  const input = base({
    reservations: [rsv('1', 'NV100100コンクリ', '07:30', '19:00', '藤井')],
    duties: [{ work_date: DATE, raw_name: '藤井', kind: 'night', evidence: '行動予定表: 藤井：夜間作業', active: true }],
    checks: [chk('c1', 'fujii', '19:10', 'before'), { ...chk('c2', 'fujii', '09:27', 'after'), measured_at: at('09:27', NEXT) }],
  })
  const noon = row(judgeDay({ ...input, checks: [] }, new Date(at('12:30'))), 'fujii')
  assert.equal(noon.category, 'target')
  assert.equal(noon.before.warn, false)
  assert.equal(row(judgeDay({ ...input, checks: [] }, new Date(at('20:10'))), 'fujii').before.warn, true)
  // 期限の 9:00 を過ぎても、12:00 までの運転後は夜勤の分として数える
  const night = row(judgeDay(input, new Date(at('10:00', NEXT))), 'fujii')
  assert.equal(night.before.done, true)
  assert.equal(night.after.done, true)
  assert.equal(night.night, true)
  assert.equal(row(judgeDay({ ...input, checks: [input.checks[0]!] }, new Date(at('09:10', NEXT))), 'fujii').after.warn, true)
  // 翌日の判定では、朝の運転後は前夜の夜勤の分なので数えない。翌日は明け休み（予約があっても休暇）
  const next = row(judgeDay({ ...input, date: NEXT, reservations: [{ ...input.reservations[0]!, starts_at: at('07:30', NEXT), ends_at: at('19:00', NEXT) }] }, new Date(at('10:00', NEXT))), 'fujii')
  assert.equal(next.after.done, false)
  assert.deepEqual(next.flags, [])
  assert.equal(next.category, 'leave')
  assert.ok(next.evidence.some(e => e.text.includes('夜勤明け')))
})

test('利用目的の名前がスリーゼロに居ない人なら、基本利用者に付けず「当たらない予約」に出す。部署名だけなら基本利用者', () => {
  const r = judgeDay(base({ reservations: [
    rsv('1', 'プレオプラス150タワーパーキング', '09:30', '16:30', '管理部鎌田'),
    rsv('2', 'NV100100コンクリ', '09:00', '17:00', 'E事業部障害班'),
  ] }), new Date(at('10:00')))
  assert.equal(row(r, 'sato').category, 'novehicle')
  assert.deepEqual(r.orphans?.map(o => o.rsv_no), ['1'])
  assert.equal(row(r, 'fujii').category, 'target')
})

test('人が予約に紐付けた運転者は、その予約の持ち主になり「当たらない予約」から外れる', () => {
  const input = base({
    reservations: [rsv('9', 'ハイエース1999', '16:00', '18:00', '協力会社表敬訪問 ロッカー輸送のため')],
    rsvLinks: [{ rsv_no: '9', driver_id: 'hara' }],
  })
  const r = judgeDay(input, new Date(at('10:00')))
  assert.equal(row(r, 'hara').category, 'target')
  assert.deepEqual(r.orphans, [])
  assert.deepEqual(judgeDay({ ...input, rsvLinks: [] }, new Date(at('10:00'))).orphans?.map(o => o.rsv_no), ['9'])
})

test('運転前が 2 回で運転後が無いとき、2 時間以上あとの 2 回目を運転後として数える', () => {
  const input = base({
    reservations: [rsv('1', 'NV100100コンクリ', '08:00', '17:00', '藤井')],
    checks: [chk('c1', 'fujii', '08:10', 'before'), chk('c2', 'fujii', '18:52', 'before')],
  })
  const r = row(judgeDay(input, new Date(at('20:00'))), 'fujii')
  assert.equal(r.before.at, at('08:10'))
  assert.equal(r.after.done, true)
  assert.equal(r.after.at, at('18:52'))
  assert.ok(r.evidence.some(e => e.text.includes('運転後として数える')))
  // 続けて 2 回測っただけ（2 時間未満）なら運転後にしない
  const r2 = row(judgeDay({ ...input, checks: [chk('c1', 'fujii', '08:10', 'before'), chk('c2', 'fujii', '08:20', 'before')] }, new Date(at('20:00'))), 'fujii')
  assert.equal(r2.after.done, false)
})

test('スリーゼロ停止日は、期限を過ぎても未測定（warn）にしない', () => {
  const input = base({ reservations: [rsv('1', 'NV100100コンクリ', '08:00', '17:00', '藤井')], outages: [{ work_date: DATE, reason: 'スリーゼロ停止' }] })
  const r = judgeDay(input, new Date(at('20:00')))
  assert.equal(row(r, 'fujii').before.warn, false)
  assert.equal(row(r, 'fujii').after.warn, false)
  assert.equal(r.outage?.reason, 'スリーゼロ停止')
})

test('前日から続く予約でも、その日の運転前（12:00 まで）を求め、前日の測定は数えない', () => {
  const input = base({ reservations: [{ rsv_no: '1', facility: 'NV100100コンクリ', starts_at: at('19:00', '2026-10-06'), ends_at: at('18:00'), purpose: '藤井', status: '先着確定' }] })
  input.checks = [{ ...chk('c0', 'fujii', '19:05', 'before'), measured_at: at('19:05', '2026-10-06') }]
  assert.equal(row(judgeDay(input, new Date(at('11:50'))), 'fujii').before.warn, false)
  assert.equal(row(judgeDay(input, new Date(at('12:10'))), 'fujii').before.warn, true)
  input.checks.push(chk('c1', 'fujii', '08:55', 'before'))
  assert.equal(row(judgeDay(input, new Date(at('09:10'))), 'fujii').before.done, true)
})

const dedicated = [
  { reg_no: '150', model: 'PLEO', base_user: '佐藤', funnavi_facility: 'プレオ プラス 150 タワーパーキング' },
  { reg_no: '9495', model: 'EVERY', base_user: '阿部', funnavi_facility: '' },
]

test('Fun-navi に無い車（専用車・自家用車）の基本利用者は、予約が無くても毎日の対象（12:00・20:00 が期限）', () => {
  const r1 = judgeDay(base({ vehicles: dedicated }), new Date(at('11:30')))
  assert.equal(row(r1, 'abe').category, 'target')
  assert.deepEqual(row(r1, 'abe').vehicles, ['EVERY 9495'])
  assert.equal(row(r1, 'abe').before.warn, false)
  const r2 = judgeDay(base({ vehicles: dedicated }), new Date(at('12:05')))
  assert.equal(row(r2, 'abe').before.warn, true)
  assert.equal(row(r2, 'abe').after.warn, false)
  const r3 = judgeDay(base({ vehicles: dedicated }), new Date(at('20:05')))
  assert.equal(row(r3, 'abe').after.warn, true)
  // Fun-navi の車（150）の基本利用者は、予約が無ければ車なしのまま
  assert.equal(row(r2, 'sato').category, 'novehicle')
})

test('専用車でも休暇なら休暇', () => {
  const r = judgeDay(base({ vehicles: dedicated, leaves: [leave('阿部', 'full')] }), new Date(at('09:05')))
  assert.equal(row(r, 'abe').category, 'leave')
})

test('土日は対応者か Fun-navi の予約がある人だけが対象。専用車だけの人や何も無い人は休暇', () => {
  const SAT = '2026-10-10'
  const input = base({
    date: SAT,
    vehicles: dedicated,
    reservations: [{ ...rsv('1', 'プレオ プラス 150 タワーパーキング', '08:00', '19:00', '佐藤'), starts_at: at('08:00', SAT), ends_at: at('19:00', SAT) }],
    duties: [
      { work_date: SAT, raw_name: '原', evidence: '行動予定表: 原/藤井　ビル', active: true },
      { work_date: SAT, raw_name: '藤井', evidence: '行動予定表: 原/藤井　ビル', active: true },
      { work_date: SAT, raw_name: 'ビル', evidence: '行動予定表: 原/藤井　ビル', active: true },
    ],
    leaves: [{ ...leave('藤井', 'full'), work_date: SAT }],
  })
  const r = judgeDay(input, new Date(at('12:05', SAT)))
  // 予約も専用車も無い対応者は対象（12:00・19:00 が期限）
  assert.equal(row(r, 'hara').category, 'target')
  assert.equal(row(r, 'hara').before.warn, true)
  assert.equal(row(r, 'hara').after.warn, false)
  assert.ok(row(r, 'hara').evidence.some(e => e.kind === 'duty' && e.text.includes('対応者')))
  // 対応者でも休暇なら休暇
  assert.equal(row(r, 'fujii').category, 'leave')
  // 対応者でなくても Fun-navi の予約があれば対象（別の業務で使う）
  assert.equal(row(r, 'sato').category, 'target')
  // 専用車だけの人は休み（休暇）
  assert.equal(row(r, 'abe').category, 'leave')
  // 運転者に当たらない語（ビル）は「誰か決められない名前」に出さない
  assert.deepEqual(r.unresolved, [])
})

test('祝日（2026-10-12 スポーツの日）も土日と同じく対応者だけが対象', () => {
  const HOL = '2026-10-12'
  const r = judgeDay(base({ date: HOL, vehicles: dedicated, duties: [{ work_date: HOL, raw_name: '原', evidence: '行動予定表: 原', active: true }] }), new Date(at('09:00', HOL)))
  assert.equal(row(r, 'hara').category, 'target')
  assert.equal(row(r, 'abe').category, 'leave')
})

test('土日でも対応者が取り込めていない日・平日は、予約・専用車で決める', () => {
  const SUN = '2026-10-11'
  const r = judgeDay(base({ date: SUN, vehicles: dedicated }), new Date(at('09:00', SUN)))
  assert.equal(row(r, 'abe').category, 'target')
  const wk = judgeDay(base({ vehicles: dedicated, duties: [{ work_date: DATE, raw_name: '原', evidence: '', active: true }] }), new Date(at('09:00')))
  assert.equal(row(wk, 'abe').category, 'target')
  assert.equal(row(wk, 'hara').category, 'novehicle')
})

test('毎日の対象から外すと決めた車（daily_exempt）は、Fun-navi に無くても対象にしない', () => {
  const r = judgeDay(base({ vehicles: [dedicated[0]!, { ...dedicated[1]!, daily_exempt: true }] }), new Date(at('09:05')))
  assert.equal(row(r, 'abe').category, 'novehicle')
})

test('Fun-navi の施設が 1 台も分かっていないときは、専用車の扱いをしない（全員を対象にしない）', () => {
  const r = judgeDay(base({ vehicles: [{ reg_no: '9495', model: 'EVERY', base_user: '阿部', funnavi_facility: '' }] }), new Date(at('09:05')))
  assert.equal(row(r, 'abe').category, 'novehicle')
})

test('スリーゼロに登録の無い名前は「誰か決められない名前」に出さない', () => {
  const r = judgeDay(base({ leaves: [leave('亀山', 'full')], vehicles: [...dedicated, { reg_no: '110', model: 'NV100', base_user: 'FR', funnavi_facility: '' }] }), new Date(at('09:00')))
  assert.deepEqual(r.unresolved, [])
})

test('一覧から外すと決めた運転者（excluded）は行に出さない', () => {
  const r = judgeDay(base({ drivers: [d('fujii', '藤井', '翔平'), { ...d('common', '共通運転者', 'アカウント'), excluded: true }] }), new Date(at('09:00')))
  assert.equal(r.rows.some(x => x.driver.id === 'common'), false)
})

test('管理側で確認した測定は confirmed、まだなら false', () => {
  const input = base({
    reservations: [rsv('1', 'NV100100コンクリ', '09:00', '17:00', '藤井'), rsv('2', 'プレオプラス150タワーパーキング', '09:00', '17:00', '佐藤')],
    checks: [chk('c1', 'fujii', '08:30', 'before', { confirmed_at: at('08:35') }), chk('c2', 'sato', '08:40', 'before')],
  })
  const r = judgeDay(input, new Date(at('10:00')))
  assert.equal(row(r, 'fujii').before.confirmed, true)
  assert.equal(row(r, 'sato').before.confirmed, false)
  assert.equal(row(r, 'sato').before.done, true)
})

test('複数の予約は最も早い開始と最も遅い終了を使う', () => {
  const r = judgeDay(base({ reservations: [
    rsv('1', 'NV100100コンクリ', '10:00', '12:00', '藤井'),
    rsv('2', 'プレオプラス150タワーパーキング', '08:30', '11:00', '藤井'),
  ] }), new Date(at('07:00')))
  assert.equal(row(r, 'fujii').startsAt, at('08:30'))
  assert.equal(row(r, 'fujii').endsAt, at('12:00'))
})

test('前日・翌日だけの予約と測定は数えない', () => {
  const r = judgeDay(base({
    reservations: [{ rsv_no: '1', facility: 'NV100100コンクリ', starts_at: at('08:00', '2026-10-06'), ends_at: at('19:00', '2026-10-06'), purpose: '藤井', status: '先着確定' }],
    checks: [{ ...chk('c1', 'fujii', '08:00', 'before'), measured_at: at('08:00', '2026-10-06') }],
  }), new Date(at('09:00')))
  assert.equal(row(r, 'fujii').category, 'novehicle')
  assert.equal(row(r, 'fujii').before.done, false)
})

test('印: 休暇なのに測定あり・車なしなのに測定あり・酒気帯び・確認方法が空', () => {
  const r = judgeDay(base({
    leaves: [leave('藤井', 'full')],
    reservations: [rsv('1', 'プレオプラス150タワーパーキング', '08:00', '19:00', '佐藤')],
    checks: [
      chk('c1', 'fujii', '07:00', 'before'),
      chk('c2', 'abe', '07:00', 'before'),
      chk('c3', 'sato', '07:00', 'before', { detected: true, alcohol_mg: 0.1, confirm_method: '' }),
    ],
  }), new Date(at('09:00')))
  assert.deepEqual(row(r, 'fujii').flags, ['leave_but_checked'])
  assert.deepEqual(row(r, 'abe').flags, ['novehicle_but_checked'])
  assert.deepEqual(row(r, 'sato').flags, ['alcohol_detected', 'method_missing'])
})

test('人の修正が最優先', () => {
  const r = judgeDay(base({
    reservations: [rsv('1', 'NV100100コンクリ', '08:00', '19:00', '藤井')],
    overrides: [{ work_date: DATE, driver_id: 'fujii', category: 'novehicle', reason: '電車で移動' }],
  }), new Date(at('09:00')))
  assert.equal(row(r, 'fujii').category, 'novehicle')
  assert.equal(row(r, 'fujii').overridden, true)
  assert.equal(row(r, 'fujii').before.warn, false)
})

test('active 以外の運転者は出さない', () => {
  const input = base()
  input.drivers.push(d('gone', '退職', '者', 'missing'))
  const r = judgeDay(input, new Date(at('09:00')))
  assert.equal(r.rows.some(x => x.driver.id === 'gone'), false)
})

test('割り当てられない名前は unresolved に出し、同じ表記は 1 回だけ', () => {
  const input = base()
  input.drivers.push(d('hara2', '原', '四郎'))
  input.leaves = [leave('原', 'full'), { ...leave('原', 'full'), id: 'dup' }]
  const r = judgeDay(input, new Date(at('09:00')))
  assert.deepEqual(r.unresolved, [{ source: 'schedule', raw: '原', candidates: ['hara', 'hara2'] }])
  assert.equal(row(r, 'hara').category, 'novehicle')
})

test('並び順: 警告・印 → 未 → 済 → 対象外', () => {
  const r = judgeDay(base({
    reservations: [
      rsv('1', 'NV100100コンクリ', '08:00', '19:00', '藤井'),
      rsv('2', 'プレオプラス150タワーパーキング', '08:00', '19:00', '佐藤'),
      rsv('3', 'X', '12:00', '19:00', '阿部'),
    ],
    checks: [chk('c1', 'sato', '07:50', 'before'), chk('c2', 'sato', '19:10', 'after')],
  }), new Date(at('19:30')))
  assert.deepEqual(r.rows.map(x => x.driver.id), ['abe', 'fujii', 'sato', 'hara'])
})

test('予約の無い車でも、スリーゼロの測定で登録した車を車両の欄に出す（予約の車とは重ねない）', () => {
  const r = judgeDay(base({
    reservations: [rsv('1', 'プレオプラス150タワーパーキング', '08:00', '19:00', '佐藤')],
    checks: [chk('c1', 'abe', '08:00', 'before', { vehicle_no: '品川483と100' }), chk('c2', 'sato', '08:10', 'before', { vehicle_no: '品川583す150' }), chk('c3', 'hara', '08:20', 'before', { vehicle_no: '品川999あ777' })],
  }), new Date(at('09:00')))
  assert.deepEqual(row(r, 'abe').vehicles, ['NV100100コンクリ'])
  assert.deepEqual(row(r, 'sato').vehicles, ['プレオプラス150タワーパーキング'])
  assert.deepEqual(row(r, 'hara').vehicles, ['品川999あ777'])
})
