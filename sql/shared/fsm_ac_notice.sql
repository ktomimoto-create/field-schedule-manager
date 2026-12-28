-- 共有 Supabase（employee-master と同じプロジェクト bvhfmwrjrrqrpqvlzkyd）で流す。Waypoint の DB ではない。
-- Waypoint のアルコールチェックの画面から、未測定メールを「送る」「送らない」を決める（2026-12-28）。
--
-- この関数はメールを送らない。FE動態と同じ表 fd_ac_notices の状態を変えるだけで、送るのは今までどおり会社 PC（fe-dotai の sync-3zero.mjs）。
--   会社 PC は「送る予定」（approved）を 1 分ごとに取り出し、もう一度判定して、まだ測っていなければ本人に送る。
-- 二重に送らない理由: 表の主キーが（日・運転者・運転前／運転後）なので、同じものは 1 行しか無い。
--   変えられるのは「行が無い」か「送信待ち」（pending）のときだけ。FE動態と両方で押しても、後から押したほうは断る。
-- 送れるのは今日と前の日（日本時間）だけ。古い送信待ちを後から送ってしまわないため。「送らない」はいつの分でもよい。
--
-- 呼べるのは service_role だけ（中継 fsm-alcohol-day が Waypoint のログインと役割を確かめて呼ぶ）。fd_ac_ の表・関数は変えない。
-- 流し方: SQL Editor で丸ごと実行する（何度流しても同じ結果）。
-- 戻し方: drop function public.fsm_ac_notice(text, date, text, text, text, text);

create or replace function public.fsm_ac_notice(p_action text, p_date date, p_driver_id text, p_timing text, p_email text, p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name  text := left(coalesce(nullif(trim(p_name), ''), trim(p_email), ''), 100);
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  v_n     int;
begin
  if v_name = '' then raise exception '決めた人が分かりません' using errcode = '22023'; end if;
  if p_date is null or p_timing is null or p_timing not in ('before', 'after') then
    raise exception '日付か運転前・運転後が正しくありません' using errcode = '22023';
  end if;

  if p_action = 'notice_send' then
    if p_date not in (v_today, v_today - 1) then
      raise exception '送れるのは今日と前の日の分だけです' using errcode = '22023';
    end if;
    if not exists (select 1 from fd_ac_drivers where id = p_driver_id and coalesce(nullif(notice_email, ''), nullif(email, '')) is not null) then
      raise exception 'この人のメールアドレスが分かりません' using errcode = '22023';
    end if;
    if exists (select 1 from fd_ac_outages where work_date = p_date) then
      raise exception 'スリーゼロが止まっていた日なので送れません' using errcode = '22023';
    end if;
    insert into fd_ac_notices as n (work_date, driver_id, timing, recipient, trial, status, decided_by_name, decided_at)
    values (p_date, p_driver_id, p_timing, '', false, 'approved', v_name, now())
    on conflict (work_date, driver_id, timing) do update
      set status = 'approved', decided_by_name = excluded.decided_by_name, decided_at = excluded.decided_at
      where n.status = 'pending';

  elsif p_action = 'notice_skip' then
    update fd_ac_notices set status = 'skipped', decided_by_name = v_name, decided_at = now()
     where work_date = p_date and driver_id = p_driver_id and timing = p_timing and status = 'pending';

  else
    raise exception '分からない操作です' using errcode = '22023';
  end if;

  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'このメールは、もう送ったか、送るか送らないかが決まっています' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.fsm_ac_notice(text, date, text, text, text, text) from public, anon, authenticated;
grant execute on function public.fsm_ac_notice(text, date, text, text, text, text) to service_role;
