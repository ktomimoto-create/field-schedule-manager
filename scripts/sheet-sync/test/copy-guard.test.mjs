// 前の日のシートをコピーした直後の行動予定表を取り込まない（2026-12-25）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, addStaff, schedulesOn, syncDay, row } from './db.mjs'

const D1 = '2099-01-08'
const D2 = '2099-01-09'
const day = (from, n, result = '') =>
  Array.from({ length: n }, (_, i) => row({ unit: String(from + i), property: `物件${from + i}`, staff: '鈴木', result }))
const alive = (rows) => rows.filter((s) => s.status !== 'cancelled').map((s) => s.unit_number).sort()

async function setup() {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  await syncDay(db, D1, day(1000, 20))
  return db
}

test('前の日のシートをコピーしただけなら何も入れず、書き直したら新しい行だけが入る', async () => {
  const db = await setup()
  // 月間予定表から先に入っていた予定も、待っている間はキャンセルにしない
  await syncDay(db, D2, day(2000, 3), { source: 'monthly' })
  const held = await syncDay(db, D2, [...day(1000, 20, '完了'), { kind: 'header', label: '休暇', staff_name: '鈴木' }])
  assert.equal(held.copy_hold, true)
  assert.equal(held.copy_of, D1)
  assert.equal(held.inserted, 0)
  assert.deepEqual(alive(await schedulesOn(db, D2)), ['2000', '2001', '2002'])
  const run = (await db.query(`select * from fsm_sync_runs where work_date = $1 and source = 'daily'`, [D2])).rows
  assert.equal(run.length, 1)
  assert.match(run[0].error, /コピーしたまま/)

  const res = await syncDay(db, D2, day(2000, 8))
  assert.equal(res.copy_hold, undefined)
  const rows = await schedulesOn(db, D2)
  assert.equal(rows.length, 8) // 前の日の行もキャンセルの行も残らない
  assert.equal(rows.every((s) => s.status === 'confirmed' && s.is_transferred === 1), true)
})

test('消している途中（前の日の行が半分以上残っている）も待つ', async () => {
  const db = await setup()
  assert.equal((await syncDay(db, D2, [...day(1000, 10), ...day(2000, 10)])).copy_hold, true)
  assert.equal((await schedulesOn(db, D2)).length, 0)
})

test('前の日と一部だけ同じ・同じ号機でも対応者が違う・行が少ない日は、今までどおり入る', async () => {
  const db = await setup()
  await addStaff(db, '田中 次郎')
  assert.equal((await syncDay(db, D2, [...day(1000, 6), ...day(2000, 14)])).inserted, 20)
  const db2 = await setup()
  await addStaff(db2, '田中 次郎')
  assert.equal((await syncDay(db2, D2, day(1000, 20).map((r) => ({ ...r, staff_name: '田中' })))).inserted, 20)
  const db3 = await setup()
  assert.equal((await syncDay(db3, D2, day(1000, 4))).inserted, 4)
})

test('一度取り込んだ日は、あとで前の日と重なっても止めない', async () => {
  const db = await setup()
  await syncDay(db, D2, day(2000, 8))
  const res = await syncDay(db, D2, [...day(2000, 8), ...day(1000, 10)])
  assert.equal(res.copy_hold, undefined)
  assert.equal(res.inserted, 10)
})

test('当日になったら、重なっていても取り込む（待ったままにしない）', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  const jst = (offset) => new Date(Date.now() + (9 + 24 * offset) * 3600e3).toISOString().slice(0, 10)
  await syncDay(db, jst(-1), day(1000, 20))
  assert.equal((await syncDay(db, jst(0), day(1000, 20))).inserted, 20)
})

test('試し（dry run）でも待つことが分かり、予定は変えない', async () => {
  const db = await setup()
  assert.equal((await syncDay(db, D2, day(1000, 20), { dryRun: true })).copy_hold, true)
  assert.equal((await schedulesOn(db, D2)).length, 0)
})
