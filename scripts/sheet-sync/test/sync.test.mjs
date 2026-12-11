import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, appliedDb, applyCurrent, TOKEN, addStaff, schedulesOn, syncDay, row } from './db.mjs'

const D = '2099-01-10' // トリガーが「今日以降」だけを見るので先の日付にする

test('行動予定表の 1 行が予定として入る（上田さんの既存の動き）', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  const res = await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' })])
  assert.equal(res.inserted, 1)
  const rows = await schedulesOn(db, D)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].staff_name, '鈴木 一郎')
  assert.equal(rows[0].is_transferred, 1)
})

async function openNotices(db, kind) {
  const res = await db.query(`select * from fsm_sheet_notices where kind = $1 and resolved_at is null order by id`, [kind])
  return res.rows
}

test('アプリで対象メンバーから対象外の人に振り替えると「シート記入待ち」が出る', async () => {
  const db = await freshDb()
  const yamada = await addStaff(db, '山田 太郎', { systemManaged: true })
  const suzuki = await addStaff(db, '鈴木 一郎')
  const ins = await db.query(
    `insert into schedules (date, property_name, staff_id, staff_name, created_by, updated_by) values ($1, '物件B', $2, '山田 太郎', 'k@x', 'k@x') returning id`,
    [D, yamada])
  const id = ins.rows[0].id
  assert.equal((await openNotices(db, 'sheet_entry_needed')).length, 0)
  await db.query(`update schedules set staff_id = $1, staff_name = '鈴木 一郎', updated_by = 'k@x' where id = $2`, [suzuki, id])
  const notices = await openNotices(db, 'sheet_entry_needed')
  assert.equal(notices.length, 1)
  assert.equal(Number(notices[0].schedule_id), Number(id))
})

test('アプリで対象外の人の予定を新しく作っても「シート記入待ち」が出る（大阪・同行の子・取り込み自身は出さない）', async () => {
  const db = await freshDb()
  const suzuki = await addStaff(db, '鈴木 一郎')
  await db.query(`insert into schedules (date, property_name, staff_id, updated_by) values ($1, '東京の物件', $2, 'k@x')`, [D, suzuki])
  await db.query(`insert into schedules (date, property_name, staff_id, updated_by, notes) values ($1, '大阪の物件', $2, 'k@x', '[__branch:osaka__]')`, [D, suzuki])
  await db.query(`insert into schedules (date, property_name, staff_id, updated_by, notes) values ($1, '同行の子', $2, 'k@x', '[__parent_id:1__]')`, [D, suzuki])
  await db.query(`insert into schedules (date, property_name, staff_id, updated_by) values ($1, '取り込み', $2, 'シート取り込み')`, [D, suzuki])
  await db.query(`insert into schedules (date, property_name, staff_id, updated_by) values ('2000-01-01', '過去', $1, 'k@x')`, [suzuki])
  const notices = await openNotices(db, 'sheet_entry_needed')
  assert.equal(notices.length, 1)
  assert.match(notices[0].message, /東京の物件/)
})

test('本番に入っている版の上に今の版を流し直しても、取り込み済みの行が残り、2 回流しても壊れない', async () => {
  const db = await appliedDb()
  await addStaff(db, '鈴木 一郎')
  // 本番の今の形（引数 4 つ）で 1 日分を取り込んでおく
  await db.query(`select fsm_sync_sheet_day($1, $2, $3::jsonb, false)`,
    [TOKEN, D, JSON.stringify([row({ unit: '1001', property: '物件A', staff: '鈴木' })])])
  await applyCurrent(db)
  await applyCurrent(db)
  const map = await db.query(`select source, owner from fsm_sheet_rows`)
  assert.deepEqual(map.rows, [{ source: 'daily', owner: 'sheet' }])
  const col = await db.query(`select system_managed from staff`)
  assert.equal(col.rows[0].system_managed, false)
  assert.equal((await schedulesOn(db, D)).length, 1)
})

test('fsm_resolve_notice でお知らせを確認済みにできる', async () => {
  const db = await freshDb()
  await db.query(`select fsm_notice('2099-01-10', 'write_in_daily', null, 'テスト', 'k1')`)
  const [n] = await openNotices(db, 'write_in_daily')
  await db.query(`select fsm_resolve_notice($1)`, [n.id])
  assert.equal((await openNotices(db, 'write_in_daily')).length, 0)
})
