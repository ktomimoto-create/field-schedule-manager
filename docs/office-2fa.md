# 社外のログインで、本人確認と6桁のコードを求める（2026-12-29）

- 流す順番: `sql/office_place.sql` → 会社の回線の登録 → 画面（main）。
- 社内か社外かは、Supabase の関数が接続元の IP で見る（`sql/office_place.sql`）。会社の IP は DB の `auth_office_networks` だけに置く。**リポジトリは公開なので、コード・SQL・文書に書かない**。
- 社外のログイン: Microsoft に `prompt=login` を付けて本人確認を毎回求め（`sessionGate/loginPrompt.ts`）、そのあと認証アプリの6桁（TOTP）を求める。通すまで `App` を出さない（`sessionGate/SessionGate.tsx`）。
- 社内のログイン: どちらも求めない。社内でログインした端末を社外で使ったら、ログアウトして入り直し。
- 操作が無いまま2時間のログアウトは変えない（社内・社外とも。`hooks/useIdleLogout.ts`）。
- 社内か社外かを確かめられないとき（通信の失敗・関数が無い）は、使っている人を締め出さない。ログインのときだけは、本人確認を求める側に倒す。
