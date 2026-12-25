-- ==============================================================================
-- 未ログイン（anon）の読み取りを閉じる（2026-12-25）
--
-- 何をするか:
--   画面の公開キーだけで 7 つの表（予定・名簿・履歴・物件・FC の依頼など）を読めていたのを、読めなくする。
--   ログインした人（authenticated）と、サーバー用のキー（service_role / sb_secret_…）は今までどおり。
--
-- 流す前に:
--   1. PR #192（ログインしてから読む）が本番に出ていること（2026-12-25 に反映済み）
--   2. Authentication で Email のログイン方法を止めてあること。
--      止めていないと、社外の人が自分のメールで登録して authenticated になり、読み書きできてしまう
--
-- 流し方: Supabase の SQL Editor に全部貼って Run。何度流しても同じ結果になる。
--   最後の確認に 1 つでも外れたら、エラーを出して全部を元に戻す（途中の状態では残らない）。
--   うまくいくと 7 行の表が出て、「未ログインで読める」が全部 false、「ログインで読み書きできる」が全部 true になる。
--
-- 影響しないもの（2026-12-25 に呼び方を確かめた）:
--   シート取り込み・休日出勤表（Apps Script は anon キーで security definer の関数だけを呼ぶ）、
--   FC の同期（専用キー）、アルコールチェック（ログインした人のトークンで staff を読む）
-- 影響するもの:
--   開発の画面（npm run dev）のデモログイン。本番のデータは読めなくなる
--
-- 戻し方: sql/2026-12-25_close_anon_read_undo.sql を流す
-- ==============================================================================

begin;

-- 予定を使っている最中に長く待たせない。取れなければエラーで終わるので、もう一度流す
set local lock_timeout = '5s';

-- 1. 未ログイン用の閲覧ポリシーを消す
drop policy if exists "Allow read for anon users" on public.properties;
drop policy if exists "Allow read for anon users" on public.work_types;
drop policy if exists "Allow read for anon users" on public.staff;
drop policy if exists "Allow read for anon users" on public.audit_logs;
drop policy if exists "Allow read for anon users" on public.schedules;
drop policy if exists "Allow read for anon users" on public.fc_requests;
drop policy if exists "Allow read for anon users" on public.fc_sync_status;

-- 2. 表の権限も外す。ポリシーが残っていても読めず、0 件ではなくエラー（42501）で返るようになる
revoke all on public.properties from anon;
revoke all on public.work_types from anon;
revoke all on public.staff from anon;
revoke all on public.audit_logs from anon;
revoke all on public.schedules from anon;
revoke all on public.fc_requests from anon;
revoke all on public.fc_sync_status from anon;

-- 3. 確認。外れていたらエラーにして、ここまでの変更を全部取り消す
do $$
declare
  t text;
begin
  foreach t in array array['properties', 'work_types', 'staff', 'audit_logs', 'schedules', 'fc_requests', 'fc_sync_status'] loop
    if has_any_column_privilege('anon', 'public.' || t, 'select') or has_table_privilege('anon', 'public.' || t, 'insert, update, delete, truncate') then
      raise exception '% に未ログインの権限が残っています（PUBLIC への許可がないか確かめてください）。変更は取り消しました', t;
    end if;
    if not (has_table_privilege('authenticated', 'public.' || t, 'select') and has_table_privilege('authenticated', 'public.' || t, 'insert')
        and has_table_privilege('authenticated', 'public.' || t, 'update') and has_table_privilege('authenticated', 'public.' || t, 'delete')) then
      raise exception '% をログインした人が読み書きできません。変更は取り消しました', t;
    end if;
    if not (select c.relrowsecurity from pg_class c where c.oid = ('public.' || t)::regclass) then
      raise exception '% の RLS が無効です。先に sql/enable_rls.sql を流してください。変更は取り消しました', t;
    end if;
    if not exists (
      select 1 from pg_policies p
      where p.schemaname = 'public' and p.tablename = t and p.cmd = 'ALL' and p.roles && array['authenticated', 'public']::name[]
    ) then
      raise exception '% にログインした人用のポリシーがありません。先に sql/enable_rls.sql を流してください。変更は取り消しました', t;
    end if;
  end loop;
end $$;

commit;

-- 4. 結果の表
select
  t as "表",
  has_any_column_privilege('anon', 'public.' || t, 'select') as "未ログインで読める",
  has_table_privilege('authenticated', 'public.' || t, 'select')
    and has_table_privilege('authenticated', 'public.' || t, 'insert')
    and has_table_privilege('authenticated', 'public.' || t, 'update')
    and has_table_privilege('authenticated', 'public.' || t, 'delete') as "ログインで読み書きできる"
from unnest(array['properties', 'work_types', 'staff', 'audit_logs', 'schedules', 'fc_requests', 'fc_sync_status']) as t;
