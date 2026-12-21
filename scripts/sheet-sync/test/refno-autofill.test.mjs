// sql/refno_autofill.sql（FC の依頼から依頼番号を補う関数と、fc_requests のトリガー）を PGlite で試す
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { freshDb } from './db.mjs'

const AUTOFILL_SQL = readFileSync(new URL('../../../sql/refno_autofill.sql', import.meta.url), 'utf8')

// day_close.sql の表と拠点の決め方だけを用意する（本物は auth を使うので PGlite では流さない）
async function dbWithAutofill() {
  const db = await freshDb()
  await db.exec(`
    create table if not exists public.fsm_day_closes (work_date text, branch text, primary key (work_date, branch));
    create or replace function public.fsm_schedule_branch(p jsonb) returns text language sql immutable as $$
      select case when position('[__branch:osaka__]' in coalesce(p->>'notes', '')) > 0 then 'osaka' else 'tokyo' end
    $$;
  `)
  await db.exec(AUTOFILL_SQL)
  await db.exec(AUTOFILL_SQL) // 2 回流しても壊れない
  return db
}
// 関数だけを試すときは、準備で fc_requests に入れるたびに補われないようトリガーを止める
const pauseTrigger = (db) => db.exec(`alter table fc_requests disable trigger fsm_fill_request_numbers_after_fc`)

const jst = (offset) => {
  const d = new Date(Date.now() + 9 * 3600e3)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}
const addSched = async (db, { date, unit, work_type = '障害', request_number = null, status = 'confirmed', result = null }) =>
  Number((await db.query(
    `insert into schedules (date, unit_number, work_type, request_number, status, result, property_name) values ($1,$2,$3,$4,$5,$6,'物件') returning id`,
    [date, unit, work_type, request_number, status, result])).rows[0].id)
const addFc = (db, refno, unit, date) =>
  db.query(`insert into fc_requests (refno, unit_number, request_date) values ($1,$2,$3) on conflict (refno) do update set request_date = excluded.request_date`, [refno, unit, date])
const refnoOf = async (db, id) => (await db.query(`select request_number, updated_by from schedules where id = $1`, [id])).rows[0]
const fill = async (db, from, to) => Number((await db.query(`select public.fsm_fill_request_numbers($1, $2) as n`, [from, to])).rows[0].n)

test('今日の予定は 3 日前〜当日の依頼で、候補が 1 件なら入れる（予定を追加した行も）', async () => {
  const db = await dbWithAutofill()
  await pauseTrigger(db)
  const a = await addSched(db, { date: jst(0), unit: '70826' })
  await addFc(db, '12699990101', '70826', jst(0))
  await addFc(db, '12699990102', '70826', jst(-4)) // 今日の予定では 4 日前は候補にしない
  assert.equal(await fill(db, jst(-7), jst(3)), 1)
  assert.deepEqual(await refnoOf(db, a), { request_number: '12699990101', updated_by: 'FC依頼から補完' })
})

test('過ぎた日の予定は 14 日前までの依頼から補う（後日対応）。15 日前は候補にしない', async () => {
  const db = await dbWithAutofill()
  await pauseTrigger(db)
  const past = await addSched(db, { date: jst(-2), unit: '4273' })
  await addFc(db, '12699990201', '4273', jst(-11))
  const old = await addSched(db, { date: jst(-1), unit: '5555' })
  await addFc(db, '12699990202', '5555', jst(-16))
  const today = await addSched(db, { date: jst(0), unit: '6666' })
  await addFc(db, '12699990203', '6666', jst(-5)) // 今日の予定は 3 日前まで
  assert.equal(await fill(db, jst(-7), jst(3)), 1)
  assert.equal((await refnoOf(db, past)).request_number, '12699990201')
  assert.equal((await refnoOf(db, old)).request_number, null)
  assert.equal((await refnoOf(db, today)).request_number, null)
})

