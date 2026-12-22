-- last_login.sql
-- マスタ管理（開発者だけの画面）に、スタッフの最終ログインを出すための読み取り専用の関数。
--   最終ログインは Supabase Auth の auth.users.last_sign_in_at にあり、画面（anon / authenticated）からは直接読めない。
--   security definer の関数で、メールと最終ログインだけを返す。
--   呼べるのは開発者だけ: sche_role_sync.sql の fsm_sche_push_allowed()（JWT のメールが
--   fsm_private_settings の em_sche_push_emails にあるか。SQL Editor・service_role も可）で決める。
--   それ以外のログイン（現地対応者・予定管理者）は 42501 で止める。anon は実行権限が無い。
--   前提: sql/sche_role_sync.sql を流してあること（fsm_private_settings と fsm_sche_push_allowed を使う）。
--   仕様: specification.md 42 章 / walkthrough.md 2026-12-18
--
-- 流し方: Supabase の SQL Editor でこのファイルを丸ごと実行（何度流しても同じ結果）。
-- 確かめ方: select * from public.fsm_staff_last_logins() order by last_sign_in_at desc nulls last limit 10;

create or replace function public.fsm_staff_last_logins()
returns table (email text, last_sign_in_at timestamptz)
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
    select lower(trim(u.email))::text, u.last_sign_in_at
    from auth.users u
    where coalesce(trim(u.email), '') <> '';
end;
$$;

revoke all on function public.fsm_staff_last_logins() from public, anon;
grant execute on function public.fsm_staff_last_logins() to authenticated;

-- 戻すとき:
--   drop function if exists public.fsm_staff_last_logins();
