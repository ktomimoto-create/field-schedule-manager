// sql/shared/fsm_vehicle_day.sql（共有 Supabase。その日にだれがどの車・バイクを使うか）を PGlite で試す
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const SQL = readFileSync(new URL('../../../sql/shared/fsm_vehicle_day.sql', import.meta.url), 'utf8')

async function db() {
  const d = new PGlite()
  await d.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.fd_ac_vehicles (reg_no text primary key, model text not null default '', base_user text not null default '', funnavi_facility text not null default '');
    create table public.fd_ac_reservations (rsv_no text primary key, facility text not null, starts_at timestamptz not null, ends_at timestamptz not null, purpose text not null default '', status text not null default '');
    insert into public.fd_ac_vehicles values
      ('8991','N-BOX','','N-BOX8991タワーパーキング'),
      ('130','NV100','阿部','NV100130タワーパーキング'),
      ('6416','ALTO','','アルト6416タワーパーキング'),
      ('6692','フォルツァ','阿部',''),
      ('2493','プリウス','中川',''),
      ('9194','PIXIS','','');
    insert into public.fd_ac_reservations values
      ('r1','N-BOX8991タワーパーキング','2026-12-18T08:00+09','2026-12-18T20:00+09','E事業部 池宮使用',''),
      ('r2','NV100130タワーパーキング','2026-12-18T00:00+09','2026-12-19T00:00+09','E事業部',''),
      ('r3','アルト6416タワーパーキング','2026-12-18T12:00+09','2026-12-19T12:00+09','コーポレート本部 唐沢',''),
      ('r4','N-BOX8991タワーパーキング','2026-12-17T09:00+09','2026-12-18T00:00+09','E事業部 池宮使用',''),
      ('r5','本社会議室2A','2026-12-18T14:00+09','2026-12-18T15:00+09','池宮',''),
      ('r6','N-BOX8991タワーパーキング','2026-12-19T08:00+09','2026-12-19T20:00+09','E事業部 池宮 石田',''),
      ('r7','N-BOX8991タワーパーキング','2026-12-18T09:00+09','2026-12-18T10:00+09','E事業部 池宮使用','キャンセル');
  `)
  await d.exec(SQL)
  await d.exec(SQL) // 2 回流しても壊れない
  return d
}
const day = async (d, date, names) =>
  (await d.query(`select reg_no, model, users, funnavi, to_char(starts_at at time zone 'Asia/Tokyo','HH24:MI') as s from public.fsm_vehicle_day($1::date, $2::text[]) order by reg_no, starts_at nulls first`, [date, names])).rows

test('その日の Funnavi の予約は、利用目的に書いてある名簿の苗字を使う人にする', async () => {
  const d = await db()
  const rows = await day(d, '2026-12-18', ['池宮', '阿部', '中川', '石田'])
  const nbox = rows.filter(r => r.reg_no === '8991')
  assert.deepEqual(nbox.map(r => [r.users, r.s, r.funnavi]), [[['池宮'], '08:00', true]])
})

test('利用目的に名簿の名前が無ければ、その車の基本利用者にする（基本利用者も無ければ出さない）', async () => {
  const d = await db()
  const rows = await day(d, '2026-12-18', ['池宮', '阿部', '中川'])
  assert.deepEqual(rows.find(r => r.reg_no === '130').users, ['阿部'])
  assert.equal(rows.find(r => r.reg_no === '6416'), undefined)
})

test('Funnavi に無い車・バイクは、基本利用者が毎日使う（基本利用者が無ければ出さない）', async () => {
  const d = await db()
  const rows = await day(d, '2026-12-20', ['池宮'])
  assert.deepEqual(rows.map(r => [r.reg_no, r.users, r.funnavi, r.s]), [['2493', ['中川'], false, null], ['6692', ['阿部'], false, null]])
})

test('ほかの日にかからない予約・車でない施設・キャンセルの予約は出さない', async () => {
  const d = await db()
  const rows = await day(d, '2026-12-18', ['池宮'])
  assert.equal(rows.filter(r => r.reg_no === '8991').length, 1)
  assert.ok(!rows.some(r => r.model === ''))
})

test('利用目的の文面は返さない。呼べるのは中継（service_role）だけで、表も直接読めない', async () => {
  const d = await db()
  const cols = (await d.query(`select * from public.fsm_vehicle_day('2026-12-18'::date, array['池宮'])`)).fields.map(f => f.name)
  assert.ok(!cols.includes('purpose'))
  const priv = async (role, obj, kind) => (await d.query(`select has_${kind}_privilege($1, $2, $3) as ok`, [role, obj, kind === 'function' ? 'execute' : 'select'])).rows[0].ok
  assert.equal(await priv('anon', 'public.fsm_vehicle_day(date, text[])', 'function'), false)
  assert.equal(await priv('authenticated', 'public.fsm_vehicle_day(date, text[])', 'function'), false)
  assert.equal(await priv('service_role', 'public.fsm_vehicle_day(date, text[])', 'function'), true)
  assert.equal(await priv('anon', 'public.fd_ac_reservations', 'table'), false)
})

test('渡せる名前は 300 件・1 件 20 文字まで', async () => {
  const d = await db()
  await assert.rejects(day(d, '2026-12-18', Array.from({ length: 301 }, (_, i) => `n${i}`)))
  await assert.rejects(day(d, '2026-12-18', ['x'.repeat(21)]))
})
