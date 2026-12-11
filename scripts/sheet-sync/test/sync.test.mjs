import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, addStaff, schedulesOn, syncDay, row } from './db.mjs'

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
