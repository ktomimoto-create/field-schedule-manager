import { test } from 'vitest'
import assert from './testAssert'
import { judgeMonth, monthCsv, monthDays } from './month'
import type { AcDayInput } from './types'

// FE動態（fe-dotai）の tests/alcohol/month.test.ts を vitest で回す形にしたもの（中身は変えない）
;(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'Asia/Tokyo'

const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+09:00`).toISOString()

const input: AcDayInput = {
  date: '2026-11-01',
  drivers: [
    { id: 'abe', last_name: '阿部', first_name: '太郎', email: 'abe@fts.co.jp', status: 'active' },
    { id: 'sato', last_name: '佐藤', first_name: '次郎', email: 'sato@fts.co.jp', status: 'active' },
  ],
  checks: [
    { id: 'c1', driver_id: 'abe', measured_at: at('2026-11-03', '08:30'), timing: 'before', alcohol_mg: 0, detected: false, confirmer: '村木', confirm_method: '対面', vehicle_no: '9495', confirmed_at: at('2026-11-03', '08:35') },
    { id: 'c2', driver_id: 'abe', measured_at: at('2026-11-03', '18:30'), timing: 'after', alcohol_mg: 0, detected: false, confirmer: '', confirm_method: '対面', vehicle_no: '9495', confirmed_at: null },
  ],
  reservations: [],
  leaves: [{ id: 'l1', work_date: '2026-11-05', raw_name: '阿部', driver_id: null, kind: 'full', source: 'schedule', evidence: '休暇', active: true }],
  vehicles: [
    { reg_no: '150', model: 'PLEO', base_user: '佐藤', funnavi_facility: 'プレオプラス150タワーパーキング' },
    { reg_no: '9495', model: 'EVERY', base_user: '阿部', funnavi_facility: '' },
  ],
  nameLinks: [],
  overrides: [],
}

test('judgeMonth: 取り込みを始める前の日は判定せず、測った記録だけ載せる', () => {
  const r = judgeMonth({ ...input, checks: [], leaves: [] }, '2026-10', new Date('2026-10-08T20:00:00+09:00'))
  const abe = r.rows.find(x => x.driver.id === 'abe')!
  // 取り込み前の日は、測っていなければ載せない
  assert.equal(abe.days.has('2026-10-07'), false)
  assert.equal(abe.days.has('2026-10-08'), true)
  // 10/8 の 1 日だけ（取り込み前と、今日より後は数えない）
  assert.equal(abe.targetDays, 1)
  const withCheck = judgeMonth({ ...input, leaves: [], checks: [{ ...input.checks[0]!, measured_at: '2026-10-03T08:30:00+09:00' }] }, '2026-10', new Date('2026-10-08T20:00:00+09:00'))
  const rec = withCheck.rows.find(x => x.driver.id === 'abe')!.days.get('2026-10-03')
  assert.equal(rec?.before.done, true)
  assert.equal(withCheck.recordOnly.has('2026-10-03'), true)
})

test('judgeMonth: 取り込み前でも、対応者が分かる土日は判定する（対応者でない人は休暇）', () => {
  const SAT = '2026-10-03'
  const r = judgeMonth({ ...input, checks: [], leaves: [], duties: [{ work_date: SAT, raw_name: '佐藤', evidence: '', active: true }] }, '2026-10', new Date('2026-10-08T20:00:00+09:00'))
  assert.equal(r.recordOnly.has(SAT), false)
  assert.equal(r.recordOnly.has('2026-10-02'), true)
  assert.equal(r.rows.find(x => x.driver.id === 'sato')?.days.get(SAT)?.category, 'target')
  assert.equal(r.rows.find(x => x.driver.id === 'abe')?.days.get(SAT)?.category, 'leave')
})

test('judgeMonth: スリーゼロの運転者に当たらない予約を、日をまたいでも 1 回だけ集める', () => {
  const o = { rsv_no: 'x1', facility: 'アルト6416', starts_at: '2026-11-02T05:00:00+09:00', ends_at: '2026-11-03T05:00:00+09:00', purpose: 'コーポレート本部 唐沢', status: '' }
  const r = judgeMonth({ ...input, reservations: [o] }, '2026-11', new Date('2026-11-30T20:00:00+09:00'))
  assert.deepEqual(r.orphans.map(x => `${x.date}:${x.reservation.rsv_no}`), ['2026-11-02:x1'])
})

test('judgeMonth: スリーゼロ停止日は判定せず、未測定に数えない', () => {
  const r = judgeMonth({ ...input, checks: [], leaves: [], outages: [{ work_date: '2026-11-02', reason: 'スリーゼロ停止' }] }, '2026-11', new Date('2026-11-03T20:00:00+09:00'))
  assert.equal(r.recordOnly.has('2026-11-02'), true)
  assert.equal(r.outageDays.get('2026-11-02'), 'スリーゼロ停止')
  const abe = r.rows.find(x => x.driver.id === 'abe')!
  // 11/1・11/3 の 2 日だけ数える
  assert.equal(abe.targetDays, 2)
})

test('monthDays: 月末までの日を土日も含めて返す', () => {
  assert.equal(monthDays('2026-10').length, 31)
  assert.equal(monthDays('2026-02').length, 28)
})

test('judgeMonth: 専用車の人は土日も対象。確認済み・未確認・未測定・休暇を数える', () => {
  const r = judgeMonth(input, '2026-11', new Date(at('2026-11-30', '20:00')))
  // 対象外の人（佐藤）も載せる
  assert.deepEqual(r.rows.map(x => x.driver.id).sort(), ['abe', 'sato'])
  assert.equal(r.rows.find(x => x.driver.id === 'sato')!.targetDays, 0)
  const abe = r.rows.find(x => x.driver.id === 'abe')!
  // 11/1 は日曜。11/5 は休暇。休暇を除く 29 日が対象
  assert.equal(abe.days.get('2026-11-01')?.category, 'target')
  assert.equal(abe.days.get('2026-11-05')?.category, 'leave')
  assert.equal(abe.targetDays, 29)
  assert.equal(abe.unconfirmed, 1)
  // 対象 29 日のうち 3 日以外の 28 日は前後とも未測定（3 日は両方測った）
  assert.equal(abe.missing, 56)
})

test('monthCsv: BOM 付きで 1 人 1 日 1 行。休暇の日も出し、車なしの日は出さない', () => {
  const csv = monthCsv(judgeMonth(input, '2026-11', new Date(at('2026-11-30', '20:00'))))
  assert.ok(csv.startsWith('﻿日付,曜日,氏名'))
  const lines = csv.trim().split('\r\n')
  assert.equal(lines.length, 1 + 30)
  assert.ok(lines.some(l => l.startsWith('2026/11/03,火,阿部 太郎,対象,EVERY 9495,,08:30,確認済み,18:30,未確認')))
  assert.ok(lines.some(l => l.startsWith('2026/11/05') && l.includes('休暇')))
  assert.ok(!lines.some(l => l.includes('佐藤')))
})

test('acRate: 測った回数 ÷ 測るべき回数。測るべき回数が 0 なら null', async () => {
  const { acRate, rateText } = await import('./month')
  assert.equal(acRate(3, 1), 0.75)
  assert.equal(acRate(0, 0), null)
  assert.equal(rateText(acRate(2, 1)), '67%')
  assert.equal(rateText(null), '—')
})
