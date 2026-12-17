// sql/admin_check.sql（管理者確認の列と、結果が変わったら確認を消すトリガー）を PGlite で試す
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { freshDb, addStaff, schedulesOn, syncDay, row } from './db.mjs'

const ADMIN_CHECK_SQL = readFileSync(new URL('../../../sql/admin_check.sql', import.meta.url), 'utf8')

async function dbWithAdminCheck() {
  const db = await freshDb()
  await db.exec(ADMIN_CHECK_SQL)
  await db.exec(ADMIN_CHECK_SQL) // 2 回流しても壊れない
  return db
}

const insertDone = async (db, result = '完了') => {
  const res = await db.query(
    `insert into schedules (date, property_name, result, completed_at, is_transferred) values ('2026-12-16', '物件A', $1, '14:59', 1) returning id`,
    [result])
  return Number(res.rows[0].id)
}
const check = (db, id) => db.query(
  `update schedules set admin_checked_by = '富本 夏瑞', admin_checked_at = '2026-12-16T04:25:00Z' where id = $1`, [id])
const get = async (db, id) => (await db.query(`select result, admin_checked_by, admin_checked_at from schedules where id = $1`, [id])).rows[0]

test('確認した人と時刻を保存できる', async () => {
  const db = await dbWithAdminCheck()
  const id = await insertDone(db)
  await check(db, id)
  const r = await get(db, id)
  assert.equal(r.admin_checked_by, '富本 夏瑞')
  assert.ok(r.admin_checked_at)
})

test('結果が変わると確認が消える（完了→未対応・完了→NG）', async () => {
  const db = await dbWithAdminCheck()
  const a = await insertDone(db)
  await check(db, a)
  await db.query(`update schedules set result = '' where id = $1`, [a])
  assert.equal((await get(db, a)).admin_checked_at, null)
  assert.equal((await get(db, a)).admin_checked_by, null)

  const b = await insertDone(db)
  await check(db, b)
  await db.query(`update schedules set result = 'NG' where id = $1`, [b])
  assert.equal((await get(db, b)).admin_checked_at, null)
})

test('同じ結果を書き直しただけ・ほかの列を直しただけなら確認は残る', async () => {
  const db = await dbWithAdminCheck()
  const id = await insertDone(db)
  await check(db, id)
  await db.query(`update schedules set result = '完了' where id = $1`, [id])
  await db.query(`update schedules set notes = 'メモ' where id = $1`, [id])
  assert.equal((await get(db, id)).admin_checked_by, '富本 夏瑞')
})

test('結果と確認を同じ更新で変えたときは、確認の値を残す', async () => {
  const db = await dbWithAdminCheck()
  const id = await insertDone(db, 'NG')
  await db.query(
    `update schedules set result = '完了', admin_checked_by = '上田', admin_checked_at = '2026-12-16T05:00:00Z' where id = $1`, [id])
  assert.equal((await get(db, id)).admin_checked_by, '上田')
})

test('シート取り込みで結果が入り直しても、同じ結果なら確認は残る', async () => {
  const db = await dbWithAdminCheck()
  await addStaff(db, '平本')
  await syncDay(db, '2026-12-16', [row({ unit: '12345', property: '物件B', staff: '平本', result: '完了' })])
  const [s] = await schedulesOn(db, '2026-12-16')
  await check(db, s.id)
  await syncDay(db, '2026-12-16', [row({ unit: '12345', property: '物件B', staff: '平本', result: '完了' })])
  const [after] = await schedulesOn(db, '2026-12-16')
  assert.equal(after.result, '完了')
  assert.equal(after.admin_checked_by, '富本 夏瑞')
})
