-- 共有 Supabase（employee-master と同じプロジェクト bvhfmwrjrrqrpqvlzkyd）で流す。Waypoint の DB ではない。
-- Waypoint のアルコールチェックの画面から、区分の修正・取り消し、名前の紐付け、予約の紐付け、名簿の変更の確認を書き込む。
--
-- なぜ別の関数か: FE動態の書き込みの関数（fd_ac_set_override など）は、共有 Supabase のログインの役割（fd_my_role）を見る。
--   Waypoint のログインは共有 Supabase では「ログインしていない人」になるので使えない。
--   中継 fsm-alcohol-day が Waypoint のログインと役割（予定管理者・開発者）を確かめ、この関数を service_role で呼ぶ。
-- 書く先は FE動態と同じ表。書き方も FE動態の関数と同じなので、どちらで直しても両方の画面に出る。
-- 直した人: 区分の履歴（fd_ac_override_log）に Waypoint の氏名を残す。共有 Supabase に同じメールの人がいれば、その id も残す。
--
-- 呼べるのは service_role だけ（anon・authenticated には実行させない）。fd_ac_ の表・関数・トリガーは変えない。
-- 流し方: SQL Editor で丸ごと実行する（何度流しても同じ結果）。
-- 戻し方: drop function public.fsm_ac_edit(text, jsonb, text, text);

create or replace function public.fsm_ac_edit(p_action text, p_args jsonb, p_email text, p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid;
  v_name   text := left(coalesce(nullif(trim(p_name), ''), trim(p_email), ''), 100);
  v_date   date;
  v_driver text := p_args->>'driver_id';
  v_reason text := trim(coalesce(p_args->>'reason', ''));
  v_source text := p_args->>'source';
  v_raw    text := p_args->>'raw_name';
  v_rsv    text[];
  v_ids    bigint[];
begin
  if v_name = '' then raise exception '直した人が分かりません' using errcode = '22023'; end if;
  select id into v_uid from auth.users where lower(email) = lower(trim(p_email)) limit 1;

  if p_action <> 'ack_changes' and not exists (select 1 from fd_ac_drivers where id = v_driver) then
    raise exception '運転者が見つかりません' using errcode = '22023';
  end if;

  if p_action = 'set_override' then
    v_date := (p_args->>'date')::date;
    if v_reason = '' then raise exception '理由を入力してください' using errcode = '22023'; end if;
    if length(v_reason) > 500 then raise exception '理由が長すぎます' using errcode = '22023'; end if;
    insert into fd_ac_overrides (work_date, driver_id, category, reason, created_by)
    values (v_date, v_driver, p_args->>'category', v_reason, v_uid)
    on conflict (work_date, driver_id) do update
      set category = excluded.category, reason = excluded.reason, created_by = excluded.created_by, updated_at = now();
    -- 履歴はトリガーが書く。service_role では氏名が空になるので、いま書かれた 1 行に入れる
    update fd_ac_override_log set changed_by = v_uid, changed_by_name = v_name
     where id = currval('fd_ac_override_log_id_seq');

  elsif p_action = 'clear_override' then
    v_date := (p_args->>'date')::date;
    delete from fd_ac_overrides where work_date = v_date and driver_id = v_driver;
    if found then
      update fd_ac_override_log set changed_by = v_uid, changed_by_name = v_name
       where id = currval('fd_ac_override_log_id_seq');
    end if;

  elsif p_action = 'link_name' then
    if coalesce(v_raw, '') = '' then raise exception '名前がありません' using errcode = '22023'; end if;
    update fd_ac_name_links set active = false where source = v_source and raw_name = v_raw and active;
    insert into fd_ac_name_links (source, raw_name, driver_id, created_by) values (v_source, v_raw, v_driver, v_uid);

  elsif p_action = 'link_reservations' then
    select array_agg(distinct x) into v_rsv from jsonb_array_elements_text(p_args->'rsv_nos') x;
    if coalesce(cardinality(v_rsv), 0) not between 1 and 200 then raise exception '予約がありません' using errcode = '22023'; end if;
    if (select count(*) from fd_ac_reservations where rsv_no = any (v_rsv)) <> cardinality(v_rsv) then
      raise exception '予約が見つかりません' using errcode = '22023';
    end if;
    insert into fd_ac_rsv_links (rsv_no, driver_id, linked_by)
    select n, v_driver, v_uid from unnest(v_rsv) n
    on conflict (rsv_no) do update set driver_id = excluded.driver_id, linked_by = excluded.linked_by, linked_at = now();

  elsif p_action = 'ack_changes' then
    select array_agg(x::bigint) into v_ids from jsonb_array_elements_text(p_args->'ids') x;
    update fd_ac_driver_changes set acknowledged_at = now(), acknowledged_by = v_uid
     where id = any (v_ids) and acknowledged_at is null;

  else
    raise exception '分からない操作です' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.fsm_ac_edit(text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.fsm_ac_edit(text, jsonb, text, text) to service_role;
