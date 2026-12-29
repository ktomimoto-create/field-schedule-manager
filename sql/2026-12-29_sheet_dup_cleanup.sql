-- 12/14〜12/28・12/29 に残った、行を写したときの重複 29 件を消す（1 回だけ流す）。仕様は specification.md 78 章
-- 対象は一覧で確認した予定だけ（残す予定の id, 余分な予定の id）。消す前に fsm_dup_backup_20261229 に控えを取る。
-- 1 件でも状況が変わっていれば（シートに戻った・記録が付いた・すでに消えた など）、何も消さずに止まる。
-- 流し方: Supabase の SQL Editor でこのファイルを丸ごと実行。取り込みの記録（fsm_sheet_rows）も一緒に消える
do $$
declare
  v_pairs jsonb := '[[4754,4764],[4767,5352],[4786,5422],[4793,5534],[5540,5699],[5776,5807],[5535,5719],[5818,5878],[5866,6063],
    [6022,6164],[6119,6363],[6754,6787],[6766,6786],[6912,6915],[6964,6977],[6956,7068],[6817,6989],[6952,6976],[6962,6990],[6836,6996],
    [7016,7041],[7017,7042],[6980,6999],[6979,6998],[7151,7189],[7136,7190],[6988,6955],[6066,6127],[6935,6940]]';
  v_ids bigint[];
  v_ok bigint[];
  v_n int;
begin
  select array_agg((p->>1)::bigint) into v_ids from jsonb_array_elements(v_pairs) p;
  perform 1 from public.schedules where id = any(v_ids) for update;

  select array_agg(g.id) into v_ok
    from jsonb_array_elements(v_pairs) p
    join public.schedules g on g.id = (p->>1)::bigint
    join public.fsm_sheet_rows gm on gm.schedule_id = g.id
    join public.schedules a on a.id = (p->>0)::bigint
    join public.fsm_sheet_rows am on am.schedule_id = a.id
    where g.status = 'cancelled' and gm.missing_since is not null and gm.owner = 'sheet' and am.missing_since is null
      and g.date = a.date and g.date between '2026-12-14' and '2026-12-29'
      and public.fsm_norm_name(g.unit_number) = public.fsm_norm_name(a.unit_number)
      and coalesce(trim(g.result), '') in ('', coalesce(trim(a.result), ''))
      and coalesce(g.started_at, '') = '' and coalesce(trim(g.report_notes), '') = ''
      and g.send_back_at is null and g.admin_checked_at is null
      and not exists (select 1 from public.fe_events e where e.schedule_id = g.id)
      and not exists (select 1 from public.schedules c where position('[__parent_id:' || g.id || '__]' in coalesce(c.notes, '')) > 0);
  if coalesce(cardinality(v_ok), 0) <> 29 then
    raise exception '条件に合うのが 29 件ではありません（% 件）。何も消していません。合わない id: %', coalesce(cardinality(v_ok), 0),
      (select string_agg(x::text, ', ') from unnest(v_ids) x where not (x = any(coalesce(v_ok, '{}'))));
  end if;

  -- 控え（画面・アプリからは読めない）
  create table public.fsm_dup_backup_20261229 (
    schedule_id bigint primary key, schedule jsonb not null, sheet_row jsonb not null, saved_at timestamptz not null default now());
  alter table public.fsm_dup_backup_20261229 enable row level security;
  revoke all on public.fsm_dup_backup_20261229 from anon, authenticated;
  insert into public.fsm_dup_backup_20261229 (schedule_id, schedule, sheet_row)
    select s.id, to_jsonb(s), to_jsonb(m) from public.schedules s join public.fsm_sheet_rows m on m.schedule_id = s.id where s.id = any(v_ids);

  delete from public.schedules where id = any(v_ids);
  get diagnostics v_n = row_count;
  if v_n <> 29 then raise exception '消した件数が 29 件ではありません（% 件）。元に戻しました', v_n; end if;
end;
$$;

-- 確かめ: backed_up = 29、still_there = 0 なら終わり
select count(*) as backed_up, count(s.id) as still_there
from public.fsm_dup_backup_20261229 b left join public.schedules s on s.id = b.schedule_id;
