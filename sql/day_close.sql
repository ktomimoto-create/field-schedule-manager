-- 予定完了確定（管理者がその日・その拠点の予定を「完了確定」すると、確定を取り消すまで誰もその日の予定を変更できなくなる。管理者も同じ）
-- 依頼: 上田さん（2026-12-18）「当日の予定で、管理者が予定完了確定を押せるようにしたい。押すと管理者以外その日の予定を更新できないようにロックする」
-- 決めたこと（同日に上田さんが選んだもの）:
--   - 拠点ごと（東京・大阪べつ）に確定する
--   - 止めるのは、その日の予定の変更すべて（結果・時刻・内容・追加・削除、FE画面の到着・作業完了、シートからの取り込み）
--   - 確定・取り消しができるのは予定管理者と開発者
--   - 2026-12-21 上田さん「ロックしても変えられた。管理者でもロックを解除してからじゃないとダメにしたい」→ 管理者もトリガーで止める
--
-- 流し方: Supabase の SQL Editor でこのファイルを丸ごと実行する（何度流しても同じ結果になる）。
--   画面（main）は、この表が無いあいだは「完了確定」のボタンを出さない（流す前に画面を出しても壊れない）。
--
-- 作り:
--   - fsm_day_closes: 確定した日（work_date = 'YYYY-MM-DD'）と拠点（tokyo / osaka）。読むのはログインした人だけ、書くのは下の関数だけ
--   - fsm_close_day / fsm_reopen_day: 確定・取り消し（予定管理者と開発者だけ）
--   - schedules のトリガー fsm_guard_day_close: 確定した日・拠点の予定を、画面・アプリから変えようとしたら断る（管理者も。直すときは確定を取り消してから）。
--       中身が変わらない書き直し（更新者・更新時刻だけ）は通す。シートの取り込みは、確定した日にシートの中身が変わったときだけ断られる
--       （fsm_sync_runs にエラーとして残る）。FE の fe_record_event（到着・作業完了）も、予定を書くところで断られて記録ごと戻る。
--   - 管理者かどうか（確定・取り消しに使う）: ログインのメールが開発者の 3 人（画面の App.tsx と同じ）か、staff.role が manager / developer / admin。
--   - トリガーで通すのは SQL Editor・service_role・pg_cron（JWT の role が anon / authenticated 以外、または JWT が無い）だけ
-- 既存の表・関数（schedules・sheet_sync・fe_events・admin_check）は変えない。

create table if not exists public.fsm_day_closes (
  work_date text not null check (work_date ~ '^\d{4}-\d{2}-\d{2}$'),
  branch text not null check (branch in ('tokyo', 'osaka')),
  closed_by text,
  closed_by_email text,
  closed_at timestamptz not null default now(),
  primary key (work_date, branch)
);

alter table public.fsm_day_closes enable row level security;

drop policy if exists fsm_day_closes_select_authenticated on public.fsm_day_closes;
create policy fsm_day_closes_select_authenticated on public.fsm_day_closes
  for select to authenticated using (true);

revoke insert, update, delete on public.fsm_day_closes from anon, authenticated;
grant select on public.fsm_day_closes to authenticated;

-- 予定の拠点（画面の resolveScheduleBranch と同じ: branch 列 → 備考の [__branch:osaka__] → 東京）
create or replace function public.fsm_schedule_branch(p jsonb)
returns text
language sql
immutable
as $$
  select case
    when p ->> 'branch' = 'osaka' then 'osaka'
    when p ->> 'branch' = 'tokyo' then 'tokyo'
    when position('[__branch:osaka__]' in coalesce(p ->> 'notes', '')) > 0 then 'osaka'
    else 'tokyo'
  end
$$;

-- 今の呼び出し元が予定管理者・開発者か（JWT が無い・service_role などは管理側として通す）
create or replace function public.fsm_is_schedule_admin()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_raw text := nullif(current_setting('request.jwt.claims', true), '');
  v_claims jsonb;
  v_role text;
  v_email text;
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
  if v_email = any (array['k_tomimoto@fts.co.jp', 'k_ueda@fts.co.jp', 'h_kurokawa@fts.co.jp']) then return true; end if;
  return exists (
    select 1 from public.staff s
    where s.email is not null
      and lower(trim(s.email)) = v_email
      and lower(trim(coalesce(s.role, ''))) in ('manager', 'developer', 'admin')
  );
end;
$$;

