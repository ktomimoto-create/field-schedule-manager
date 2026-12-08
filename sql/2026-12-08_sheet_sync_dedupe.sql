-- 2026-12-08 の行動予定表の取り込み（14:06）で二重になった予定 7 件を片付ける（1 回だけ・本番）
--
-- 何が起きたか: シートの対応者「原」「佐藤」「塙」（苗字だけ）が名簿で決まらず、
--   手で取り込んであった予定（原 悠介・佐藤 健文・塙 達也、状況フリー）と結び付かずに、
--   担当なしの予定が別に 7 件できた。
-- 何をするか: 取り込みの記録（fsm_sheet_rows）を元の予定へ付け替え、取り込みで足した 7 件を消す。
--   元の予定は担当をそのまま残し、状況はフリー → 確定にそろえる（取り込みの予定は確定・2026-12-08 上田さん）。
-- 先に sql/sheet_sync.sql（名寄せを直した版）を流しておくこと（同じ二重が次の日に起きないように）。
-- 想定と違う状態（誰かが足した 7 件を直した・すでに片付けた等）なら、何も変えずにエラーで止まる。

begin;

create temporary table fsm_dup_pairs (new_id bigint primary key, old_id bigint not null) on commit drop;
insert into fsm_dup_pairs (new_id, old_id) values
  (4129, 4033),  -- ザ・パークハウス 武蔵小杉タワーズ サウス棟A制御 / 原
  (4130, 4039),  -- クレアホームズ船橋 / 佐藤
  (4131, 4040),  -- エクセレントシティ船橋夏見台 / 佐藤
  (4132, 4041),  -- ライオンズヒルズ津田沼弐番館 / 佐藤
  (4138, 4074),  -- レジディア世田谷若林① / 塙
  (4139, 4075),  -- パークホームズ桜新町 / 塙
  (4140, 4076);  -- ピアースコード自由が丘 / 塙

do $$
begin
  if (select count(*) from fsm_dup_pairs p join schedules s on s.id = p.new_id
        where s.date = '2026-12-08' and s.updated_by = 'シート取り込み' and s.staff_id is null) <> 7
     or (select count(*) from fsm_dup_pairs p join schedules n on n.id = p.new_id join schedules o on o.id = p.old_id
           where o.date = '2026-12-08' and o.unit_number = n.unit_number and o.staff_id is not null) <> 7
     or (select count(*) from fsm_sheet_rows m join fsm_dup_pairs p on m.schedule_id = p.new_id) <> 7
     or (select count(*) from fsm_sheet_rows m join fsm_dup_pairs p on m.schedule_id = p.old_id) <> 0 then
    raise exception '想定と違う状態なので中止しました（何も変えていません）';
  end if;
end $$;

update fsm_sheet_rows m set schedule_id = p.old_id from fsm_dup_pairs p where m.schedule_id = p.new_id;
delete from schedules s using fsm_dup_pairs p where s.id = p.new_id;
update schedules s set status = 'confirmed', updated_by = 'シート取り込み', updated_at = now()
  from fsm_dup_pairs p where s.id = p.old_id and s.status = 'free';

commit;

-- 確認: 7 件とも元の予定に付け替わって確定になり、足した 7 件が無いこと（old_linked = 7, old_confirmed = 7, new_left = 0）
select
  (select count(*) from fsm_sheet_rows where schedule_id in (4033, 4039, 4040, 4041, 4074, 4075, 4076)) as old_linked,
  (select count(*) from schedules where id in (4033, 4039, 4040, 4041, 4074, 4075, 4076) and status = 'confirmed') as old_confirmed,
  (select count(*) from schedules where id in (4129, 4130, 4131, 4132, 4138, 4139, 4140)) as new_left;
