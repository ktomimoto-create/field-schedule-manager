-- 委託の対応者を、FC の依頼書の業者から入れる
-- 2026-12-29 上田さん「依頼番号入れたら、この対応予定業者が対応者に入れば、委託で表記ゆれ起きないと思うけどどうかな？」「依頼書の対応業者でもいい」
--
-- しくみ
--   1. FC の同期（scripts/sync_fc_requests.py・平日 8〜19 時に 5 分おき）が、依頼書の業者を fc_vendor_visits に書く
--      （日付検索の「協力業者依頼要請状況」。西日本の分だけ。名前は「ALSOK(株) 熊本支社」→「ALSOK熊本」の短い形）
--   2. 書かれるたびに、対応者が空の予定へ業者を入れる（予定を先に入れて、依頼書はあとから作ることが多いため。
--      12/29 の委託 45 件のうち、番号を入れた時点で依頼書があったのは 23 件）
--   画面で依頼番号を入れたときは、画面側がこの表を読んでその場で入れる
--
-- 入れる条件
--   - 大阪の予定で、対応者が空・結果がまだ・取消でない
--     （区分は見ない。画面から対応者を空で追加すると、区分は初期値の「FTS」で入るため）
--   - 依頼番号と、業者が行く日（対応区分の「本日中」「その他 12/29(火)」）の両方が合う
--     （同じ依頼で 21 日は ALSOK神戸・22 日は縄手産業、のように業者が替わることがあるため。
--      12/21〜29 の委託 152 件のうち 147 件は、行く日と予定日が同じ）
--   - 今日から 7 日先まで。予定完了確定した日は変えない
--   - 同じ依頼番号・同じ日の予定が 2 つ以上あるときは入れない（二重に入った予定を、両方とも同じ業者にしないため）
--   手で入れた対応者は上書きしない（違うときは画面に印を出す）
--
-- 実行方法: Supabase Dashboard の SQL Editor に全文を貼って実行（何度流してもよい）。
-- 前提: day_close.sql（fsm_day_closes・fsm_schedule_branch）を流してあること。
-- 今ある表・列は変えない（表 1 つ・関数 2 つ・新しい表へのトリガー 1 つを足すだけ）。
-- 同期のスクリプト・画面は、この SQL の前に入っても困らない（表が無いあいだは何もしない）。

create table if not exists public.fc_vendor_visits (
  refno text not null,            -- 依頼番号（11 桁）
  visit_date text not null,       -- 業者が行く日 YYYY-MM-DD
  vendor text not null,           -- 対応者に入れる短い名前（ALSOK大阪・縄手産業・FTE）
  vendor_fc text,                 -- FC に登録されている名前（ALSOK大阪(株)）
  requested_on text,              -- 依頼書を出した日 YYYY-MM-DD
  synced_at timestamptz not null default now(),
  primary key (refno, visit_date)
);
create index if not exists fc_vendor_visits_date_idx on public.fc_vendor_visits (visit_date);

-- 見られるのはログインした人だけ。書くのは同期（サーバー用のキー）だけ
alter table public.fc_vendor_visits enable row level security;
revoke all on public.fc_vendor_visits from anon, authenticated;
grant select on public.fc_vendor_visits to authenticated;
grant select, insert, update, delete on public.fc_vendor_visits to service_role;
drop policy if exists fc_vendor_visits_select on public.fc_vendor_visits;
create policy fc_vendor_visits_select on public.fc_vendor_visits for select to authenticated using (true);

create or replace function public.fsm_fill_fc_vendors(p_from text, p_to text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  with target as (
    select s.id, v.vendor
    from schedules s
    join fc_vendor_visits v on v.refno = trim(s.request_number) and v.visit_date = s.date
    where s.date between p_from and p_to
      and s.staff_id is null
      and coalesce(trim(s.staff_name), '') = ''
      and coalesce(trim(s.result), '') = ''
      and coalesce(s.status, '') <> 'cancelled'
      and public.fsm_schedule_branch(to_jsonb(s)) = 'osaka'
      and not exists (
        select 1 from fsm_day_closes c where c.work_date = s.date and c.branch = 'osaka'
      )
      and not exists (
        select 1 from schedules o
        where o.id <> s.id and o.date = s.date and trim(o.request_number) = trim(s.request_number)
          and coalesce(o.status, '') <> 'cancelled'
      )
  )
  update schedules s
    set staff_name = t.vendor, division = '委託', updated_by = 'FC依頼書から補完', updated_at = now()
  from target t
  where s.id = t.id;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.fsm_fill_fc_vendors(text, text) from public, anon, authenticated;

-- 同期が業者を書いたら（文ごとに 1 回）、今日から 7 日先までの予定に入れる
create or replace function public.fsm_fill_fc_vendors_after_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  perform public.fsm_fill_fc_vendors(to_char(v_today, 'YYYY-MM-DD'), to_char(v_today + 7, 'YYYY-MM-DD'));
  return null;
exception when others then
  -- 入れられなくても、同期の書き込みは止めない
  raise warning 'fsm_fill_fc_vendors: %', sqlerrm;
  return null;
end;
$$;

revoke all on function public.fsm_fill_fc_vendors_after_sync() from public, anon, authenticated;

drop trigger if exists fsm_fill_fc_vendors_after_sync on public.fc_vendor_visits;
create trigger fsm_fill_fc_vendors_after_sync
  after insert or update on public.fc_vendor_visits
  for each statement execute function public.fsm_fill_fc_vendors_after_sync();

-- 画面・同期がすぐ新しい表を使えるようにする
notify pgrst, 'reload schema';

-- 確認用（true と出れば入っている）
select to_regclass('public.fc_vendor_visits') is not null
   and exists (select 1 from pg_trigger where tgrelid = 'public.fc_vendor_visits'::regclass and tgname = 'fsm_fill_fc_vendors_after_sync') as ok;

-- 戻すとき:
--   drop table if exists public.fc_vendor_visits;
--   drop function if exists public.fsm_fill_fc_vendors_after_sync();
--   drop function if exists public.fsm_fill_fc_vendors(text, text);
