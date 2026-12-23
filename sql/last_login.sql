-- last_login.sql
-- マスタ管理（開発者だけの画面）に、スタッフの「最終ログイン」= Waypoint を最後に開いていた（オンラインだった）時刻を出す。
--   2026-12-18 版は auth.users.last_sign_in_at（パスワード・Microsoft で最後にサインインし直した時刻）を出していたが、
--   ログインは保持されるので、毎日開いている人でも何日も前の時刻になっていた（2026-12-22 上田さん「最終ログインって、
--   オンラインだった最後の時刻のことだよ」）。
--   - fsm_last_seen: ログインした人ごとの、最後に Waypoint を開いていた時刻。画面を開いて操作している間、5 分おきに
--     fsm_touch_last_seen() を呼んで自分の行だけを今の時刻にする。表は RLS で閉じ、関数からだけ読み書きする。
--   - fsm_staff_last_logins(): メールと、次のうちいちばん新しい時刻を last_seen_at として返す
--       fsm_last_seen の時刻（まだ記録が無い人だけ、代わりに auth.sessions の最後のトークン更新）/ auth.users.last_sign_in_at
--     呼べるのは開発者だけ: sche_role_sync.sql の fsm_sche_push_allowed()（JWT のメールが
--     fsm_private_settings の em_sche_push_emails にあるか。SQL Editor・service_role も可）で決める。
--     それ以外のログイン（現地対応者・予定管理者）は 42501 で止める。anon は実行権限が無い。
--   前提: sql/sche_role_sync.sql を流してあること（fsm_private_settings と fsm_sche_push_allowed を使う）。
--   仕様: specification.md 42 章 / walkthrough.md 2026-12-18・2026-12-22・2026-12-23
--
-- 流し方: Supabase の SQL Editor でこのファイルを丸ごと実行（何度流しても同じ結果。前の版の上から流してよい）。
-- 確かめ方: select * from public.fsm_staff_last_logins() order by last_seen_at desc nulls last limit 10;

create table if not exists public.fsm_last_seen (
  user_id uuid primary key references auth.users (id) on delete cascade,
  last_seen_at timestamptz not null default now()
);
alter table public.fsm_last_seen enable row level security;
-- ポリシーは作らない（画面からは直接読み書きできない。下の関数からだけ）
revoke all on table public.fsm_last_seen from public, anon, authenticated;

-- 自分（JWT の sub）の最後に開いていた時刻を今にする。ログインしていなければ何もしない
create or replace function public.fsm_touch_last_seen()
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid;
begin
  if v_uid is null or not exists (select 1 from auth.users u where u.id = v_uid) then
    return;
  end if;
  insert into public.fsm_last_seen (user_id, last_seen_at)
  values (v_uid, now())
  on conflict (user_id) do update set last_seen_at = excluded.last_seen_at;
end;
$$;

revoke all on function public.fsm_touch_last_seen() from public, anon;
grant execute on function public.fsm_touch_last_seen() to authenticated;

-- 返す列が 2026-12-18 版から増えたので、作り直す
drop function if exists public.fsm_staff_last_logins();
create function public.fsm_staff_last_logins()
returns table (email text, last_sign_in_at timestamptz, last_seen_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.fsm_sche_push_allowed() then
    raise exception '最終ログインを見られるのは開発者だけです' using errcode = '42501';
  end if;
  return query
    select
      lower(trim(u.email))::text,
      u.last_sign_in_at,
      greatest(
        u.last_sign_in_at,
        -- 記録がある人は記録の時刻だけ。トークンは開いたまま離席していても更新されるので、記録がまだ無い人にだけ使う（2026-12-23）
        coalesce(
          ls.last_seen_at,
          (select max(greatest(s.updated_at, s.refreshed_at at time zone 'utc'))
             from auth.sessions s
            where s.user_id = u.id)
        )
      )
    from auth.users u
    left join public.fsm_last_seen ls on ls.user_id = u.id
    where coalesce(trim(u.email), '') <> '';
end;
$$;

revoke all on function public.fsm_staff_last_logins() from public, anon;
grant execute on function public.fsm_staff_last_logins() to authenticated;

-- 戻すとき:
--   drop function if exists public.fsm_staff_last_logins();
--   drop function if exists public.fsm_touch_last_seen();
--   drop table if exists public.fsm_last_seen;
--   （2026-12-18 版に戻すなら、そのあと git の 2026-12-18 版の last_login.sql を流す）
