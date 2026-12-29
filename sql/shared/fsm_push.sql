-- Waypoint の差し戻しの通知を受け取る端末（共有 Supabase bvhfmwrjrrqrpqvlzkyd で流す。Waypoint の DB ではない）
-- 仕様: specification.md 65 章。使うのは中継 fsm-push（sql/shared/functions/fsm-push）だけ
-- 1 台で 1 行。もう一度流しても、登録済みの端末は消えない

create table if not exists public.fsm_push_subscriptions (
  endpoint text primary key,               -- 通知の会社（Google・Apple など）が端末ごとに出す宛先
  email text not null,                     -- 受け取る人（Waypoint のログインのメール・小文字）
  p256dh text not null,                    -- 端末の公開鍵
  auth text not null,                      -- 端末との合言葉
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists fsm_push_subscriptions_email_idx on public.fsm_push_subscriptions (email);

-- 画面からは読み書きさせない（中継の service_role だけ）
alter table public.fsm_push_subscriptions enable row level security;
revoke all on public.fsm_push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.fsm_push_subscriptions to service_role;

notify pgrst, 'reload schema';

-- 確認: rls が true、anon_read と login_read が false なら入っている
select c.relrowsecurity as rls,
       has_table_privilege('anon', c.oid, 'select') as anon_read,
       has_table_privilege('authenticated', c.oid, 'select') as login_read
from pg_class c where c.oid = 'public.fsm_push_subscriptions'::regclass;
