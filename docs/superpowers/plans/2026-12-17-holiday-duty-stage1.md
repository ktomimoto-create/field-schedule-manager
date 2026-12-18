# 休日出勤表 第 1 段階（表示） 作業計画

**Goal:** 東京・大阪の月間予定の表で、土日・祝日は休日出勤表の外回りの出勤者だけを出し、同行だけの人を上の欄に出す。

**Spec:** `docs/superpowers/specs/2026-12-17-holiday-duty-design.md`

**Tech Stack:** Supabase（PostgreSQL・PGlite でテスト）、Google Apps Script、React 19 + TypeScript + Vitest

## Global Constraints
- 作業は `develop`。本番（`main`）は富本さんの「本番に適用」まで出さない。
- SQL の本番適用は富本さんが `main` の版を流す。
- コミット前に `frontend` で `npm run build`（型エラー 0）。
- `specification.md`（39 章を書き直す）と `walkthrough.md` を同じコミットで直す。

### Task 1: DB を拠点ごとにする
**Files:** Modify `sql/holiday_duty.sql`、`scripts/sheet-sync/test/holiday-duty.test.mjs`
- [ ] テストを直す: 送った日は `branch = 'tokyo'`・`source = 'sheet'`・`required_count` が入る／`source = 'app'` の日は上書きも削除もしない／大阪の日は消さない
- [ ] 失敗を確かめる → SQL を直す（表に branch・required_count・source、主キー (branch, date)） → 通す

### Task 2: シートの全部の枠と「残」を読む
**Files:** Modify `scripts/sheet-sync/holiday-duty.gs`、`scripts/sheet-sync/test/holiday-parse.test.mjs`
- [ ] テストを直す: ディス・ディス補佐・事務・外回り・他部署を読む（ディスの「大阪」も名前として送る）／A 列「残」の行の数を `required` にする
- [ ] 失敗を確かめる → 直す → 通す

### Task 3: 画面
**Files:** Modify `frontend/src/utils/holidayDuty.ts`、`holidayDuty.test.ts`、`components/CalendarView.tsx`、`App.tsx`
- [ ] テストを足す: 外回り以外の枠はフリーの行に出さない／範囲に日が無い拠点は今までどおり／`holidayCompanions` は出勤する同行だけの人の苗字（マスタに無い人も）
- [ ] 失敗を確かめる → 直す → 通す
- [ ] `CalendarView` に `holidayDutyBranch` を渡し（東京・大阪とも）、休暇・社内予定の欄の先頭に「同行：…」を出す

### Task 4: 確かめる・書く・コミット
- [ ] `npm run build`、vitest、`scripts/sheet-sync` の `npm test`
- [ ] お試しモードで、読み込みを仮のデータにして東京・大阪の表を見る
- [ ] `specification.md` 39 章を書き直し、`walkthrough.md`・`scripts/sheet-sync/README.md` を直してコミット
