-- 共有 Supabase（employee-master と同じプロジェクト bvhfmwrjrrqrpqvlzkyd）で流す。Waypoint の DB ではない。
-- その日にだれがどの車・バイクを使うか（Waypoint の表の「移動」と、移動の見込みの車・電車の判断に使う）
-- 仕様: specification.md 43 章
--
-- 元のデータ: FE動態（fe-dotai）が Fun-navi から取り込んでいる fd_ac_reservations と、車両の一覧 fd_ac_vehicles。
--   どちらも FE動態の管理者しか読めない。この関数は、その日の車の使い方だけを返す（予約の利用目的の文面は返さない）。
--
-- 決め方（Waypoint の vehicleUsers.ts・FE動態のアルコールチェックと同じ）:
--   - Fun-navi に載っている車: その日にかかる予約ごとに、利用目的に書いてある苗字（p_names = Waypoint の名簿の苗字）を使う人にする。
--     名前が書いていなければ、その車の基本利用者。基本利用者も無ければ出さない。キャンセルの予約は出さない。
--   - Fun-navi に無い車・バイク（専用車・自家用車）: 基本利用者が毎日使う（starts_at・ends_at は空）。基本利用者が無ければ出さない。
--
-- 流し方: 共有 Supabase の SQL Editor で丸ごと実行する（何度流しても同じ結果）。fd_ac_ の表は変えない。

create or replace function public.fsm_vehicle_day(p_date date, p_names text[])
returns table (reg_no text, model text, users text[], funnavi boolean, starts_at timestamptz, ends_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_from timestamptz := (p_date::timestamp at time zone 'Asia/Tokyo');
  v_to   timestamptz := ((p_date + 1)::timestamp at time zone 'Asia/Tokyo');
  v_names text[] := coalesce(p_names, '{}');
begin
  if coalesce(array_length(v_names, 1), 0) > 300 then
    raise exception 'too many names' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_names) n where length(n) > 20) then
    raise exception 'name too long' using errcode = '22023';
  end if;

  return query
  with named as (
    select v.reg_no, v.model, v.base_user, r.starts_at, r.ends_at,
           array(select distinct n from unnest(v_names) n
                  where n <> '' and position(n in replace(replace(r.purpose, ' ', ''), '　', '')) > 0
                  order by n) as found
      from public.fd_ac_reservations r
      join public.fd_ac_vehicles v on v.funnavi_facility <> '' and v.funnavi_facility = r.facility
     where r.starts_at < v_to and r.ends_at > v_from
       and r.status not like '%キャンセル%'
  )
  select n.reg_no, n.model,
         case when cardinality(n.found) > 0 then n.found else array[n.base_user] end,
         true, n.starts_at, n.ends_at
    from named n
   where cardinality(n.found) > 0 or n.base_user <> ''
  union all
  select v.reg_no, v.model, array[v.base_user], false, null::timestamptz, null::timestamptz
    from public.fd_ac_vehicles v
   where v.funnavi_facility = '' and v.base_user <> '';
end;
$$;

-- 呼ぶのは中継 fsm-vehicle-day（sql/shared/functions/fsm-vehicle-day）だけ
revoke all on function public.fsm_vehicle_day(date, text[]) from public, anon, authenticated;
grant execute on function public.fsm_vehicle_day(date, text[]) to service_role;

-- ロールバック:
--   drop function if exists public.fsm_vehicle_day(date, text[]);
