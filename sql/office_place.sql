-- 社外（会社の回線以外）からの利用かを見分ける関数（社外のログインで 6 桁のコードを求めるため）
--
-- 流し方: Supabase の SQL Editor でこのファイルを丸ごと実行する（何度流しても同じ結果になる）。
--   画面（main）より先に流す。流しただけでは、今の画面の動きは何も変わらない。
--
-- 足すもの:
--   - auth_office_networks  … 会社の回線の IP（だれも直接は読めない）
--   - auth_session_places   … ログインを始めた場所（だれも直接は読めない）
--   - auth_session_place()  … ログイン中の端末が社内か（inside / outside / moved / unknown）
--   - auth_network_place()  … ログイン前に、社内からつないでいるか（inside / outside / unknown）
--
-- ★ このリポジトリは公開。会社の IP はこのファイルに書かず、SQL Editor で直接入れる。
--   IP が 1 件も無いあいだは unknown を返し、画面は 6 桁を求めない。

create table if not exists public.auth_office_networks (
  network cidr primary key,
  label text not null,
  created_at timestamptz not null default now()
);
comment on table public.auth_office_networks is '[共通] 会社の回線のグローバル IP。auth_session_place() だけが読む';
alter table public.auth_office_networks enable row level security;
revoke all on public.auth_office_networks from anon, authenticated;

create table if not exists public.auth_session_places (
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  started_inside boolean not null,
  created_at timestamptz not null default now()
);
comment on table public.auth_session_places is '[共通] ログインを始めた場所（社内か）。auth_session_place() だけが読み書きする';
create index if not exists auth_session_places_user_id_idx on public.auth_session_places (user_id);
alter table public.auth_session_places enable row level security;
revoke all on public.auth_session_places from anon, authenticated;

create or replace function public.auth_session_place()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_sid uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_ip inet;
  v_inside boolean;
  v_started_inside boolean;
begin
  if v_uid is null or v_sid is null then
    return 'unknown';
  end if;

  begin
    v_ip := nullif(current_setting('request.headers', true)::json ->> 'cf-connecting-ip', '')::inet;
  exception when others then
    v_ip := null;
  end;
  if v_ip is null or not exists (select 1 from public.auth_office_networks) then
    return 'unknown';
  end if;

  v_inside := exists (select 1 from public.auth_office_networks n where v_ip <<= n.network);

  -- 初めて見るログイン。始めてすぐなら今の場所、前から続いているもの（この仕組みを入れる前など）は
  -- どこで始めたか分からないので社内とみなす（社外で見つかったら、一度だけ入り直してもらう）
  insert into public.auth_session_places (session_id, user_id, started_inside)
  select v_sid, v_uid, v_inside or s.created_at < now() - interval '10 minutes'
  from auth.sessions s
  where s.id = v_sid and s.user_id = v_uid
  on conflict (session_id) do nothing;

  if v_inside then
    return 'inside';
  end if;

  select p.started_inside into v_started_inside
  from public.auth_session_places p
  where p.session_id = v_sid and p.user_id = v_uid;

  return case when v_started_inside then 'moved' else 'outside' end;
end
$$;
revoke execute on function public.auth_session_place() from public, anon;
grant execute on function public.auth_session_place() to authenticated;

create or replace function public.auth_network_place()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ip inet;
begin
  begin
    -- cf-connecting-ip だけを見る（x-forwarded-for は、送る側が好きな値を書き足せる）
    v_ip := nullif(current_setting('request.headers', true)::json ->> 'cf-connecting-ip', '')::inet;
  exception when others then
    v_ip := null;
  end;
  if v_ip is null or not exists (select 1 from public.auth_office_networks) then
    return 'unknown';
  end if;
  return case
    when exists (select 1 from public.auth_office_networks n where v_ip <<= n.network) then 'inside'
    else 'outside'
  end;
end
$$;
comment on function public.auth_network_place() is '[共通] いま会社の回線からつないでいるか。ログイン前に呼ぶ';
revoke execute on function public.auth_network_place() from public;
grant execute on function public.auth_network_place() to anon, authenticated;

-- 画面（PostgREST）に新しい関数をすぐ見せる
notify pgrst, 'reload schema';

-- 確かめ: 2 行出れば入っている
select proname from pg_proc where pronamespace = 'public'::regnamespace and proname in ('auth_session_place', 'auth_network_place') order by 1;

-- 止めたいとき（6 桁も持ち出しの入り直しも、すぐに求めなくなる）:
-- delete from public.auth_office_networks where true;
