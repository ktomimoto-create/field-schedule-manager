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

test('月間予定表から入れた予定は「未移行」で、取り込み元が monthly になる', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  const res = await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' })], { source: 'monthly' })
  assert.equal(res.inserted, 1)
  const [s] = await schedulesOn(db, D)
  assert.equal(s.is_transferred, 0)
  const map = await db.query(`select source, owner from fsm_sheet_rows where schedule_id = $1`, [s.id])
  assert.deepEqual(map.rows[0], { source: 'monthly', owner: 'sheet' })
})

test('行動予定表ができたら、月間から入れた予定を同じ 1 件のまま引き継ぎ、写されなかった予定はキャンセルにする', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  await syncDay(db, D, [
    row({ unit: '1001', property: '物件A', staff: '鈴木' }),
    row({ unit: '1002', property: '物件B', staff: '鈴木' }),
  ], { source: 'monthly' })
  const before = await schedulesOn(db, D)
  const res = await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木', time: '10:00' })], { source: 'daily' })
  assert.equal(res.inserted, 0)
  assert.equal(res.moved_to_daily, 1)
  assert.equal(res.cancelled, 1)
  const after = await schedulesOn(db, D)
  assert.equal(after.length, 2)
  const a = after.find(s => s.unit_number === '1001')
  const b = after.find(s => s.unit_number === '1002')
  assert.equal(a.id, before.find(s => s.unit_number === '1001').id)
  assert.equal(a.is_transferred, 1)
  assert.equal(a.target_time, '10:00')
  assert.equal(b.status, 'cancelled')
  assert.match(b.notes, /行動予定表に無いためキャンセル/)
  const maps = await db.query(`select distinct source from fsm_sheet_rows where work_date = $1`, [D])
  assert.deepEqual(maps.rows.map(r => r.source), ['daily'])
})

test('灰色の行は名残として覚え、取り込みのたびに入れ替える。取り込み済みの予定が灰色になったらキャンセル', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' })], { source: 'monthly' })
  const remnant = { kind: 'remnant', label: '移動済み', moved_to: '1/12', unit_number: '1001', property_name: '物件A', work_type: '障害', staff_name: '1/12へ' }
  const res = await syncDay(db, D, [remnant], { source: 'monthly' })
  assert.equal(res.remnants, 1)
  assert.equal(res.cancelled, 1)
  let rem = await db.query(`select label, moved_to, staff_text, cells->>'property_name' as property from fsm_sheet_remnants where work_date = $1`, [D])
  assert.deepEqual(rem.rows, [{ label: '移動済み', moved_to: '1/12', staff_text: '1/12へ', property: '物件A' }])
  await syncDay(db, D, [], { source: 'monthly' })
  rem = await db.query(`select * from fsm_sheet_remnants where work_date = $1`, [D])
  assert.equal(rem.rows.length, 0)
})

test('シートで対象メンバーに振り替えたら、担当を変えてシステム管理に引き継ぎ、以後のシートの変更は反映しない', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  await addStaff(db, '山田 太郎', { systemManaged: true })
  await syncDay(db, D, [row({ unit: '2001', property: '物件C', staff: '鈴木' })], { source: 'monthly' })
  const res = await syncDay(db, D, [row({ unit: '2001', property: '物件C', staff: '山田' })], { source: 'monthly' })
  assert.equal(res.handed_over, 1)
  let [s] = await schedulesOn(db, D)
  assert.equal(s.staff_name, '山田 太郎')
  const map = await db.query(`select owner from fsm_sheet_rows where schedule_id = $1`, [s.id])
  assert.equal(map.rows[0].owner, 'system')
  assert.equal((await openNotices(db, 'handed_over')).length, 1)

  const res2 = await syncDay(db, D, [row({ unit: '2001', property: '物件C', staff: '山田', description: 'シートで書き換え' })], { source: 'monthly' })
  assert.equal(res2.system_owned, 1)
  ;[s] = await schedulesOn(db, D)
  assert.equal(s.description, null)

  const res3 = await syncDay(db, D, [], { source: 'monthly' })
  assert.equal(res3.cancelled, 0)
  ;[s] = await schedulesOn(db, D)
  assert.equal(s.status, 'confirmed')
})

