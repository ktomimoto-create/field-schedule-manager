-- スタッフの権限を Employee Master（共有 Supabase の profiles.sche_role）に書き戻す
--   向き: Waypoint → Employee Master の一方通行。書き戻すのは権限（staff.role）だけ。
--         氏名・メール・社員番号・部署は Employee Master が正本のまま（マスタ管理の「社員マスタ同期」で Waypoint に取り込む）
--   作り: staff の role・email・employee_code が変わったら、トリガーが pg_net で共有 Supabase の
--         rpc/fsm_set_sche_role を呼ぶ（非同期。失敗しても Waypoint の保存は止めない）
--   送る変更: SQL Editor・service_role からの変更と、画面（API）からは開発者が変えたときだけ。
--         今の staff の RLS はログインした人なら誰でも書けるので、現地対応者が API で変えた権限を送らないため（富本さん 2026-12-18）。
--         開発者は staff.role では決めない（それも誰でも書けるため）。fsm_private_settings の em_sche_push_emails（カンマ区切りのメール）で決める。
--         既定は App.tsx の開発者ホワイトリストと同じ 3 人。変えるときは SQL Editor で:
--           update public.fsm_private_settings set value = 'a@fts.co.jp,b@fts.co.jp' where key = 'em_sche_push_emails';
--   相手側: employee-master の supabase/migrations/20261218_fsm_sche_role_sync.sql
--   決定: Obsidian Vault Projects/field-schedule-manager/Decisions/2026-12-18_権限だけをEmployeeMasterに書き戻す
--
-- 流し方（Waypoint の Supabase の SQL Editor）:
--   1. このファイルを丸ごと実行する（何度流しても同じ結果）
--   2. 合言葉を作る:  select public.fsm_new_em_sche_token();
--      合言葉はこの DB の fsm_private_settings にだけしまわれ、返ってくるのはその SHA-256（ハッシュ）だけ。
--      ハッシュを共有 Supabase 側で登録してもらう（employee-master の 20261218_fsm_sche_role_sync.sql の冒頭）。
--      ハッシュは人に渡してよい。合言葉ができるまでは、トリガーは何もしない
--   3. ハッシュが登録されたら、今の権限をまとめて送る（最初の 1 回だけ）:  select public.fsm_push_all_sche_roles();
--   4. 送った結果を見る:  select status_code, content from net._http_response order by created desc limit 20;

create extension if not exists pg_net;
create extension if not exists pgcrypto with schema extensions;

-- 書き戻し先と合言葉。誰からも読めない（トリガーの関数だけが読む）
create table if not exists public.fsm_private_settings (
  key text primary key,
  value text not null
);
alter table public.fsm_private_settings enable row level security;
revoke all on public.fsm_private_settings from public, anon, authenticated;

