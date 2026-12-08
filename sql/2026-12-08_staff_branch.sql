-- 名簿（staff）に所属拠点の列を足す（東＝tokyo／西＝osaka）。2026-12-08
-- 画面: マスタ管理の名簿で東／西を選べるようになる（この列が無い間は選べず、全員「東」扱い。黒川さんだけコードで「西」）。
-- 行動予定・月間予定は、ヘッダーで選んだ拠点（東京／大阪）の名簿の人だけを出す（App.tsx の resolveStaffBranch）。
-- 何度流しても同じ結果になる。

alter table public.staff
  add column if not exists branch text not null default 'tokyo';

alter table public.staff drop constraint if exists staff_branch_check;
alter table public.staff
  add constraint staff_branch_check check (branch in ('tokyo', 'osaka'));

-- 今コードで大阪扱いにしている人を、列にも入れる
update public.staff set branch = 'osaka' where lower(email) = 'h_kurokawa@fts.co.jp';

-- 確認
select branch, count(*) from public.staff group by branch order by branch;