test('対象メンバーの予定がシートに新しく書かれたら、一度だけ入れてシステム管理にし「システムで入力してください」を出す', async () => {
  const db = await freshDb()
  await addStaff(db, '山田 太郎', { systemManaged: true })
  const res = await syncDay(db, D, [row({ unit: '3001', property: '物件D', staff: '山田' })], { source: 'monthly' })
  assert.equal(res.inserted, 1)
  const [s] = await schedulesOn(db, D)
  const map = await db.query(`select owner from fsm_sheet_rows where schedule_id = $1`, [s.id])
  assert.equal(map.rows[0].owner, 'system')
  assert.equal((await openNotices(db, 'enter_in_system')).length, 1)
})

test('システムで対象外の人に振り替えた予定は、シートに書かれたらシート管理に戻り「シート記入待ち」が消える', async () => {
  const db = await freshDb()
  const suzuki = await addStaff(db, '鈴木 一郎')
  await addStaff(db, '山田 太郎', { systemManaged: true })
  await syncDay(db, D, [row({ unit: '4001', property: '物件E', staff: '山田' })], { source: 'monthly' })
  const [s] = await schedulesOn(db, D)
  await db.query(`update schedules set staff_id = $1, staff_name = '鈴木 一郎', updated_by = 'k@x' where id = $2`, [suzuki, s.id])
  assert.equal((await openNotices(db, 'sheet_entry_needed')).length, 1)
  await syncDay(db, D, [row({ unit: '4001', property: '物件E', staff: '鈴木', description: 'シートに記入' })], { source: 'monthly' })
  const map = await db.query(`select owner from fsm_sheet_rows where schedule_id = $1`, [s.id])
  assert.equal(map.rows[0].owner, 'sheet')
  assert.equal((await openNotices(db, 'sheet_entry_needed')).length, 0)
  const [after] = await schedulesOn(db, D)
  assert.equal(after.description, 'シートに記入')
})

test('試し（dry run）では schedules も名残も変えない', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  const remnant = { kind: 'remnant', label: 'キャンセル', unit_number: '9', property_name: '物件Z', staff_name: 'キャンセル' }
  const res = await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' }), remnant], { source: 'monthly', dryRun: true })
  assert.equal(res.inserted, 1)
  assert.equal(res.remnants, 1)
  assert.equal((await schedulesOn(db, D)).length, 0)
  const rem = await db.query(`select * from fsm_sheet_remnants`)
  assert.equal(rem.rows.length, 0)
})

test('上田さんの Apps Script の今の呼び方（引数 4 つ・名前付き）でも動き、取り込み元は daily になる', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  const res = await db.query(
    `select fsm_sync_sheet_day(p_token => $1, p_date => $2, p_rows => $3::jsonb, p_dry_run => false) as res`,
    [TOKEN, D, JSON.stringify([row({ unit: '1001', property: '物件A', staff: '鈴木' })])])
  assert.equal(res.rows[0].res.source, 'daily')
  const fns = await db.query(`select count(*)::int as n from pg_proc where proname = 'fsm_sync_sheet_day'`)
  assert.equal(fns.rows[0].n, 1) // 古い 4 引数の版が残っていない
})