-- 共有 Supabase の URL と anon キー（どちらも公開のもの。frontend/src/supabaseClient.ts の talkScript と同じ）
insert into public.fsm_private_settings (key, value) values
  ('em_url', 'https://bvhfmwrjrrqrpqvlzkyd.supabase.co'),
  ('em_anon_key', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ2aGZtd3JqcnJxcnBxdmx6a3lkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk1ODIwODcsImV4cCI6MjA4NTE1ODA4N30.MUKx28jIf6j7fVli6PDeUEYrHqRuCrgM7bpqZFjG9JA')
on conflict (key) do update set value = excluded.value;

-- 画面（API）から変えたときに送ってよい人（開発者）。流し直しても、SQL Editor で直した値は残す
insert into public.fsm_private_settings (key, value) values
  ('em_sche_push_emails', 'k_tomimoto@fts.co.jp,k_ueda@fts.co.jp,h_kurokawa@fts.co.jp')
on conflict (key) do nothing;

-- この変更を Employee Master に送ってよいか
--   JWT が無い（SQL Editor・migration・pg_cron）・service_role → 送る
--   ログインした人（authenticated）→ JWT のメールが em_sche_push_emails にあるときだけ送る
--   anon・メールの無い JWT・読めない JWT → 送らない
create or replace function public.fsm_sche_push_allowed()
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_raw text := nullif(current_setting('request.jwt.claims', true), '');
  v_claims jsonb;
  v_role text;
  v_email text;
  v_list text;
begin
  if v_raw is null then return true; end if;
  begin
    v_claims := v_raw::jsonb;
  exception when others then
    return false;
  end;
  v_role := coalesce(v_claims ->> 'role', '');
  if v_role not in ('anon', 'authenticated') then return true; end if;
  if v_role = 'anon' then return false; end if;
  v_email := lower(trim(coalesce(v_claims ->> 'email', '')));
  if v_email = '' then return false; end if;
  select value into v_list from public.fsm_private_settings where key = 'em_sche_push_emails';
  return exists (
    select 1 from unnest(string_to_array(coalesce(v_list, ''), ',')) as e(mail)
    where lower(trim(e.mail)) = v_email
  );
end;
$$;
revoke all on function public.fsm_sche_push_allowed() from public, anon, authenticated;

-- 合言葉を作り直す（SQL Editor から）。合言葉はこの表にだけしまい、返すのはその SHA-256 だけ
create or replace function public.fsm_new_em_sche_token()
returns text
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into public.fsm_private_settings (key, value) values ('em_sche_token', v_token)
    on conflict (key) do update set value = excluded.value;
  return encode(extensions.digest(v_token, 'sha256'), 'hex');
end;
$$;
revoke all on function public.fsm_new_em_sche_token() from public, anon, authenticated;

-- 1 人分を送る（合言葉が無い・送る先が無いときは何もしない）。返り値は pg_net の要求の id（送らなかったら null）
create or replace function public.fsm_push_sche_role(p_employee_code text, p_email text, p_role text)
returns bigint
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_url text;
  v_key text;
  v_token text;
  v_role text := lower(trim(coalesce(p_role, '')));
begin
  if v_role not in ('developer', 'manager', 'staff') then return null; end if;
  if coalesce(trim(p_employee_code), '') = '' and coalesce(trim(p_email), '') = '' then return null; end if;
  select value into v_url from public.fsm_private_settings where key = 'em_url';
  select value into v_key from public.fsm_private_settings where key = 'em_anon_key';
  select value into v_token from public.fsm_private_settings where key = 'em_sche_token';
  if v_url is null or v_key is null or v_token is null then return null; end if;
  return net.http_post(
    url := v_url || '/rest/v1/rpc/fsm_set_sche_role',
    headers := jsonb_build_object('apikey', v_key, 'Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
    body := jsonb_build_object('p_token', v_token, 'p_employee_code', p_employee_code, 'p_email', p_email, 'p_role', v_role)
  );
end;
$$;
revoke all on function public.fsm_push_sche_role(text, text, text) from public, anon, authenticated;

-- staff の権限・メール・社員番号が変わったら送る
create or replace function public.fsm_staff_push_sche_role()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  if tg_op = 'INSERT'
     or new.role is distinct from old.role
     or new.email is distinct from old.email
     or new.employee_code is distinct from old.employee_code then
    if not public.fsm_sche_push_allowed() then
      return new;
    end if;
    begin
      perform public.fsm_push_sche_role(new.employee_code, new.email, new.role);
    exception when others then
      -- 書き戻しに失敗しても、Waypoint の保存は止めない
      raise warning 'fsm_push_sche_role failed: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.fsm_staff_push_sche_role() from public, anon, authenticated;

drop trigger if exists trg_staff_push_sche_role on public.staff;
create trigger trg_staff_push_sche_role
  after insert or update of role, email, employee_code on public.staff
  for each row execute function public.fsm_staff_push_sche_role();

-- 今の権限をまとめて送る（最初の 1 回・合言葉を入れ直したとき）。返り値は送った人数
create or replace function public.fsm_push_all_sche_roles()
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  r record;
  n integer := 0;
begin
  for r in select employee_code, email, role from public.staff loop
    if public.fsm_push_sche_role(r.employee_code, r.email, r.role) is not null then n := n + 1; end if;
  end loop;
  return n;
end;
$$;
revoke all on function public.fsm_push_all_sche_roles() from public, anon, authenticated;

-- ロールバック
-- drop trigger if exists trg_staff_push_sche_role on public.staff;
-- drop function if exists public.fsm_staff_push_sche_role();
-- drop function if exists public.fsm_push_all_sche_roles();
-- drop function if exists public.fsm_push_sche_role(text, text, text);
-- drop function if exists public.fsm_new_em_sche_token();
-- drop function if exists public.fsm_sche_push_allowed();
-- drop table if exists public.fsm_private_settings;
