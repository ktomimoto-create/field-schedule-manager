// sql/holiday_duty.sql（休日出勤表の取り込み）を PGlite で試す。本番 DB には触らない
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { freshDb, addStaff, TOKEN } from './db.mjs'

const HOLIDAY_SQL = readFileSync(new URL('../../../sql/holiday_duty.sql', import.meta.url), 'utf8')

async function dbWithHoliday() {
  const db = await freshDb()
  await db.exec(HOLIDAY_SQL)
  await db.exec(HOLIDAY_SQL) // 2 回流しても壊れない
  return db
}

const send = async (db, months, days, { dryRun = false, token = TOKEN } = {}) => {
  const res = await db.query(`select fsm_sync_holiday_duty($1, $2, $3::jsonb, $4) as r`,
    [token, months, JSON.stringify(days), dryRun])
  return res.rows[0].r
}
const dutyOn = async (db, date, branch = 'tokyo') =>
  (await db.query(`select slot, name, staff_id from fsm_holiday_duty where branch = $2 and date = $1 order by slot`, [date, branch])).rows
    .map(r => ({ ...r, staff_id: r.staff_id === null ? null : Number(r.staff_id) }))
const daysIn = async (db, branch = 'tokyo') =>
  (await db.query(`select date from fsm_holiday_days where branch = $1 order by date`, [branch])).rows.map(r => r.date)
const dayRow = async (db, date, branch = 'tokyo') =>
  (await db.query(`select required_count, source from fsm_holiday_days where branch = $2 and date = $1`, [date, branch])).rows[0]

test('出勤日と外回りの名前を入れ、名前を担当者に当てる', async () => {
  const db = await dbWithHoliday()
  const abe = await addStaff(db, '阿部 光男')
  const azeki = await addStaff(db, '畦崎 良行')
  const res = await send(db, ['2027-01'], [
    { date: '2027-01-09', names: [{ slot: '外回り1', name: '阿部　光男' }, { slot: '外回り3', name: '畦崎　良行' }, { slot: '外回り4', name: '小林　咲' }] },
    { date: '2027-01-10', names: [] },
  ])
  assert.equal(res.days, 2)
  assert.equal(res.names, 3)
  assert.deepEqual(res.unmatched, ['小林　咲'])
  assert.deepEqual(await daysIn(db), ['2027-01-09', '2027-01-10'])
  assert.deepEqual(await dutyOn(db, '2027-01-09'), [
    { slot: '外回り1', name: '阿部　光男', staff_id: abe },
    { slot: '外回り3', name: '畦崎　良行', staff_id: azeki },
    { slot: '外回り4', name: '小林　咲', staff_id: null },
  ])
})

test('送り直すと、その日の名前を入れ替え、シートから消えた日を消す（送った月の中だけ）', async () => {
  const db = await dbWithHoliday()
  await addStaff(db, '阿部 光男')
  await addStaff(db, '吉沼 亮')
  await send(db, ['2026-12', '2027-01'], [
    { date: '2026-12-26', names: [{ slot: '外回り1', name: '阿部　光男' }] },
    { date: '2027-01-09', names: [{ slot: '外回り1', name: '阿部　光男' }] },
    { date: '2027-01-10', names: [{ slot: '外回り1', name: '阿部　光男' }] },
  ])
  await send(db, ['2027-01'], [
    { date: '2027-01-09', names: [{ slot: '外回り2', name: '吉沼　亮' }] },
  ])
  assert.deepEqual(await daysIn(db), ['2026-12-26', '2027-01-09'])
  assert.deepEqual((await dutyOn(db, '2027-01-09')).map(r => r.name), ['吉沼　亮'])
  assert.deepEqual(await dutyOn(db, '2027-01-10'), [])
  assert.deepEqual((await dutyOn(db, '2026-12-26')).map(r => r.name), ['阿部　光男'])
})

test('試し（dry run）は件数だけ返し、表を変えない', async () => {
  const db = await dbWithHoliday()
  const res = await send(db, ['2027-01'], [{ date: '2027-01-09', names: [{ slot: '外回り1', name: '阿部　光男' }] }], { dryRun: true })
  assert.equal(res.days, 1)
  assert.deepEqual(await daysIn(db), [])
})

test('トークンが違えば断る', async () => {
  const db = await dbWithHoliday()
  await assert.rejects(send(db, ['2027-01'], [], { token: 'wrong' }), /トークン/)
})

test('送った月の外の日付は入れない', async () => {
  const db = await dbWithHoliday()
  const res = await send(db, ['2027-01'], [{ date: '2027-02-06', names: [{ slot: '外回り1', name: '阿部　光男' }] }])
  assert.equal(res.days, 0)
  assert.deepEqual(await daysIn(db), [])
})

test('東京・シートからの印と、必要な人数を入れる。ディスなどの枠も入れる', async () => {
  const db = await dbWithHoliday()
  await send(db, ['2027-01'], [
    { date: '2027-01-09', required: 9, names: [{ slot: 'ディス', name: '杉山　竜星' }, { slot: '外回り1', name: '阿部　光男' }] },
  ])
  assert.deepEqual(await dayRow(db, '2027-01-09'), { required_count: 9, source: 'sheet' })
  assert.deepEqual((await dutyOn(db, '2027-01-09')).map(r => r.slot), ['ディス', '外回り1'].sort())
})

test('Waypoint で入れた日（source = app）と大阪の日は、取り込みで上書きも削除もしない', async () => {
  const db = await dbWithHoliday()
  await db.query(`insert into fsm_holiday_days (branch, date, required_count, source) values
    ('tokyo', '2027-01-16', 5, 'app'), ('osaka', '2027-01-09', 3, 'app')`)
  await db.query(`insert into fsm_holiday_duty (branch, date, slot, name) values
    ('tokyo', '2027-01-16', '外回り1', '平本　篤'), ('osaka', '2027-01-09', '外回り1', '森　久典')`)
  await send(db, ['2027-01'], [
    { date: '2027-01-09', names: [{ slot: '外回り1', name: '阿部　光男' }] },
    { date: '2027-01-16', names: [{ slot: '外回り1', name: '吉沼　亮' }] },
  ])
  assert.deepEqual(await dayRow(db, '2027-01-16'), { required_count: 5, source: 'app' })
  assert.deepEqual((await dutyOn(db, '2027-01-16')).map(r => r.name), ['平本　篤'])
  assert.deepEqual(await daysIn(db, 'osaka'), ['2027-01-09'])
  assert.deepEqual((await dutyOn(db, '2027-01-09', 'osaka')).map(r => r.name), ['森　久典'])
  assert.deepEqual(await daysIn(db), ['2027-01-09', '2027-01-16'])
})
