-- 依頼番号の自動補完（FC の依頼一覧 fc_requests から号機で補う）
-- 2026-12-21 上田さん「依頼番号は自動で入るようにして（候補が2件あるときは要入力押したら出てきて選べるように）」
--
-- これまでの補完は「行動予定表の取り込み（sheet_sync.sql）の最後」だけで動いていたため、次の予定は入らなかった。
--   - 土日の依頼: FC の同期（scripts/sync_fc_requests.py）は平日 8〜19 時だけ動くので、土日の依頼は月曜朝まで fc_requests に無い。
--     月曜に依頼が入っても、取り込みは今日・先の日しか回らないので、土日の予定は空のまま残る
--   - 「予定を追加」で入れた予定（シートの行に無い）
-- そこで、FC の同期が fc_requests に書くたび（5 分おき）に、直近の予定を補う。
--
-- 補う条件
--   - 障害・2次・依頼者承認済 の予定で、依頼番号が空・号機あり・取消でない
--     引取りは補わない（2026-12-21 上田さん）。引取りの依頼番号は 2 始まりで、依頼は何か月も前のことが多く fc_requests に無いこともあるため、
--     同じ号機の最近の障害の依頼番号（1 始まり）が入ってしまう（12/14 の引取り 470001・560732 に 12/4 の障害の番号が入った）
--   - FC の依頼で、号機が同じ・ほかの予定（取消を除く）に使われていないもの
--   - 依頼日の範囲: 今日と先の予定は予定日の 3 日前〜当日（取り込みの補完と同じ）。
--     過ぎた日の予定は 14 日前〜当日（後日対応の予定のため。2026-10〜12 の障害 716 件で、依頼日から 3 日以内は 54%・14 日以内は 90%）。
--     今日の予定まで広げると、新しい依頼が同期される前に古い依頼で埋まることがあるので、FC の依頼が出そろった過ぎた日だけにする
--   - 候補が 1 件に決まるときだけ入れる（2 件以上・0 件は空のまま。画面の「要入力」から候補を選ぶ）
--   - 同じ依頼に決まる予定が 2 つ以上あるときも入れない
--   - 予定完了確定した日・拠点は変えない（確定を取り消してから直す運用のまま）
--   - 取り込みの行（fsm_sheet_rows）には _refno_auto を付ける（あとでシートに番号が書かれたらシートを優先する。sheet_sync.sql と同じ）
-- 対象の日付: 今日（JST）の 7 日前〜3 日先
--
-- 実行方法: Supabase Dashboard の SQL Editor に全文を貼って実行（何度流してもよい）。
-- 前提: day_close.sql（fsm_day_closes・fsm_schedule_branch）と sheet_sync.sql（fsm_sheet_rows）を流してあること。
-- 既存の表は変えない。fc_requests に文単位のトリガーを 1 つ足すだけ（同期の書き込みは止めない。失敗しても警告だけ）。

create or replace function public.fsm_fill_request_numbers(p_from text, p_to text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
  v_today text := to_char((now() at time zone 'Asia/Tokyo')::date, 'YYYY-MM-DD');
begin
  with blank as (
    select s.id, trim(s.unit_number) as unit_number, s.date
    from schedules s
    where s.date between p_from and p_to
      and coalesce(trim(s.request_number), '') = ''
      and coalesce(s.status, '') <> 'cancelled'
      and coalesce(s.result, '') <> 'キャンセル'
      and s.work_type in ('障害', '2次', '依頼者承認済') -- 引取りは補わない（上の説明）
      and coalesce(trim(s.unit_number), '') <> ''
      and not exists (
        select 1 from fsm_day_closes c
        where c.work_date = s.date and c.branch = public.fsm_schedule_branch(to_jsonb(s))
      )
  ), cand as (
    select b.id, f.refno
    from blank b
    join fc_requests f on f.unit_number = b.unit_number
    where f.request_date between to_char(b.date::date - case when b.date < v_today then 14 else 3 end, 'YYYY-MM-DD') and b.date
      and not exists (
        select 1 from schedules o where o.request_number = f.refno and coalesce(o.status, '') <> 'cancelled'
      )
  ), one as (
    select id, min(refno) as refno from cand group by id having count(*) = 1
  ), pick as (
    select o.id, o.refno from one o where (select count(*) from one o2 where o2.refno = o.refno) = 1
  ), upd as (
    update schedules s set request_number = p.refno, updated_by = 'FC依頼から補完', updated_at = now()
    from pick p where s.id = p.id
    returning s.id, s.request_number
  ), mark as (
    update fsm_sheet_rows m set synced = m.synced || jsonb_build_object('_refno_auto', u.request_number)
    from upd u where m.schedule_id = u.id
    returning 1
  )
  select count(*) into v_n from upd;
  return v_n;
end;
$$;

revoke all on function public.fsm_fill_request_numbers(text, text) from public, anon, authenticated;

-- FC の同期が fc_requests に書いたら（文ごとに 1 回）直近の予定を補う
create or replace function public.fsm_fill_request_numbers_after_fc()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  perform public.fsm_fill_request_numbers(to_char(v_today - 7, 'YYYY-MM-DD'), to_char(v_today + 3, 'YYYY-MM-DD'));
  return null;
exception when others then
  -- 補完に失敗しても FC の同期は止めない
  raise warning 'fsm_fill_request_numbers: %', sqlerrm;
  return null;
end;
$$;

revoke all on function public.fsm_fill_request_numbers_after_fc() from public, anon, authenticated;

drop trigger if exists fsm_fill_request_numbers_after_fc on public.fc_requests;
create trigger fsm_fill_request_numbers_after_fc
  after insert or update on public.fc_requests
  for each statement execute function public.fsm_fill_request_numbers_after_fc();

-- 流したあと、今あるぶんを一度補う（返り値＝入れた件数）
select public.fsm_fill_request_numbers(
  to_char((now() at time zone 'Asia/Tokyo')::date - 7, 'YYYY-MM-DD'),
  to_char((now() at time zone 'Asia/Tokyo')::date + 3, 'YYYY-MM-DD')
) as filled;

-- 確認用:
--   select tgname from pg_trigger where tgrelid = 'public.fc_requests'::regclass and tgname = 'fsm_fill_request_numbers_after_fc';
