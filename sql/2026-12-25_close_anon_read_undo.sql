-- ==============================================================================
-- sql/2026-12-25_close_anon_read.sql を元に戻す（困ったときだけ流す）
-- 流すと、ログインしていない人が 7 つの表を読める状態に戻る（書き込みはできない）
-- ==============================================================================

begin;
set local lock_timeout = '5s';

grant select on public.properties to anon;
grant select on public.work_types to anon;
grant select on public.staff to anon;
grant select on public.audit_logs to anon;
grant select on public.schedules to anon;
grant select on public.fc_requests to anon;
grant select on public.fc_sync_status to anon;

drop policy if exists "Allow read for anon users" on public.properties;
create policy "Allow read for anon users" on public.properties for select to anon using (true);
drop policy if exists "Allow read for anon users" on public.work_types;
create policy "Allow read for anon users" on public.work_types for select to anon using (true);
drop policy if exists "Allow read for anon users" on public.staff;
create policy "Allow read for anon users" on public.staff for select to anon using (true);
drop policy if exists "Allow read for anon users" on public.audit_logs;
create policy "Allow read for anon users" on public.audit_logs for select to anon using (true);
drop policy if exists "Allow read for anon users" on public.schedules;
create policy "Allow read for anon users" on public.schedules for select to anon using (true);
drop policy if exists "Allow read for anon users" on public.fc_requests;
create policy "Allow read for anon users" on public.fc_requests for select to anon using (true);
drop policy if exists "Allow read for anon users" on public.fc_sync_status;
create policy "Allow read for anon users" on public.fc_sync_status for select to anon using (true);

commit;
