-- 12/24 の行動予定に残った、前の日（12/23）のシートのコピー 77 件を消す（1 回だけ流す）
-- 12/23 14:15:28 に取り込まれ、14:15:42 にシートから消えてキャンセルになった行。だれも触っていないものだけを対象にする。
-- 77 件ちょうどでなければ、何も消さずに止まる（すでに流したあとにもう一度流したときも止まる）。
-- 流し方: Supabase の SQL Editor でこのファイルを丸ごと実行。取り込みの記録（fsm_sheet_rows）も一緒に消える
do $$
declare
  v_ids bigint[];
begin
  select array_agg(s.id) into v_ids
    from public.schedules s
    join public.fsm_sheet_rows m on m.schedule_id = s.id and m.source = 'daily' and m.missing_since is not null
    where s.date = '2026-12-24' and s.status = 'cancelled'
      and s.created_by = 'シート取り込み' and s.updated_by = 'シート取り込み'
      and s.created_at >= timestamptz '2026-12-23 14:15:00+09' and s.created_at < timestamptz '2026-12-23 14:16:00+09'
      and s.updated_at >= timestamptz '2026-12-23 14:15:00+09' and s.updated_at < timestamptz '2026-12-23 14:16:00+09';
  if coalesce(cardinality(v_ids), 0) <> 77 then
    raise exception '対象が 77 件ではありません（% 件）。何も消していません', coalesce(cardinality(v_ids), 0);
  end if;
  delete from public.schedules where id = any(v_ids);
end;
$$;