-- 呼び出し元が画面・アプリ（JWT の role が anon / authenticated、または JWT が読めない）か。
-- SQL Editor・service_role・pg_cron は false（確定した日でも直せる。手作業の直しの逃げ道）
create or replace function public.fsm_is_app_caller()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_raw text := nullif(current_setting('request.jwt.claims', true), '');
  v_role text;
begin
  if v_raw is null then return false; end if;
  begin
    v_role := coalesce(v_raw::jsonb ->> 'role', '');
  exception when others then
    return true;
  end;
  return v_role in ('anon', 'authenticated');
end;
$$;

-- 確定した日・拠点の予定を、画面・アプリから変えようとしたら断る（管理者も。直すときは確定を取り消してから）
create or replace function public.fsm_guard_day_close()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_date text;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;

  -- 中身が変わらない書き直し（同じ値・更新者と更新時刻だけ）は通す
  if tg_op = 'UPDATE' and (v_old - 'updated_at' - 'updated_by') = (v_new - 'updated_at' - 'updated_by') then
    return new;
  end if;

  -- 変更前・変更後のどちらかが確定した日・拠点に当たるか（確定した日から別の日へ動かすのも、確定した日へ動かすのも止める）
  select c.work_date into v_date
  from public.fsm_day_closes c
  where (v_old is not null and c.work_date = v_old ->> 'date' and c.branch = public.fsm_schedule_branch(v_old))
     or (v_new is not null and c.work_date = v_new ->> 'date' and c.branch = public.fsm_schedule_branch(v_new))
  limit 1;

  if v_date is not null and public.fsm_is_app_caller() then
    raise exception 'この日（%）の予定は「予定完了確定」しているので、変更できません。', v_date
      using errcode = 'P0001', hint = '直すときは、予定管理者が確定を取り消してから直してください。';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists fsm_guard_day_close on public.schedules;
create trigger fsm_guard_day_close
  before insert or update or delete on public.schedules
  for each row execute function public.fsm_guard_day_close();

-- 確定する（すでに確定していればそのまま。返り値は確定の行）
create or replace function public.fsm_close_day(p_date text, p_branch text)
returns public.fsm_day_closes
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.fsm_day_closes;
  v_email text := lower(trim(coalesce(auth.email(), '')));
  v_name text;
begin
  if not public.fsm_is_schedule_admin() then
    raise exception '予定完了確定は予定管理者だけができます。' using errcode = '42501';
  end if;
  if p_date is null or p_date !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception '日付の形が正しくありません: %', p_date using errcode = '22023';
  end if;
  if p_branch is null or p_branch not in ('tokyo', 'osaka') then
    raise exception '拠点が正しくありません: %', p_branch using errcode = '22023';
  end if;
  select s.name into v_name from public.staff s
  where s.email is not null and lower(trim(s.email)) = v_email
  order by s.id limit 1;
  insert into public.fsm_day_closes (work_date, branch, closed_by, closed_by_email)
  values (p_date, p_branch, coalesce(v_name, nullif(v_email, ''), '管理者'), nullif(v_email, ''))
  on conflict (work_date, branch) do nothing;
  select * into v_row from public.fsm_day_closes where work_date = p_date and branch = p_branch;
  return v_row;
end;
$$;

-- 確定を取り消す（ロックを外す）。取り消したら true、もともと確定していなければ false
create or replace function public.fsm_reopen_day(p_date text, p_branch text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if not public.fsm_is_schedule_admin() then
    raise exception '確定の取り消しは予定管理者だけができます。' using errcode = '42501';
  end if;
  delete from public.fsm_day_closes where work_date = p_date and branch = p_branch;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

revoke all on function public.fsm_is_schedule_admin() from public, anon;
revoke all on function public.fsm_is_app_caller() from public, anon, authenticated;
revoke all on function public.fsm_close_day(text, text) from public, anon;
revoke all on function public.fsm_reopen_day(text, text) from public, anon;
grant execute on function public.fsm_is_schedule_admin() to authenticated;
grant execute on function public.fsm_close_day(text, text) to authenticated;
grant execute on function public.fsm_reopen_day(text, text) to authenticated;

-- 確定・取り消しを、開いているほかの画面へすぐ届ける（リアルタイム）
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'fsm_day_closes'
     ) then
    alter publication supabase_realtime add table public.fsm_day_closes;
  end if;
end;
$$;

-- 確かめ（流したあとに見る）:
--   select * from public.fsm_day_closes order by work_date desc;
--   select tgname from pg_trigger where tgrelid = 'public.schedules'::regclass and tgname = 'fsm_guard_day_close';