test('1 行目の読み方（上田さんの PR #11）が残っている: 「吉沼：営業」は入れ替え、かっこの中の名簿の人・時刻でない備考', async () => {
  const db = await freshDb()
  await addStaff(db, '吉沼 一郎')
  await addStaff(db, '下田 二郎')
  await addStaff(db, '畦崎 三郎')
  await syncDay(db, D, [
    { kind: 'header', label: '吉沼', staff_name: '営業', target_time: '', note: '' },
    { kind: 'header', label: 'ALSOK研修', staff_name: '沖縄', target_time: '', note: '下田' },
    { kind: 'header', label: 'フォローアップ面談', staff_name: '畦崎', target_time: '', note: '15時帰社' },
    { kind: 'header', label: '有休', staff_name: '下田', target_time: '', note: '' },
  ])
  const rows = await schedulesOn(db, D)
  const by = (name, wt) => rows.find(s => s.staff_name === name && s.work_type === wt)
  assert.equal(by('吉沼 一郎', '社内').description, '営業')
  assert.equal(by('下田 二郎', '社内').description, 'ALSOK研修（沖縄）')
  assert.equal(by('畦崎 三郎', '社内').notes, '15時帰社')
  assert.ok(by('下田 二郎', '休暇'))
})

test('今日の行が「完了」になると completed_at に「HH:MM」の文字で入る（日時を入れない）', async () => {
  // 2026-12-11 の PR #17 で日時（timestamptz）を文字の列に入れ、その日の取り込みが止まった。その戻りを防ぐ
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
  await syncDay(db, today, [row({ unit: '5001', property: '物件F', staff: '鈴木', result: '' })])
  await syncDay(db, today, [row({ unit: '5001', property: '物件F', staff: '鈴木', result: '完了' })])
  const [s] = await schedulesOn(db, today)
  assert.equal(s.result, '完了')
  assert.match(s.completed_at, /^\d{1,2}:\d{2}$/)

  // 過去の日を流し直したときは、流した時刻を入れない
  const past = '2026-12-01'
  const res = await syncDay(db, past, [row({ unit: '5002', property: '物件G', staff: '鈴木', result: '完了' })])
  assert.equal(res.inserted, 1)
  const [p] = await schedulesOn(db, past)
  assert.equal(p.result, '完了')
  assert.equal(p.completed_at, null)
})

test('行動予定表ができた日に月間予定表へ後から足された行だけを「行動予定表に書いてください」と知らせる', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' })], { source: 'daily' })
  const monthlyRows = [
    row({ unit: '1001', property: '物件A', staff: '鈴木' }),       // 写し済み → 知らせない
    row({ unit: '5005', property: '後から足した物件', staff: '鈴木' }), // 後から → 知らせる
  ]
  const call = () => db.query(`select fsm_check_monthly_locked($1, $2, $3::jsonb) as res`, ['test-token-for-pglite', D, JSON.stringify(monthlyRows)])
  const res = (await call()).rows[0].res
  assert.equal(res.late_rows, 1)
  await call() // 2 回目でもお知らせは増えない
  const notices = await openNotices(db, 'write_in_daily')
  assert.equal(notices.length, 1)
  assert.match(notices[0].message, /後から足した物件/)
  assert.equal((await schedulesOn(db, D)).length, 1)
})

test('行動予定表が取り込まれた日は、月間予定表の取り込みを DB が断り、何も書かない', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' })], { source: 'daily' })
  const count = async () => ({
    s: (await schedulesOn(db, D)).length,
    m: (await db.query(`select count(*)::int as n from fsm_sheet_rows where work_date = $1`, [D])).rows[0].n,
    r: (await db.query(`select count(*)::int as n from fsm_sync_runs where work_date = $1`, [D])).rows[0].n,
  })
  const before = await count()
  const res = await syncDay(db, D, [
    row({ unit: '1001', property: '物件A', staff: '鈴木' }),
    row({ unit: '9009', property: '月間だけの物件', staff: '鈴木' }),
  ], { source: 'monthly' })
  assert.equal(res.locked, true)
  assert.deepEqual(await count(), before)
})

test('行動予定表が無い日の月間予定表の取り込みは今までどおり入る（locked が付かない）', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  const res = await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' })], { source: 'monthly' })
  assert.equal(res.locked, undefined)
  assert.equal(res.inserted, 1)
})
