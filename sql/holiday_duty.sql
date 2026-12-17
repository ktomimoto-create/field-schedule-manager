-- 休日出勤表（Google スプレッドシート「新_休日出勤表」）の取り込み
-- 仕様: specification.md 39 章
--
-- 流し方: Supabase の SQL Editor でこのファイルを丸ごと実行する（何度流しても同じ結果になる）。
--   先に sql/sheet_sync.sql が入っていること（トークンの確認 fsm_check_token と名寄せ fsm_resolve_staff を使う）。
--
-- 足すもの:
--   - fsm_holiday_days: 休日出勤表に載っている日（拠点ごと。土日・祝日・年末年始）と、その日に必要な人数
--   - fsm_holiday_duty: その日の枠（ディス・事務・外回り・他部署）ごとの人（シートの名前・当てた担当者）
--   - fsm_sync_holiday_duty: Apps Script（scripts/sheet-sync/holiday-duty.gs）から東京の分を月ごとにまとめて送る
--   設計: docs/superpowers/specs/2026-12-17-holiday-duty-design.md（第 2 段階で Waypoint から入れる。そのときは source = 'app'）
-- 既存の表・関数（schedules・sql/sheet_sync.sql）は変えない。シートは読むだけ。

create table if not exists public.fsm_holiday_days (
  branch text not null check (branch in ('tokyo', 'osaka')),
  date text not null,                 -- 'YYYY-MM-DD'（schedules.date と同じ形）
  required_count integer,             -- その日に必要な人数（シートの「残」の行）
  source text not null default 'app' check (source in ('sheet', 'app')), -- sheet: シートから取り込み / app: Waypoint で入れた
  updated_at timestamptz not null default now(),
  primary key (branch, date)
);

create table if not exists public.fsm_holiday_duty (
  branch text not null,
  date text not null,
  slot text not null,                 -- 'ディス' 'ディス補佐' '事務1' '外回り1' '他部署1' など
  name text not null,                 -- シートの名前のまま
  staff_id bigint,                    -- 当てた担当者（当たらなければ null）
  primary key (branch, date, slot),
  foreign key (branch, date) references public.fsm_holiday_days(branch, date) on delete cascade
);

alter table public.fsm_holiday_days enable row level security;
alter table public.fsm_holiday_duty enable row level security;
revoke all on public.fsm_holiday_days from anon, authenticated;
revoke all on public.fsm_holiday_duty from anon, authenticated;
-- 月間予定の表で出勤者だけを出すため、ログインした人は読める（書くのは下の関数だけ）
grant select on public.fsm_holiday_days to authenticated;
grant select on public.fsm_holiday_duty to authenticated;
drop policy if exists fsm_holiday_days_select on public.fsm_holiday_days;
create policy fsm_holiday_days_select on public.fsm_holiday_days for select to authenticated using (true);
drop policy if exists fsm_holiday_duty_select on public.fsm_holiday_duty;
create policy fsm_holiday_duty_select on public.fsm_holiday_duty for select to authenticated using (true);

-- 東京（シート）の取り込み。
-- p_months: 送るタブの月（'YYYY-MM'）。この月の中で p_days に無い東京のシートの日は消す（シートから消えた日）
-- p_days:   [{"date":"2027-01-09","required":9,"names":[{"slot":"外回り1","name":"阿部　光男"}, …]}, …]
-- Waypoint で入れた日（source = 'app'）と大阪の日は、上書きも削除もしない
-- 返り値:   {"days": 入れた日数, "names": 入れた名前の数, "unmatched": [担当者に当たらなかった名前], "skipped_app": Waypoint の日なので飛ばした日数}
create or replace function public.fsm_sync_holiday_duty(p_token text, p_months text[], p_days jsonb, p_dry_run boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_day jsonb;
  v_name jsonb;
  v_date text;
  v_staff bigint;
  v_req integer;
  v_days int := 0;
  v_names int := 0;
  v_skipped int := 0;
  v_unmatched text[] := '{}';
  v_dates text[] := '{}';
begin
  perform fsm_check_token(p_token);

  for v_day in select * from jsonb_array_elements(coalesce(p_days, '[]'::jsonb)) loop
    v_date := v_day->>'date';
    -- 送った月の外の日付は入れない（タブの見出しの読み違いで、ほかの月を消さないように）
    if v_date is null or v_date !~ '^\d{4}-\d{2}-\d{2}$' or not (left(v_date, 7) = any(p_months)) then
      continue;
    end if;
    v_dates := v_dates || v_date;
    if exists (select 1 from fsm_holiday_days where branch = 'tokyo' and date = v_date and source = 'app') then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_days := v_days + 1;
    v_req := case when (v_day->>'required') ~ '^\d+$' then (v_day->>'required')::int else null end;
    if not p_dry_run then
      insert into fsm_holiday_days (branch, date, required_count, source) values ('tokyo', v_date, v_req, 'sheet')
        on conflict (branch, date) do update set required_count = excluded.required_count, updated_at = now();
      delete from fsm_holiday_duty where branch = 'tokyo' and date = v_date;
    end if;
    for v_name in select * from jsonb_array_elements(coalesce(v_day->'names', '[]'::jsonb)) loop
      if coalesce(trim(v_name->>'name'), '') = '' or coalesce(trim(v_name->>'slot'), '') = '' then
        continue;
      end if;
      v_staff := fsm_resolve_staff(v_name->>'name');
      v_names := v_names + 1;
      if v_staff is null then
        v_unmatched := v_unmatched || (v_name->>'name');
      end if;
      if not p_dry_run then
        insert into fsm_holiday_duty (branch, date, slot, name, staff_id)
          values ('tokyo', v_date, v_name->>'slot', v_name->>'name', v_staff)
          on conflict (branch, date, slot) do update set name = excluded.name, staff_id = excluded.staff_id;
      end if;
    end loop;
  end loop;

  if not p_dry_run then
    delete from fsm_holiday_days
      where branch = 'tokyo' and source = 'sheet' and left(date, 7) = any(p_months) and not (date = any(v_dates));
  end if;

  return jsonb_build_object('days', v_days, 'names', v_names, 'skipped_app', v_skipped,
    'unmatched', to_jsonb((select coalesce(array_agg(distinct u), '{}') from unnest(v_unmatched) u)));
end;
$$;

revoke all on function public.fsm_sync_holiday_duty(text, text[], jsonb, boolean) from public;
grant execute on function public.fsm_sync_holiday_duty(text, text[], jsonb, boolean) to anon, authenticated;