test('候補が 2 件・ほかの予定で使用中・取消・障害以外・確定した日は入れない', async () => {
  const db = await dbWithAutofill()
  await pauseTrigger(db)
  const two = await addSched(db, { date: '2026-12-19', unit: '2010' })
  await addFc(db, '12612190003', '2010', '2026-12-19')
  await addFc(db, '12612190102', '2010', '2026-12-19')
  const used = await addSched(db, { date: '2026-12-19', unit: '751128' })
  await addFc(db, '12612190026', '751128', '2026-12-19')
  await addSched(db, { date: '2026-12-18', unit: '751128', request_number: '12612190026' })
  const cancelled = await addSched(db, { date: '2026-12-19', unit: '1658', status: 'cancelled' })
  const resultCancel = await addSched(db, { date: '2026-12-19', unit: '1658', result: 'キャンセル' })
  const koji = await addSched(db, { date: '2026-12-19', unit: '1658', work_type: '工事' })
  await addFc(db, '12612180384', '1658', '2026-12-18')
  const closed = await addSched(db, { date: '2026-12-20', unit: '70441' })
  await addFc(db, '12612190264', '70441', '2026-12-19')
  await db.query(`insert into fsm_day_closes values ('2026-12-20', 'tokyo')`)
  assert.equal(await fill(db, '2026-12-12', '2026-12-24'), 0)
  for (const id of [two, used, cancelled, resultCancel, koji, closed]) assert.equal((await refnoOf(db, id)).request_number, null)
})

test('同じ依頼に決まる予定が 2 つあれば、どちらにも入れない', async () => {
  const db = await dbWithAutofill()
  await pauseTrigger(db)
  const a = await addSched(db, { date: '2026-12-19', unit: '63418' })
  const b = await addSched(db, { date: '2026-12-20', unit: '63418' })
  await addFc(db, '12612190165', '63418', '2026-12-19')
  assert.equal(await fill(db, '2026-12-12', '2026-12-24'), 0)
  assert.equal((await refnoOf(db, a)).request_number, null)
  assert.equal((await refnoOf(db, b)).request_number, null)
})

test('FC の同期が fc_requests に書くと、直近の予定が補われる（取り込みの行には _refno_auto を付ける）', async () => {
  const db = await dbWithAutofill()
  const yesterday = jst(-1)
  const id = await addSched(db, { date: yesterday, unit: '4273' })
  await db.query(`insert into fsm_sheet_rows (schedule_id, work_date, row_key, kind, synced) values ($1, $2, 'k1', 'row', '{}'::jsonb)`, [id, yesterday])
  await addFc(db, '12699990001', '4273', yesterday)
  assert.equal((await refnoOf(db, id)).request_number, '12699990001')
  const m = (await db.query(`select synced->>'_refno_auto' as a from fsm_sheet_rows where schedule_id = $1`, [id])).rows[0]
  assert.equal(m.a, '12699990001')
})

test('先に 1 件だけ届いて補ったあと、同じ号機の依頼が増えても入れた番号は変えない', async () => {
  const db = await dbWithAutofill()
  const today = jst(0)
  const id = await addSched(db, { date: today, unit: '2010' })
  await addFc(db, '12699990011', '2010', today)
  await addFc(db, '12699990012', '2010', today)
  assert.equal((await refnoOf(db, id)).request_number, '12699990011')
})

test('同じ同期で候補が 2 件届いたら入れない（画面の「要入力」から選ぶ）', async () => {
  const db = await dbWithAutofill()
  const today = jst(0)
  const id = await addSched(db, { date: today, unit: '63418' })
  await db.query(`insert into fc_requests (refno, unit_number, request_date) values ('12699990021','63418',$1), ('12699990022','63418',$1)`, [today])
  assert.equal((await refnoOf(db, id)).request_number, null)
})

test('引取りの予定は補わない（引取りの依頼番号は 2 始まりで、何か月も前の依頼のことが多く、同じ号機の障害の依頼番号が入ってしまうため。2026-12-21）', async () => {
  const db = await dbWithAutofill()
  await pauseTrigger(db)
  const pickup = await addSched(db, { date: jst(-1), unit: '470001', work_type: '引取り' })
  await addFc(db, '12699990901', '470001', jst(-10))
  assert.equal(await fill(db, jst(-7), jst(3)), 0)
  assert.equal((await refnoOf(db, pickup)).request_number, null)
})
