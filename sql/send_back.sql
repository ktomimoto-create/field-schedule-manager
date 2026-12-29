-- 差し戻し（管理者が、完了・NG の予定の報告に不備があるときに、コメントを付けて対応者へ返す）
-- 仕様: specification.md 64 章
--
-- 流し方: Supabase の SQL Editor でこのファイルを丸ごと実行する（何度流しても同じ結果になる）。
--   画面（main）は、列がまだ無いあいだは「差し戻す」を出さない（流す前に画面を出しても壊れない）。
--
-- 足すもの（schedules の列だけ。トリガー・関数・権限は変えない）:
--   - send_back_by / send_back_at / send_back_comment … 差し戻した人・時刻・コメント
--   - send_back_fixed_at / send_back_reply           … 対応者が「直しました」を押した時刻・ひとこと
-- 予定完了確定した日の予定は、今までどおり fsm_guard_day_close が止める（差し戻し・直しましたも書けない）。

alter table public.schedules add column if not exists send_back_by text;
alter table public.schedules add column if not exists send_back_at timestamptz;
alter table public.schedules add column if not exists send_back_comment text;
alter table public.schedules add column if not exists send_back_fixed_at timestamptz;
alter table public.schedules add column if not exists send_back_reply text;

-- 画面（PostgREST）に新しい列をすぐ見せる
notify pgrst, 'reload schema';

-- 確かめ: 5 行出れば入っている
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'schedules' and column_name like 'send\_back\_%'
order by column_name;
