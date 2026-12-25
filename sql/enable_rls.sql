-- ==============================================================================
-- セキュリティ強化: 全テーブルの RLS（行レベルセキュリティ）有効化とポリシー設定
-- Supabase の「rls_disabled_in_public」警告を完全解消し、データを保護します。
--
-- 方針:
--   1. 全テーブルで RLS を有効化（警告を解消）
--   2. ログイン中のユーザー (authenticated): 閲覧・登録・更新・削除の全操作を許可
--   3. 未ログイン (anon): 何も許可しない（2026-12-25 に閲覧も閉じた。sql/2026-12-25_close_anon_read.sql）
-- ==============================================================================

-- 1. 全対象テーブルの RLS を有効化
alter table public.properties enable row level security;
alter table public.work_types enable row level security;
alter table public.staff enable row level security;
alter table public.audit_logs enable row level security;
alter table public.schedules enable row level security;
alter table public.fc_requests enable row level security;
alter table public.fc_sync_status enable row level security;

-- 2. 既存ポリシーの安全な削除（再実行可能にするためのクリーンアップ）
drop policy if exists "Allow all for authenticated users" on public.properties;
drop policy if exists "Allow all for authenticated users" on public.work_types;
drop policy if exists "Allow all for authenticated users" on public.staff;
drop policy if exists "Allow all for authenticated users" on public.audit_logs;
drop policy if exists "Allow all for authenticated users" on public.schedules;
drop policy if exists "Allow all for authenticated users" on public.fc_requests;
drop policy if exists "Allow all for authenticated users" on public.fc_sync_status;

drop policy if exists "Allow read for anon users" on public.properties;
drop policy if exists "Allow read for anon users" on public.work_types;
drop policy if exists "Allow read for anon users" on public.staff;
drop policy if exists "Allow read for anon users" on public.audit_logs;
drop policy if exists "Allow read for anon users" on public.schedules;
drop policy if exists "Allow read for anon users" on public.fc_requests;
drop policy if exists "Allow read for anon users" on public.fc_sync_status;

-- 3. ログイン済みユーザー（authenticated）: 読み書き・編集・削除を全許可
create policy "Allow all for authenticated users" on public.properties for all to authenticated using (true) with check (true);
create policy "Allow all for authenticated users" on public.work_types for all to authenticated using (true) with check (true);
create policy "Allow all for authenticated users" on public.staff for all to authenticated using (true) with check (true);
create policy "Allow all for authenticated users" on public.audit_logs for all to authenticated using (true) with check (true);
create policy "Allow all for authenticated users" on public.schedules for all to authenticated using (true) with check (true);
create policy "Allow all for authenticated users" on public.fc_requests for all to authenticated using (true) with check (true);
create policy "Allow all for authenticated users" on public.fc_sync_status for all to authenticated using (true) with check (true);

-- 4. 未ログイン（anon）用のポリシーは作らない。表の権限を外す SQL は sql/2026-12-25_close_anon_read.sql
