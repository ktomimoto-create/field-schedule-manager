-- LRT の予定の完了時刻（LRT の API は作業の状態だけを返し、完了した時刻を返さないため）
-- 仕様: specification.md 41 章
--
-- 流し方: Supabase の SQL Editor でこのファイルを丸ごと実行する（何度流しても同じ結果になる）。
--   画面より先でも後でもよい。流す前は、画面は LRT の完了時刻を出さないだけで、ほかは今までどおり動く。
--
-- 決め方:
--   - 画面は LRT の予定を 5 分ごとに読み直す。そのたびに昨日・今日の LRT の予定を「まだ」と「完了」に分けて渡す。
--   - 「まだ」を見た予定は seen_open_at を残す。「まだ」を見たことがある予定が「完了」になったのを見た時刻を done_at にする。
--   - 「まだ」を一度も見ていない完了（過去の分・だれも画面を開いていない間に始まって終わった分）には時刻を付けない。
--   - 完了がまだに戻ったら done_at を消す（また完了になったら、その時刻にする）。
--   - だれかが画面を開いていれば、完了してから最大 5 分ほど遅れた時刻になる。
-- 既存の表・関数は変えない。

create table if not exists public.lrt_done_times (
  key text primary key,              -- 'projectId|YYYY-MM-DD|email（小文字）'（画面の lrtDoneKeyOf と同じ）
  seen_open_at timestamptz,          -- 「まだ」を最初に見た時刻
  done_at timestamptz,               -- 「まだ」→「完了」を見た時刻（＝完了時刻）
  updated_at timestamptz not null default now()
);

alter table public.lrt_done_times enable row level security;
revoke all on public.lrt_done_times from public, anon, authenticated;

create or replace function public.fsm_lrt_done_times(p_open text[], p_done text[])
returns table (key text, done_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if coalesce(array_length(p_open, 1), 0) > 500 or coalesce(array_length(p_done, 1), 0) > 500 then
    raise exception 'too many keys' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_open, '{}') || coalesce(p_done, '{}')) k where length(k) > 300) then
    raise exception 'key too long' using errcode = '22023';
  end if;

  -- 「まだ」を見た: 初めてなら記録、完了だったものがまだに戻ったら完了時刻を消す
  insert into public.lrt_done_times as t (key, seen_open_at)
  select distinct k, now() from unnest(coalesce(p_open, '{}')) k where k <> ''
  on conflict (key) do update
    set seen_open_at = coalesce(t.seen_open_at, now()), done_at = null, updated_at = now()
    where t.done_at is not null or t.seen_open_at is null;

  -- 「完了」を見た: 「まだ」を見たことがあり、まだ完了時刻が無いものだけ、今を完了時刻にする
  update public.lrt_done_times t
     set done_at = now(), updated_at = now()
   where t.key = any(coalesce(p_done, '{}'))
     and t.done_at is null
     and t.seen_open_at is not null;

  return query
    select t.key, t.done_at from public.lrt_done_times t
     where t.key = any(coalesce(p_done, '{}')) and t.done_at is not null;
end;
$$;

revoke all on function public.fsm_lrt_done_times(text[], text[]) from public, anon;
grant execute on function public.fsm_lrt_done_times(text[], text[]) to authenticated;

-- ロールバック:
--   drop function if exists public.fsm_lrt_done_times(text[], text[]);
--   drop table if exists public.lrt_done_times;
