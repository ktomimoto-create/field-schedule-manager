-- 管理者確認（対応者が完了・NG にした予定を、管理者が中身を見て「確認した」にする）
-- 仕様: specification.md 37 章
--
-- 流し方: Supabase の SQL Editor でこのファイルを丸ごと実行する（何度流しても同じ結果になる）。
--   画面（main）を本番に出す前に流す。列が無いまま画面を出すと「確認した」の保存が失敗する。
--
-- 足すもの:
--   - schedules.admin_checked_by（確認した人の名前）・admin_checked_at（確認した時刻）
--   - 結果が変わったら確認を消すトリガー。アプリ・FE（動態管理）・シート取り込みのどこで結果が変わっても、
--     もう一度確認が要るようにする。確認と結果を同じ更新で変えたときは、確認の値をそのまま残す。
-- 既存の列・取り込み（sql/sheet_sync.sql）・FE の RPC（sql/fe_events.sql）は変えない。

alter table public.schedules add column if not exists admin_checked_by text;
alter table public.schedules add column if not exists admin_checked_at timestamptz;

create or replace function public.fsm_clear_admin_check()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.result is distinct from old.result
     and new.admin_checked_at is not distinct from old.admin_checked_at then
    new.admin_checked_by := null;
    new.admin_checked_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists fsm_clear_admin_check on public.schedules;
create trigger fsm_clear_admin_check
  before update of result on public.schedules
  for each row execute function public.fsm_clear_admin_check();
