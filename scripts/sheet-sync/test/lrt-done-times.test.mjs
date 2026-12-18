// sql/lrt_done_times.sql（LRT の完了時刻を、Waypoint が「まだ」→「完了」を見た時刻で残す）を PGlite で試す
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const SQL = readFileSync(new URL('../../../sql/lrt_done_times.sql', import.meta.url), 'utf8')

async function db() {
  const d = new PGlite()
  await d.exec(`create role anon; create role authenticated;`)
  await d.exec(SQL)
  await d.exec(SQL) // 2 回流しても壊れない
  return d
}
const call = async (d, open, done) =>
  Object.fromEntries((await d.query(`select key, done_at from public.fsm_lrt_done_times($1::text[], $2::text[])`, [open, done])).rows.map(r => [r.key, r.done_at]))
const row = async (d, key) => (await d.query(`select seen_open_at, done_at from public.lrt_done_times where key = $1`, [key])).rows[0]

test('まだ → 完了を見たときだけ完了時刻が入り、あとから見直しても変わらない', async () => {
  const d = await db()
  assert.deepEqual(await call(d, ['k1'], []), {})
  assert.ok((await row(d, 'k1')).seen_open_at)
  const first = await call(d, [], ['k1'])
  assert.ok(first.k1 instanceof Date)
  await new Promise(r => setTimeout(r, 20))
  const again = await call(d, [], ['k1'])
  assert.equal(again.k1.getTime(), first.k1.getTime())
})

test('「まだ」を一度も見ていない完了には時刻を付けない（うその時刻を付けない）', async () => {
  const d = await db()
  assert.deepEqual(await call(d, [], ['k2']), {})
  assert.equal(await row(d, 'k2'), undefined)
})

test('完了がまだに戻ったら時刻を消し、また完了になったらその時刻にする', async () => {
  const d = await db()
  await call(d, ['k3'], [])
  const first = (await call(d, [], ['k3'])).k3
  await call(d, ['k3'], [])
  assert.equal((await row(d, 'k3')).done_at, null)
  await new Promise(r => setTimeout(r, 20))
  const second = (await call(d, [], ['k3'])).k3
  assert.ok(second.getTime() > first.getTime())
})

test('ログインした人だけが呼べ、表はだれも直接読めない', async () => {
  const d = await db()
  const priv = async (role, obj, kind) => (await d.query(`select has_${kind}_privilege($1, $2, $3) as ok`, [role, obj, kind === 'function' ? 'execute' : 'select'])).rows[0].ok
  const fn = 'public.fsm_lrt_done_times(text[], text[])'
  assert.equal(await priv('anon', fn, 'function'), false)
  assert.equal(await priv('authenticated', fn, 'function'), true)
  assert.equal(await priv('anon', 'public.lrt_done_times', 'table'), false)
  assert.equal(await priv('authenticated', 'public.lrt_done_times', 'table'), false)
})

test('一度に渡せるキーの数と長さに上限がある', async () => {
  const d = await db()
  await assert.rejects(call(d, Array.from({ length: 501 }, (_, i) => `k${i}`), []))
  await assert.rejects(call(d, ['x'.repeat(301)], []))
})
