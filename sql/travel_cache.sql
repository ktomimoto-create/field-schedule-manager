-- 交通込みの移動時間（Google Routes・渋滞込み）の共有の覚え場所と、1 日の問い合わせ回数の上限。
-- FE動態（fe-dotai）の fd_travel_cache を移したもの。画面は utils/trafficTravel.ts。
-- 流し方: Supabase の SQL Editor でこのファイルを丸ごと実行。何度流しても同じ結果になる。
-- 流していないあいだは、画面は今までどおり直線距離からの見込みで動く（壊れない）。
--
-- 費用を抑える決まり:
--   ・同じ区間・同じ日の移動時間は 1 回だけ問い合わせて、ここに残す（ほかの人・次に開いたときは問い合わせない）
--   ・Google に問い合わせる前に travel_take_quota() で 1 回分を取る。全員の合計で 1 日 150 回（日本時間で数える）まで。
--     150 回を超えた日は、残りの区間を直線距離からの見込みのままにする
--   ・Routes の渋滞込み（Compute Routes Pro）は月 5,000 回まで無料。1 日 150 回なら月 22 日で最大 3,300 回

-- 区間ごとの移動時間。key は「出発の緯度,経度>着く緯度,経度@日付」（緯度経度は小数 4 桁 ≒ 11m）
create table if not exists public.travel_cache (
  key text primary key check (char_length(key) <= 120),
  minutes integer not null check (minutes >= 0 and minutes <= 1440),
  meters integer check (meters is null or meters >= 0),
  created_at timestamptz not null default now()
);

-- 日ごとの問い合わせ回数（日本時間の日付）
create table if not exists public.travel_quota (
  day date primary key,
  used integer not null default 0
);

alter table public.travel_cache enable row level security;
alter table public.travel_quota enable row level security;

drop policy if exists travel_cache_select_authenticated on public.travel_cache;
create policy travel_cache_select_authenticated on public.travel_cache
  for select to authenticated using (true);

-- 直接の書き込みは許さない。書き込みは下の RPC だけ。回数の表は画面からは読まない
revoke all on public.travel_cache from anon;
revoke all on public.travel_quota from anon;
revoke insert, update, delete on public.travel_cache from authenticated;
revoke all on public.travel_quota from authenticated;
grant select on public.travel_cache to authenticated;

-- 1 回分を取る。取れたら true、その日の上限（150 回）に達していたら false。ログインしていなければ false
create or replace function public.travel_take_quota()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used integer;
begin
  if auth.uid() is null then
    return false;
  end if;
  insert into public.travel_quota (day, used)
  values ((now() at time zone 'Asia/Tokyo')::date, 1)
  on conflict (day) do update
    set used = public.travel_quota.used + 1
    where public.travel_quota.used < 150
  returning used into v_used;
  return v_used is not null;
end;
$$;

-- 問い合わせた結果を残す（同じ key が先にあれば何もしない）。90 日より古い行と、60 日より古い回数はついでに消す
create or replace function public.travel_cache_put(
  p_key text,
  p_minutes integer,
  p_meters integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  if p_key is null or char_length(p_key) > 120 or p_minutes is null or p_minutes < 0 or p_minutes > 1440 then
    return;
  end if;
  insert into public.travel_cache (key, minutes, meters)
  values (p_key, p_minutes, case when p_meters is null or p_meters < 0 then null else p_meters end)
  on conflict (key) do nothing;
  delete from public.travel_cache where created_at < now() - interval '90 days';
  delete from public.travel_quota where day < (now() at time zone 'Asia/Tokyo')::date - 60;
end;
$$;

revoke all on function public.travel_take_quota() from public, anon;
revoke all on function public.travel_cache_put(text, integer, integer) from public, anon;
grant execute on function public.travel_take_quota() to authenticated;
grant execute on function public.travel_cache_put(text, integer, integer) to authenticated;

-- 確かめ方（流したあと）:
--   select * from public.travel_quota order by day desc limit 7;   -- 日ごとの問い合わせ回数
--   select count(*) from public.travel_cache;                       -- 覚えている区間の数
