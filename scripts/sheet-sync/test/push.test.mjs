// sql/shared/fsm_push.sql（共有 Supabase。差し戻しの通知を受け取る端末）を PGlite で試す
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const SQL = readFileSync(new URL('../../../sql/shared/fsm_push.sql', import.meta.url), 'utf8')

test('中継（service_role）だけが読み書きでき、画面からは読めない。流し直しても登録は残る', async () => {
  const d = new PGlite()
  // 共有 Supabase は、新しい表の権限を anon・authenticated にも自動で付ける
  await d.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`)
  await d.exec(SQL)
  await d.exec(`set role service_role;
    insert into public.fsm_push_subscriptions (endpoint, email, p256dh, auth) values ('https://a', 'a@example.com', 'p', 'k')
    on conflict (endpoint) do update set email = excluded.email;
    reset role;`)
  const out = await d.exec(SQL)
  assert.deepEqual(out.at(-1).rows, [{ rls: true, anon_read: false, login_read: false }])
  assert.equal((await d.query('select count(*)::int n from public.fsm_push_subscriptions')).rows[0].n, 1)
  for (const role of ['anon', 'authenticated']) {
    await d.exec(`set role ${role}`)
    await assert.rejects(d.query('select * from public.fsm_push_subscriptions'), /permission denied/)
    await assert.rejects(d.query(`insert into public.fsm_push_subscriptions (endpoint, email, p256dh, auth) values ('x','x','x','x')`), /permission denied/)
    await d.exec('reset role')
  }
})
