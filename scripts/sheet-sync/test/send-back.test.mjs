// sql/send_back.sql（差し戻しの列）を PGlite で試す
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { freshDb } from './db.mjs'

const sql = name => readFileSync(new URL(`../../../sql/${name}`, import.meta.url), 'utf8')

async function dbWithSendBack() {
  const db = await freshDb()
  await db.exec(sql('admin_check.sql'))
  await db.exec(sql('send_back.sql'))
  await db.exec(sql('send_back.sql')) // 2 回流しても壊れない
  return db
}
const insertDone = async db => Number((await db.query(
  `insert into schedules (date, property_name, result, completed_at, is_transferred) values ('2026-12-29', '物件A', '完了', '14:59', 1) returning id`)).rows[0].id)
const get = async (db, id) => (await db.query(`select * from schedules where id = $1`, [id])).rows[0]

test('5 つの列が入り、今ある予定は差し戻し無しのまま', async () => {
  const db = await freshDb()
  await db.exec(sql('admin_check.sql'))
  const id = await insertDone(db)
  await db.exec(sql('send_back.sql'))
  const r = await get(db, id)
  for (const c of ['send_back_by', 'send_back_at', 'send_back_comment', 'send_back_fixed_at', 'send_back_reply']) assert.equal(r[c], null, c)
  assert.equal(r.result, '完了')
})

test('差し戻す → 直しました → 確認する が、結果を変えずに書ける', async () => {
  const db = await dbWithSendBack()
  const id = await insertDone(db)
  await db.query(`update schedules set admin_checked_by='上田', admin_checked_at=now() where id=$1`, [id])
  await db.query(`update schedules set send_back_by='上田', send_back_at=now(), send_back_comment='部品名を書いてください',
    send_back_fixed_at=null, send_back_reply=null, admin_checked_by=null, admin_checked_at=null where id=$1`, [id])
  let r = await get(db, id)
  assert.equal(r.admin_checked_at, null)
  assert.equal(r.send_back_comment, '部品名を書いてください')
  await db.query(`update schedules set send_back_fixed_at=now(), send_back_reply='書きました', updated_by='平本' where id=$1`, [id])
  await db.query(`update schedules set admin_checked_by='上田', admin_checked_at=now() where id=$1`, [id])
  r = await get(db, id)
  assert.ok(r.admin_checked_at)
  assert.equal(r.send_back_reply, '書きました')
  assert.equal(r.result, '完了')
})

test('結果が変わっても、差し戻しのコメントは残る（消えるのは管理者確認だけ）', async () => {
  const db = await dbWithSendBack()
  const id = await insertDone(db)
  await db.query(`update schedules set send_back_at=now(), send_back_comment='x' where id=$1`, [id])
  await db.query(`update schedules set result='NG' where id=$1`, [id])
  assert.equal((await get(db, id)).send_back_comment, 'x')
})
