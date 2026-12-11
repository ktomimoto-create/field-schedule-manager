# 月間予定表・行動予定表の自動取り込み（スモール期間） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 東京の「月間予定表」（今月から 3 か月分）と日別の「行動予定表」（今日・明日）を、Google Apps Script から本番 Supabase の `schedules` へ自動で取り込み、スモール対象メンバーの予定はシステム管理に切り替えられるようにする。

**Architecture:** 上田さんの `sql/sheet_sync.sql`（トークンで確かめる `security definer` 関数 `fsm_sync_sheet_day`。**2026-12-08 に本番へ適用、2026-12-11 に main 11a531a の版で流し直し済み**）と `scripts/sheet-sync/sheet-sync.gs`（変更時トリガー＋5 分ごとの見回り）を広げる。SQL は本番に入っている表を作り直さず、同じファイルに「列・表・関数を足す」文を加えて、ファイルを丸ごと流し直せば本番が新しい形になるようにする。DB 側は「取り込み元（monthly/daily）」と「管理元（sheet/system）」を `fsm_sheet_rows` に持ち、名残（灰色の行）とお知らせを新しい表に入れる。Apps Script 側は月間予定表の 2 次元の値を日ごとの行に分ける純粋な関数を足し、日ごとに DB の関数を呼ぶ。アプリは担当者マスタの切り替え・名残の表示・お知らせの帯を足す。

**Tech Stack:** PostgreSQL（Supabase, plpgsql）、Google Apps Script（ES5 相当）、React 19 + TypeScript 6 + Vite 8 + Vitest、テストは Node 24 の `node --test` と PGlite（`@electric-sql/pglite` 0.6.x、WASM の Postgres）

**Spec:** `docs/superpowers/specs/2026-12-08-monthly-sheet-sync-design.md`（土台: `docs/sheet-sync-design.md`）

## Global Constraints

- 作業ブランチは `develop`。`main` へのマージ・プッシュはしない（CLAUDE.md 開発ルール 1）
- 本番の Supabase に SQL を流す・本番データを書き換える操作は、実行前に必ず富本さんに確認する（CLAUDE.md 開発ルール 5）。このプランの中では本番 DB に触らない
- フロントエンドを変えたタスクは、コミット前に `frontend` で `npm run build`（`tsc -b && vite build`）を実行し型エラー 0 件を確認する
- コミットメッセージは Conventional Commits（`feat:` `fix:` `docs:` `refactor:` `style:` `test:`）。末尾に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- パスワード・秘密鍵をコードやドキュメントに書かない。Apps Script のトークンはスクリプトプロパティだけに置く（上田さんの既存の決まり）
- 取り込みは**東京だけ**。シートは**読むだけ**（書き戻しはしない）
- 文言・コメントは日本語で、上田さんの既存ファイルと同じ平易な書き方にそろえる
- 月間予定表のファイル ID: 2026 年 `1OTGDXa3rHkLyMZaTkeQLPOiPLcPMEQP5g2vawdrZ5mY`、2027 年 `1SU861sE1eJPU_i0AwyjV7k-fHe--RvloQIi_q1CqjVY`
- 月間予定表は**今月から 3 か月分**を読む。過去の日付は読まない
- 「フリー」の行は取り込まない（既存の自動の空き表示に任せる）
- **`sql/sheet_sync.sql` は本番に適用済み（2026-12-08、2026-12-11 に main 11a531a で流し直し）。** 本番で何度流し直しても壊れないことが前提:
  - 既存の `create table if not exists` の中身は書き換えない（本番では作り直されないので効かない）。列は `alter table ... add column if not exists` で足す
  - ファイル全体を `begin;` 〜 `commit;` で囲み、途中で失敗したら何も変わらないようにする（関数の作り直しの間に Apps Script が呼んでも、古い関数か新しい関数のどちらかが必ず動く）
  - `fsm_sync_sheet_day` は**常に 1 つだけ**にする。引数が 4 つの古い版を `drop` してから 5 つの版を作る（両方あると、4 つの引数での呼び出しがどちらか決められずに失敗する）。今後この関数を直すときも、この 5 つの版だけを直す
  - 上田さんが dryRunToday の結果を見て `sql/sheet_sync.sql`・`sheet-sync.gs` を直すことがある。作業を始める前に `git fetch origin` で main を確かめ、新しければ develop に取り込んでから始める
- 本番の `schedules.completed_at`・`started_at` は**文字の列**（「14:30」の形）。SQL で書くときは `to_char(now() at time zone 'Asia/Tokyo', 'FMHH24:MI')` を使い、日時（timestamptz）を入れない（PR #17 で日時を入れて、その日の取り込みが止まる不具合になった。#20 で直した）
- `sheet-sync.gs` の上田さんの同期の仕組み（変更時トリガー `onSheetChange`・5 分ごとの見回り `sync`・`LockService`）は変えない。月間予定表の処理は足すだけにする

## File Structure

| ファイル | 役割 |
|---|---|
| `sql/sheet_sync.sql`（変更） | 本番適用済みの版に足す: 列の追加（`alter table`）・表の追加・トリガー・`fsm_sync_sheet_day` の 5 引数版への作り直し・`fsm_check_monthly_locked`・`fsm_resolve_notice`。全体を `begin`/`commit` で囲む |
| `scripts/sheet-sync/package.json`（新規） | DB と読み取りのテストを動かすための最小の設定（PGlite だけ） |
| `scripts/sheet-sync/test/db.mjs`（新規） | PGlite に最小の `staff`・`schedules` を作り `sql/sheet_sync.sql` を流す下準備 |
| `scripts/sheet-sync/test/sync.test.mjs`（新規） | DB 関数のテスト |
| `scripts/sheet-sync/month-parse.gs`（新規） | 月間予定表のタブの値 → 日ごとの行・名残（純粋な関数。Apps Script と Node の両方で動く） |
| `scripts/sheet-sync/test/month-parse.test.mjs`（新規） | 読み取りのテスト（見本の表は自作。実データは使わない） |
| `scripts/sheet-sync/sheet-sync.gs`（変更） | 上田さんの同期（変更時トリガー・見回り）はそのままに、月間予定表の 10 分ごとの取り込み・試し実行・行動予定表の有無の確認を足す |
| `scripts/sheet-sync/README.md`（変更） | 手順の書き直し |
| `frontend/src/types.ts`（変更） | `Staff.system_managed` |
| `frontend/src/components/MasterManagementView.tsx`（変更） | 担当者一覧に「システム入力」の切り替え |
| `frontend/src/utils/sheetSync.ts`（新規） | 名残・お知らせの型と読み込み・まとめ方 |
| `frontend/src/utils/sheetSync.test.ts`（新規） | まとめ方のテスト |
| `frontend/src/hooks/useSheetSync.ts`（新規） | 名残・お知らせを読み込むフック（表が無い間は黙って空） |
| `frontend/src/components/shared/SheetSync.tsx`（新規） | 日のいちばん下の名残の一覧・お知らせの帯 |
| `frontend/src/components/shared/SheetSync.css`（新規） | 上の見た目 |
| `frontend/src/components/shared/SheetSync.test.tsx`（新規） | 上の表示のテスト |
| `frontend/src/components/CalendarView.tsx`（変更） | 表の日ごとの下に名残、上にお知らせの帯 |
| `specification.md`・`walkthrough.md`（変更） | CLAUDE.md 開発ルール 4 |

---

### Task 1: DB のテストの土台（PGlite）

**Files:**
- Create: `scripts/sheet-sync/package.json`
- Create: `scripts/sheet-sync/test/db.mjs`
- Create: `scripts/sheet-sync/test/sync.test.mjs`
- Create: `scripts/sheet-sync/test/fixtures/sheet_sync_applied_2026-12-11.sql`（本番に入っている版の写し）
- Modify: `.gitignore`（無ければ作る）

**Interfaces:**
- Produces: `freshDb(): Promise<PGlite>`（`sql/sheet_sync.sql` を流し、トークン `TOKEN` を登録済み）、`appliedDb(): Promise<PGlite>`（本番に入っている版だけを流した DB）、`applyCurrent(db)`（今の版を流し直す）、`TOKEN`、`addStaff(db, name, { systemManaged }): Promise<number>`、`schedulesOn(db, date): Promise<object[]>`、`syncDay(db, date, rows, opts)`（Task 3 で引数が増える）、`row(fields): object`

- [ ] **Step 1: package.json を作る**

`scripts/sheet-sync/package.json`:

```json
{
  "name": "fsm-sheet-sync-tests",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test test/"
  },
  "devDependencies": {
    "@electric-sql/pglite": "^0.6.2"
  }
}
```

ルートの `.gitignore` に次の 1 行を足す（無ければ作る）:

```
scripts/sheet-sync/node_modules/
```

Run: `cd scripts/sheet-sync; npm install --no-audit --no-fund`
Expected: `added 1 package`（package-lock.json ができる。コミットに含める）

- [ ] **Step 2: 本番に入っている版の写しを置き、下準備のファイルを作る**

本番に入っている版（main 11a531a。2026-12-11 に富本さんが流し直したもの）をそのまま写す。以後このファイルは直さない:

Run: `git show 11a531a:sql/sheet_sync.sql > scripts/sheet-sync/test/fixtures/sheet_sync_applied_2026-12-11.sql`（PowerShell なら `git show 11a531a:sql/sheet_sync.sql | Out-File -Encoding utf8NoBOM scripts/sheet-sync/test/fixtures/sheet_sync_applied_2026-12-11.sql`。PowerShell 5.1 で `utf8NoBOM` が無ければ Git Bash で実行）

`scripts/sheet-sync/test/db.mjs`:

```js
// PGlite（WASM の Postgres）に、本番の schedules・staff のうち取り込みが使う列だけを作り、
// sql/sheet_sync.sql をそのまま流す。本番 DB には触らない。
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const SQL = readFileSync(new URL('../../../sql/sheet_sync.sql', import.meta.url), 'utf8')
// 2026-12-11 に本番へ流し直した版（main 11a531a）。本番に流し直したときに壊れないかを試すためだけに使う
const APPLIED_SQL = readFileSync(new URL('./fixtures/sheet_sync_applied_2026-12-11.sql', import.meta.url), 'utf8')
export const TOKEN = 'test-token-for-pglite'

/** 今の sql/sheet_sync.sql を流した DB */
export async function freshDb() {
  const db = await baseDb()
  await db.exec(SQL)
  await registerToken(db)
  return db
}

/** 本番に入っている版だけを流した DB（このあと applyCurrent で今の版を流し直す） */
export async function appliedDb() {
  const db = await baseDb()
  await db.exec(APPLIED_SQL)
  await registerToken(db)
  return db
}

/** 今の sql/sheet_sync.sql を流し直す（本番での流し直しと同じ） */
export async function applyCurrent(db) {
  await db.exec(SQL)
}

async function registerToken(db) {
  const hash = createHash('sha256').update(TOKEN).digest('hex')
  await db.query(`insert into fsm_ingest_tokens (name, token_hash) values ('test', $1) on conflict (name) do nothing`, [hash])
}

async function baseDb() {
  const db = new PGlite({ extensions: { pgcrypto } })
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema if not exists extensions;
    create table public.staff (
      id bigint generated by default as identity primary key,
      name text not null, email text, default_course text, is_active integer default 1,
      role text, employee_code text
    );
    create table public.schedules (
      id bigint generated by default as identity primary key,
      date text not null, status text default 'confirmed', division text, type text, box text,
      unit_number text, property_name text, work_type text, description text, target_time text,
      time_limit text, staff_id bigint, staff_name text, area text, prefecture text, transport text,
      co_worker text, request_number text, course text, result text, started_at text, completed_at text, notes text,
      disorder_type text, level text, level_3 text, sort_order integer,
      is_transferred integer not null default 0, created_by text, updated_by text, updated_at timestamptz
    );
  `)
  return db
}

export async function addStaff(db, name, { systemManaged = false } = {}) {
  const res = await db.query(`insert into staff (name) values ($1) returning id`, [name])
  const id = res.rows[0].id
  if (systemManaged) await db.query(`update staff set system_managed = true where id = $1`, [id])
  return Number(id)
}

export async function schedulesOn(db, date) {
  const res = await db.query(`select * from schedules where date = $1 order by id`, [date])
  return res.rows
}

export async function syncDay(db, date, rows, { dryRun = false } = {}) {
  const res = await db.query(`select fsm_sync_sheet_day($1, $2, $3::jsonb, $4) as res`,
    [TOKEN, date, JSON.stringify(rows), dryRun])
  return res.rows[0].res
}

/** シートの 1 行（取り込みに送る形） */
export function row({ unit = '', property = '', staff = '', workType = '障害', description = '', time = '', result = '', notes = '' } = {}) {
  return {
    kind: 'row', unit_number: unit, property_name: property, staff_name: staff,
    work_type: workType, description, target_time: time, result, notes,
  }
}
```

- [ ] **Step 3: いまの関数が動くことを確かめるテストを書く**

`scripts/sheet-sync/test/sync.test.mjs`:

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, addStaff, schedulesOn, syncDay, row } from './db.mjs'

const D = '2099-01-10' // トリガーが「今日以降」だけを見るので先の日付にする

test('行動予定表の 1 行が予定として入る（上田さんの既存の動き）', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  const res = await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' })])
  assert.equal(res.inserted, 1)
  const rows = await schedulesOn(db, D)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].staff_name, '鈴木 一郎')
  assert.equal(rows[0].is_transferred, 1)
})
```

- [ ] **Step 4: テストを動かす**

Run: `cd scripts/sheet-sync; npm test`
Expected: PASS（1 件）。もし `create role` や `pgcrypto` で失敗したら、エラー文を読んで `db.mjs` の下準備だけを直す（`sql/sheet_sync.sql` は変えない）

- [ ] **Step 5: Commit**

```bash
git add .gitignore scripts/sheet-sync/package.json scripts/sheet-sync/package-lock.json scripts/sheet-sync/test/db.mjs scripts/sheet-sync/test/sync.test.mjs scripts/sheet-sync/test/fixtures/sheet_sync_applied_2026-12-11.sql
git commit -m "test: シート取り込みの DB 関数を PGlite で試す土台を追加"
```

---

### Task 2: 表・列・トリガーを足す

**Files:**
- Modify: `sql/sheet_sync.sql`（`fsm_sheet_rows`・`fsm_sync_runs` の定義、RLS の段落の後ろ）
- Test: `scripts/sheet-sync/test/sync.test.mjs`

**Interfaces:**
- Produces:
  - `staff.system_managed boolean not null default false`
  - `fsm_sheet_rows.source text`（`'monthly'|'daily'`）、`fsm_sheet_rows.owner text`（`'sheet'|'system'`）、`fsm_sync_runs.source text`
  - 表 `fsm_sheet_remnants(id, work_date, source, label, moved_to, unit_number, property_name, work_type, staff_text, cells, sort_order, synced_at)`（`cells` はシートの行の各欄の jsonb）
  - 表 `fsm_sheet_notices(id, created_at, work_date, kind, schedule_id, message, dedupe_key unique, resolved_at)`。`kind` は `'write_in_daily'|'enter_in_system'|'handed_over'|'sheet_entry_needed'`
  - 関数 `fsm_check_token(p_token text) returns text`、`fsm_notice(p_date text, p_kind text, p_schedule_id bigint, p_message text, p_dedupe text) returns void`、`fsm_resolve_notice(p_id bigint) returns void`（ログインした人が呼べる）
  - トリガー `fsm_schedules_staff_change`（`schedules` の追加・`staff_id` の変更で「シート記入待ち」を出す）

- [ ] **Step 1: 失敗するテストを書く**

`scripts/sheet-sync/test/sync.test.mjs` の `./db.mjs` からの `import` の行を `import { freshDb, appliedDb, applyCurrent, TOKEN, addStaff, schedulesOn, syncDay, row } from './db.mjs'` に変え、末尾に足す:

```js
async function openNotices(db, kind) {
  const res = await db.query(`select * from fsm_sheet_notices where kind = $1 and resolved_at is null order by id`, [kind])
  return res.rows
}

test('アプリで対象メンバーから対象外の人に振り替えると「シート記入待ち」が出る', async () => {
  const db = await freshDb()
  const yamada = await addStaff(db, '山田 太郎', { systemManaged: true })
  const suzuki = await addStaff(db, '鈴木 一郎')
  const ins = await db.query(
    `insert into schedules (date, property_name, staff_id, staff_name, created_by, updated_by) values ($1, '物件B', $2, '山田 太郎', 'k@x', 'k@x') returning id`,
    [D, yamada])
  const id = ins.rows[0].id
  assert.equal((await openNotices(db, 'sheet_entry_needed')).length, 0)
  await db.query(`update schedules set staff_id = $1, staff_name = '鈴木 一郎', updated_by = 'k@x' where id = $2`, [suzuki, id])
  const notices = await openNotices(db, 'sheet_entry_needed')
  assert.equal(notices.length, 1)
  assert.equal(Number(notices[0].schedule_id), Number(id))
})

test('アプリで対象外の人の予定を新しく作っても「シート記入待ち」が出る（大阪・同行の子・取り込み自身は出さない）', async () => {
  const db = await freshDb()
  const suzuki = await addStaff(db, '鈴木 一郎')
  await db.query(`insert into schedules (date, property_name, staff_id, updated_by) values ($1, '東京の物件', $2, 'k@x')`, [D, suzuki])
  await db.query(`insert into schedules (date, property_name, staff_id, updated_by, notes) values ($1, '大阪の物件', $2, 'k@x', '[__branch:osaka__]')`, [D, suzuki])
  await db.query(`insert into schedules (date, property_name, staff_id, updated_by, notes) values ($1, '同行の子', $2, 'k@x', '[__parent_id:1__]')`, [D, suzuki])
  await db.query(`insert into schedules (date, property_name, staff_id, updated_by) values ($1, '取り込み', $2, 'シート取り込み')`, [D, suzuki])
  await db.query(`insert into schedules (date, property_name, staff_id, updated_by) values ('2000-01-01', '過去', $1, 'k@x')`, [suzuki])
  const notices = await openNotices(db, 'sheet_entry_needed')
  assert.equal(notices.length, 1)
  assert.match(notices[0].message, /東京の物件/)
})

test('本番に入っている版の上に今の版を流し直しても、取り込み済みの行が残り、2 回流しても壊れない', async () => {
  const db = await appliedDb()
  await addStaff(db, '鈴木 一郎')
  // 本番の今の形（引数 4 つ）で 1 日分を取り込んでおく
  await db.query(`select fsm_sync_sheet_day($1, $2, $3::jsonb, false)`,
    [TOKEN, D, JSON.stringify([row({ unit: '1001', property: '物件A', staff: '鈴木' })])])
  await applyCurrent(db)
  await applyCurrent(db)
  const map = await db.query(`select source, owner from fsm_sheet_rows`)
  assert.deepEqual(map.rows, [{ source: 'daily', owner: 'sheet' }])
  const col = await db.query(`select system_managed from staff`)
  assert.equal(col.rows[0].system_managed, false)
  assert.equal((await schedulesOn(db, D)).length, 1)
})

test('fsm_resolve_notice でお知らせを確認済みにできる', async () => {
  const db = await freshDb()
  await db.query(`select fsm_notice('2099-01-10', 'write_in_daily', null, 'テスト', 'k1')`)
  const [n] = await openNotices(db, 'write_in_daily')
  await db.query(`select fsm_resolve_notice($1)`, [n.id])
  assert.equal((await openNotices(db, 'write_in_daily')).length, 0)
})
```

- [ ] **Step 2: テストを動かして失敗を確かめる**

Run: `cd scripts/sheet-sync; npm test`
Expected: FAIL（`column "system_managed" ... does not exist` など）

- [ ] **Step 3: `sql/sheet_sync.sql` を直す**

本番に入っている表（`fsm_ingest_tokens`・`fsm_sheet_rows`・`fsm_sync_runs`）の `create table` の中身は**書き換えない**（本番では作り直されないため）。列はすべて `alter table ... add column if not exists` で足す。

(a) ファイルのいちばん上のコメントの段落の直後（`create extension if not exists pgcrypto ...` の前）に `begin;` を 1 行、ファイルのいちばん最後に `commit;` を 1 行足す（以後のタスクで足す文は、すべてこの `commit;` より前に置く）。上のコメントの「流し方」の段落に、次の 1 行を足す:

```sql
--   2026-12-08 に本番へ適用済み。そのあとの変更は「列・表・関数を足す」形で書いてあるので、丸ごと流し直せば新しい形になる。
```

(b) `create extension if not exists pgcrypto ...` の直後に足す:

```sql
-- 0) スモール対象メンバー（この印のある人の予定はシステムで入力し、シートからは取り込まない）
alter table public.staff add column if not exists system_managed boolean not null default false;
```

(c) `fsm_sync_runs` の `create index` の直後に足す（本番に入っている表への列の追加。既にある行は「行動予定表・シート管理」になる）:

```sql
-- 2026-12-08 以降の追加: どちらのシートの行か（月間予定表 / 行動予定表）・どちらが管理しているか（シート / システム）
alter table public.fsm_sheet_rows add column if not exists source text not null default 'daily' check (source in ('monthly', 'daily'));
alter table public.fsm_sheet_rows add column if not exists owner text not null default 'sheet' check (owner in ('sheet', 'system'));
alter table public.fsm_sync_runs add column if not exists source text not null default 'daily';
```

(d) (c) の直後に足す:

```sql
-- 4) 名残（月間予定表の灰色の行。「12/7へ」「戻し」「キャンセル」）。予定ではないので schedules に入れず、
--    元の日のいちばん下に出すためだけに覚える。取り込みのたびに日ごとに入れ替える
create table if not exists public.fsm_sheet_remnants (
  id bigint generated by default as identity primary key,
  work_date text not null,
  source text not null check (source in ('monthly', 'daily')),
  label text not null,            -- 移動済み / キャンセル / 戻し
  moved_to text,                  -- 移動済みのときの移した先（「12/7」）
  unit_number text,
  property_name text,
  work_type text,
  staff_text text,                -- 対応者の欄の文字（「12/7へ」など）
  cells jsonb,                    -- シートの行の各欄（予定表と同じ列の灰色の行として出すため）
  sort_order int not null default 0,
  synced_at timestamptz not null default now()
);
create index if not exists fsm_sheet_remnants_date_idx on public.fsm_sheet_remnants (work_date);

-- 5) アプリに出すお知らせ
create table if not exists public.fsm_sheet_notices (
  id bigint generated by default as identity primary key,
  created_at timestamptz not null default now(),
  work_date text not null,
  kind text not null check (kind in ('write_in_daily', 'enter_in_system', 'handed_over', 'sheet_entry_needed')),
  schedule_id bigint references public.schedules(id) on delete cascade,
  message text not null,
  dedupe_key text not null unique,   -- 同じお知らせを取り込みのたびに増やさない
  resolved_at timestamptz
);
create index if not exists fsm_sheet_notices_open_idx on public.fsm_sheet_notices (resolved_at, created_at desc);
```

(e) RLS の段落（`create policy fsm_sheet_rows_select ...` の行）の直後に足す:

```sql
alter table public.fsm_sheet_remnants enable row level security;
alter table public.fsm_sheet_notices enable row level security;
revoke all on public.fsm_sheet_remnants from anon, authenticated;
revoke all on public.fsm_sheet_notices from anon, authenticated;
grant select on public.fsm_sheet_remnants to authenticated;
grant select on public.fsm_sheet_notices to authenticated;
drop policy if exists fsm_sheet_remnants_select on public.fsm_sheet_remnants;
create policy fsm_sheet_remnants_select on public.fsm_sheet_remnants for select to authenticated using (true);
drop policy if exists fsm_sheet_notices_select on public.fsm_sheet_notices;
create policy fsm_sheet_notices_select on public.fsm_sheet_notices for select to authenticated using (true);

-- トークンを確かめる（取り込みの関数の中から使う）
create or replace function public.fsm_check_token(p_token text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_name text;
begin
  select name into v_name from fsm_ingest_tokens
    where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if v_name is null then
    raise exception 'トークンが正しくありません' using errcode = '42501';
  end if;
  update fsm_ingest_tokens set last_used_at = now() where name = v_name;
  return v_name;
end;
$$;

-- お知らせを出す。同じ dedupe_key は増やさない（「シート記入待ち」だけは、確認済みでも再び出す）
create or replace function public.fsm_notice(p_date text, p_kind text, p_schedule_id bigint, p_message text, p_dedupe text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into fsm_sheet_notices (work_date, kind, schedule_id, message, dedupe_key)
  values (p_date, p_kind, p_schedule_id, p_message, p_dedupe)
  on conflict (dedupe_key) do update
    set resolved_at = null, message = excluded.message, created_at = now()
    where fsm_sheet_notices.kind = 'sheet_entry_needed' and fsm_sheet_notices.resolved_at is not null;
$$;

-- アプリの「確認した」ボタン
create or replace function public.fsm_resolve_notice(p_id bigint)
returns void
language sql
security definer
set search_path = public
as $$
  update fsm_sheet_notices set resolved_at = now() where id = p_id and resolved_at is null;
$$;

-- アプリで「シートに書く必要がある予定」ができたら知らせる:
--   対象メンバーから対象外の人に振り替えた / 対象外の人の予定をアプリで新しく作った
--   （取り込み自身・大阪・同行の子・過去・キャンセル・担当なしは除く）
create or replace function public.fsm_on_schedule_staff_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_sys boolean;
  v_new_sys boolean;
begin
  if coalesce(new.updated_by, '') = 'シート取り込み' then return new; end if;
  if new.staff_id is null or coalesce(new.status, '') = 'cancelled' then return new; end if;
  if new.date < to_char(now() at time zone 'Asia/Tokyo', 'YYYY-MM-DD') then return new; end if;
  if position('[__branch:osaka__]' in coalesce(new.notes, '')) > 0 then return new; end if;
  if position('[__parent_id:' in coalesce(new.notes, '')) > 0 then return new; end if;
  select system_managed into v_new_sys from staff where id = new.staff_id;
  if coalesce(v_new_sys, false) then return new; end if;
  if tg_op = 'UPDATE' then
    if new.staff_id is not distinct from old.staff_id then return new; end if;
    select system_managed into v_old_sys from staff where id = old.staff_id;
    if not coalesce(v_old_sys, false) then return new; end if;
  end if;
  perform fsm_notice(new.date, 'sheet_entry_needed', new.id,
    format('%s %s（%s）をシートに書いてください', new.date, coalesce(new.property_name, ''), coalesce(new.staff_name, '')),
    'sheet_entry_needed|' || new.id);
  return new;
end;
$$;

drop trigger if exists fsm_schedules_staff_change on public.schedules;
create trigger fsm_schedules_staff_change
  after insert or update of staff_id on public.schedules
  for each row execute function public.fsm_on_schedule_staff_change();
```

(f) ファイル末尾の `revoke` / `grant` の段落に足す:

```sql
revoke all on function public.fsm_check_token(text) from public, anon, authenticated;
revoke all on function public.fsm_notice(text, text, bigint, text, text) from public, anon, authenticated;
revoke all on function public.fsm_resolve_notice(bigint) from public, anon;
grant execute on function public.fsm_resolve_notice(bigint) to authenticated;
```

- [ ] **Step 4: テストを動かす**

Run: `cd scripts/sheet-sync; npm test`
Expected: PASS（5 件）。`at time zone 'Asia/Tokyo'` で失敗する場合は PGlite の時刻帯の問題なので、`db.mjs` の `baseDb` の最後に `await db.exec("set timezone = 'UTC'")` を足して試す（SQL は変えない）

- [ ] **Step 5: Commit**

```bash
git add sql/sheet_sync.sql scripts/sheet-sync/test/sync.test.mjs
git commit -m "feat(sql): シート取り込みに管理元・名残・お知らせの表と「シート記入待ち」のトリガーを追加"
```

---

### Task 3: 取り込みの関数を月間予定表・スモール対象メンバーに対応させる

**Files:**
- Modify: `sql/sheet_sync.sql`（`fsm_sync_sheet_day` を丸ごと置き換え、`revoke`/`grant` を直す）
- Modify: `scripts/sheet-sync/test/db.mjs`（`syncDay` に `source`）
- Test: `scripts/sheet-sync/test/sync.test.mjs`

**Interfaces:**
- Consumes: Task 2 の表・列・`fsm_check_token`・`fsm_notice`
- Produces: `fsm_sync_sheet_day(p_token text, p_date text, p_rows jsonb, p_dry_run boolean default false, p_source text default 'daily') returns jsonb`
  - `p_rows` の要素: `{"kind":"row", ...}`（上田さんの既存の形）、`{"kind":"header","label":"休暇","staff_name","target_time","note"}`、`{"kind":"remnant","label":"移動済み"|"キャンセル"|"戻し","moved_to","unit_number","property_name","work_type","staff_name"}`
  - 返り値に上田さんの既存の項目に加えて `source`・`handed_over`・`system_owned`・`moved_to_daily`・`remnants` を返す

- [ ] **Step 1: `db.mjs` の `syncDay` を 5 引数にする**

```js
export async function syncDay(db, date, rows, { dryRun = false, source = 'daily' } = {}) {
  const res = await db.query(`select fsm_sync_sheet_day($1, $2, $3::jsonb, $4, $5) as res`,
    [TOKEN, date, JSON.stringify(rows), dryRun, source])
  return res.rows[0].res
}
```

- [ ] **Step 2: 失敗するテストを書く**

`scripts/sheet-sync/test/sync.test.mjs` の末尾に足す:

```js
test('月間予定表から入れた予定は「未移行」で、取り込み元が monthly になる', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  const res = await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' })], { source: 'monthly' })
  assert.equal(res.inserted, 1)
  const [s] = await schedulesOn(db, D)
  assert.equal(s.is_transferred, 0)
  const map = await db.query(`select source, owner from fsm_sheet_rows where schedule_id = $1`, [s.id])
  assert.deepEqual(map.rows[0], { source: 'monthly', owner: 'sheet' })
})

test('行動予定表ができたら、月間から入れた予定を同じ 1 件のまま引き継ぎ、写されなかった予定はキャンセルにする', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  await syncDay(db, D, [
    row({ unit: '1001', property: '物件A', staff: '鈴木' }),
    row({ unit: '1002', property: '物件B', staff: '鈴木' }),
  ], { source: 'monthly' })
  const before = await schedulesOn(db, D)
  const res = await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木', time: '10:00' })], { source: 'daily' })
  assert.equal(res.inserted, 0)
  assert.equal(res.moved_to_daily, 1)
  assert.equal(res.cancelled, 1)
  const after = await schedulesOn(db, D)
  assert.equal(after.length, 2)
  const a = after.find(s => s.unit_number === '1001')
  const b = after.find(s => s.unit_number === '1002')
  assert.equal(a.id, before.find(s => s.unit_number === '1001').id)
  assert.equal(a.is_transferred, 1)
  assert.equal(a.target_time, '10:00')
  assert.equal(b.status, 'cancelled')
  assert.match(b.notes, /行動予定表に無いためキャンセル/)
  const maps = await db.query(`select distinct source from fsm_sheet_rows where work_date = $1`, [D])
  assert.deepEqual(maps.rows.map(r => r.source), ['daily'])
})

test('灰色の行は名残として覚え、取り込みのたびに入れ替える。取り込み済みの予定が灰色になったらキャンセル', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' })], { source: 'monthly' })
  const remnant = { kind: 'remnant', label: '移動済み', moved_to: '1/12', unit_number: '1001', property_name: '物件A', work_type: '障害', staff_name: '1/12へ' }
  const res = await syncDay(db, D, [remnant], { source: 'monthly' })
  assert.equal(res.remnants, 1)
  assert.equal(res.cancelled, 1)
  let rem = await db.query(`select label, moved_to, staff_text, cells->>'property_name' as property from fsm_sheet_remnants where work_date = $1`, [D])
  assert.deepEqual(rem.rows, [{ label: '移動済み', moved_to: '1/12', staff_text: '1/12へ', property: '物件A' }])
  await syncDay(db, D, [], { source: 'monthly' })
  rem = await db.query(`select * from fsm_sheet_remnants where work_date = $1`, [D])
  assert.equal(rem.rows.length, 0)
})

test('シートで対象メンバーに振り替えたら、担当を変えてシステム管理に引き継ぎ、以後のシートの変更は反映しない', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  await addStaff(db, '山田 太郎', { systemManaged: true })
  await syncDay(db, D, [row({ unit: '2001', property: '物件C', staff: '鈴木' })], { source: 'monthly' })
  const res = await syncDay(db, D, [row({ unit: '2001', property: '物件C', staff: '山田' })], { source: 'monthly' })
  assert.equal(res.handed_over, 1)
  let [s] = await schedulesOn(db, D)
  assert.equal(s.staff_name, '山田 太郎')
  const map = await db.query(`select owner from fsm_sheet_rows where schedule_id = $1`, [s.id])
  assert.equal(map.rows[0].owner, 'system')
  assert.equal((await openNotices(db, 'handed_over')).length, 1)

  const res2 = await syncDay(db, D, [row({ unit: '2001', property: '物件C', staff: '山田', description: 'シートで書き換え' })], { source: 'monthly' })
  assert.equal(res2.system_owned, 1)
  ;[s] = await schedulesOn(db, D)
  assert.equal(s.description, null)

  const res3 = await syncDay(db, D, [], { source: 'monthly' })
  assert.equal(res3.cancelled, 0)
  ;[s] = await schedulesOn(db, D)
  assert.equal(s.status, 'confirmed')
})

test('対象メンバーの予定がシートに新しく書かれたら、一度だけ入れてシステム管理にし「システムで入力してください」を出す', async () => {
  const db = await freshDb()
  await addStaff(db, '山田 太郎', { systemManaged: true })
  const res = await syncDay(db, D, [row({ unit: '3001', property: '物件D', staff: '山田' })], { source: 'monthly' })
  assert.equal(res.inserted, 1)
  const [s] = await schedulesOn(db, D)
  const map = await db.query(`select owner from fsm_sheet_rows where schedule_id = $1`, [s.id])
  assert.equal(map.rows[0].owner, 'system')
  assert.equal((await openNotices(db, 'enter_in_system')).length, 1)
})

test('システムで対象外の人に振り替えた予定は、シートに書かれたらシート管理に戻り「シート記入待ち」が消える', async () => {
  const db = await freshDb()
  const suzuki = await addStaff(db, '鈴木 一郎')
  await addStaff(db, '山田 太郎', { systemManaged: true })
  await syncDay(db, D, [row({ unit: '4001', property: '物件E', staff: '山田' })], { source: 'monthly' })
  const [s] = await schedulesOn(db, D)
  await db.query(`update schedules set staff_id = $1, staff_name = '鈴木 一郎', updated_by = 'k@x' where id = $2`, [suzuki, s.id])
  assert.equal((await openNotices(db, 'sheet_entry_needed')).length, 1)
  await syncDay(db, D, [row({ unit: '4001', property: '物件E', staff: '鈴木', description: 'シートに記入' })], { source: 'monthly' })
  const map = await db.query(`select owner from fsm_sheet_rows where schedule_id = $1`, [s.id])
  assert.equal(map.rows[0].owner, 'sheet')
  assert.equal((await openNotices(db, 'sheet_entry_needed')).length, 0)
  const [after] = await schedulesOn(db, D)
  assert.equal(after.description, 'シートに記入')
})

test('試し（dry run）では schedules も名残も変えない', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  const remnant = { kind: 'remnant', label: 'キャンセル', unit_number: '9', property_name: '物件Z', staff_name: 'キャンセル' }
  const res = await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' }), remnant], { source: 'monthly', dryRun: true })
  assert.equal(res.inserted, 1)
  assert.equal(res.remnants, 1)
  assert.equal((await schedulesOn(db, D)).length, 0)
  const rem = await db.query(`select * from fsm_sheet_remnants`)
  assert.equal(rem.rows.length, 0)
})

test('上田さんの Apps Script の今の呼び方（引数 4 つ・名前付き）でも動き、取り込み元は daily になる', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  const res = await db.query(
    `select fsm_sync_sheet_day(p_token => $1, p_date => $2, p_rows => $3::jsonb, p_dry_run => false) as res`,
    [TOKEN, D, JSON.stringify([row({ unit: '1001', property: '物件A', staff: '鈴木' })])])
  assert.equal(res.rows[0].res.source, 'daily')
  const fns = await db.query(`select count(*)::int as n from pg_proc where proname = 'fsm_sync_sheet_day'`)
  assert.equal(fns.rows[0].n, 1) // 古い 4 引数の版が残っていない
})

test('1 行目の読み方（上田さんの PR #11）が残っている: 「吉沼：営業」は入れ替え、かっこの中の名簿の人・時刻でない備考', async () => {
  const db = await freshDb()
  await addStaff(db, '吉沼 一郎')
  await addStaff(db, '下田 二郎')
  await addStaff(db, '畦崎 三郎')
  await syncDay(db, D, [
    { kind: 'header', label: '吉沼', staff_name: '営業', target_time: '', note: '' },
    { kind: 'header', label: 'ALSOK研修', staff_name: '沖縄', target_time: '', note: '下田' },
    { kind: 'header', label: 'フォローアップ面談', staff_name: '畦崎', target_time: '', note: '15時帰社' },
    { kind: 'header', label: '有休', staff_name: '下田', target_time: '', note: '' },
  ])
  const rows = await schedulesOn(db, D)
  const by = (name, wt) => rows.find(s => s.staff_name === name && s.work_type === wt)
  assert.equal(by('吉沼 一郎', '社内').description, '営業')
  assert.equal(by('下田 二郎', '社内').description, 'ALSOK研修（沖縄）')
  assert.equal(by('畦崎 三郎', '社内').notes, '15時帰社')
  assert.ok(by('下田 二郎', '休暇'))
})
```

- [ ] **Step 3: テストを動かして失敗を確かめる**

Run: `cd scripts/sheet-sync; npm test`
Expected: FAIL（`function fsm_sync_sheet_day(..., text) does not exist` など）

- [ ] **Step 4: `fsm_sync_sheet_day` を置き換える**

`sql/sheet_sync.sql` の `-- 取り込み本体。p_rows は...` のコメントから `create or replace function public.fsm_sync_sheet_day(...)` の `$$;` までを、次で丸ごと置き換える。上田さんの PR #11〜#20 の動き（1 行目の読み方・委託の行・苗字だけの対応者・状況の決め方・シートの行の順・完了の時刻「14:30」）はそのまま入れてある（2026-12-11 に main 11a531a の版へ合わせ直した）。足したのは、取り込み元・管理元・名残・日ごとの順番待ち:

```sql
-- 取り込み本体。日ごとに 1 回呼ぶ。p_source = 'daily'（行動予定表）/ 'monthly'（月間予定表）
-- p_rows はシートの行（上から順）:
--   行:   {"kind":"row","division","type","box","unit_number","property_name","work_type","description","target_time",
--          "staff_name","area","prefecture","transport","co_worker","request_number","result","notes","disorder_type","level","level_3"}
--   休暇・社内予定: {"kind":"header","label":"休暇"|"健康診断"|…,"staff_name","target_time","note"}（note はかっこ書きのうち時刻でないもの。備考に入れる）
--   名残（月間の灰色の行）: {"kind":"remnant","label":"移動済み"|"キャンセル"|"戻し","moved_to","unit_number","property_name","work_type","staff_name"}
-- 返り値: 件数のまとめ（試しのときも同じ形。試しでは schedules・名残・お知らせを変えない）
drop function if exists public.fsm_sync_sheet_day(text, text, jsonb, boolean);
create or replace function public.fsm_sync_sheet_day(
  p_token text,
  p_date text,
  p_rows jsonb,
  p_dry_run boolean default false,
  p_source text default 'daily'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_token_name text;
  v_fields text[] := array['division','type','box','unit_number','property_name','work_type','description','target_time',
                           'staff_id','staff_name','area','prefecture','transport','co_worker','request_number','notes',
                           'disorder_type','level','level_3','course','status'];
  v_now timestamptz := now();
  -- 完了の時刻は、アプリ・動態管理と同じ「14:30」の形（schedules.completed_at は文字の列）
  v_hm text := to_char(now() at time zone 'Asia/Tokyo', 'FMHH24:MI');
  r jsonb;
  i int := 0;
  v_kind text;
  v_raw_staff text;
  v_staff_id bigint;
  v_staff record;
  v_sys boolean;
  v_base text;
  v_key text;
  v_seen_keys text[] := '{}';
  v_occ jsonb := '{}';
  v_new jsonb;
  v_save jsonb;
  v_map record;
  v_sched jsonb;
  v_used bigint[] := '{}';
  v_target bigint;
  v_set jsonb;
  v_conf text[];
  f text;
  v_cur text; v_old text; v_nv text;
  v_ins int := 0; v_link int := 0; v_upd int := 0; v_same int := 0; v_cf int := 0;
  v_can int := 0; v_res int := 0; v_rmh int := 0;
  v_hand int := 0; v_sysown int := 0; v_moved int := 0;
  v_unres text[] := '{}';
  v_samples jsonb := '[]';
  v_remnants jsonb := '[]';
  v_label text;
  v_note text;
  v_swap bigint;
  v_keep boolean;
  v_wt text;
  v_new_id bigint;
  v_run_id bigint;
  v_reclaim boolean;
begin
  v_token_name := fsm_check_token(p_token);
  if p_date !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception '日付の形が正しくありません: %', p_date using errcode = '22023';
  end if;
  if p_source not in ('monthly', 'daily') then
    raise exception '取り込み元が正しくありません: %', p_source using errcode = '22023';
  end if;
  -- 同じ日を月間予定表と行動予定表の取り込みが同時に扱うと二重に入るので、日ごとに順番待ちにする（終わると自動で外れる）
  if not p_dry_run then
    perform pg_advisory_xact_lock(hashtext('fsm_sync_sheet_day|' || p_date));
  end if;

  for r in select value from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_kind := coalesce(r->>'kind', 'row');
    -- 名残は予定ではないので、あとでまとめて入れ替える
    if v_kind = 'remnant' then
      v_remnants := v_remnants || jsonb_build_array(r);
      continue;
    end if;
    i := i + 1;
    v_raw_staff := nullif(trim(coalesce(r->>'staff_name', '')), '');
    v_staff_id := case when v_raw_staff is null then null else fsm_resolve_staff(v_raw_staff) end;
    -- 1 行目の読み方（上田さんの PR #11 のまま）
    v_label := coalesce(r->>'label', '');
    v_note := nullif(trim(coalesce(r->>'note', '')), '');
    if v_kind = 'header' and v_staff_id is null then
      v_swap := fsm_resolve_staff(v_label);
      if v_swap is not null then
        -- 「吉沼：営業」（人：用務 の順）: ラベルが名簿の人なら入れ替える
        v_label := coalesce(v_raw_staff, '');
        v_raw_staff := nullif(trim(coalesce(r->>'label', '')), '');
        v_staff_id := v_swap;
      elsif v_note is not null and fsm_resolve_staff(v_note) is not null then
        -- 「ALSOK研修：沖縄(下田)」: かっこの中が名簿の人（前は場所）
        v_label := v_label || '（' || coalesce(v_raw_staff, '') || '）';
        v_staff_id := fsm_resolve_staff(v_note);
        v_raw_staff := v_note;
        v_note := null;
      end if;
    end if;
    if v_raw_staff is not null and v_staff_id is null and not (v_raw_staff = any(v_unres)) then
      v_unres := v_unres || v_raw_staff;
    end if;
    -- 区分「委託」の行の対応者は委託先の人。FTS の FE と苗字が同じでも結び付けない（名簿の FE/FR/SF 付き・コース 90 番台の人だけ）
    if v_kind = 'row' and trim(coalesce(r->>'division', '')) = '委託' and v_staff_id is not null
       and not exists (select 1 from staff s where s.id = v_staff_id
                         and (s.name ~* '^(FE|FR|SF)' or (case when s.default_course ~ '^\d+$' then s.default_course::int else 0 end) >= 90)) then
      v_staff_id := null;
    end if;
    select id, name, default_course, system_managed into v_staff from staff where id = v_staff_id;
    -- スモール対象メンバーの「予定の行」だけをシステム管理にする（休暇・社内予定はシートのまま）
    v_sys := v_kind = 'row' and coalesce(v_staff.system_managed, false);

    -- シートの値 → 予定の値（上田さんの既存のまま）
    if v_kind = 'header' then
      v_wt := case when v_label in ('休暇', '公休', '有休', '有給', '有給休暇') then '休暇' else '社内' end;
      v_new := jsonb_build_object(
        'division', case when v_staff.default_course ~ '^\d+$' and v_staff.default_course::int >= 90 then '委託' else 'FTS' end,
        'type', null, 'box', null, 'unit_number', null,
        'property_name', case when v_wt = '休暇' then '（休暇）' else '（社内用務）' end,
        'work_type', v_wt,
        'description', case when v_wt = '休暇' then null else v_label end,
        'target_time', coalesce(nullif(r->>'target_time', ''), case when v_wt = '休暇' then '終日' else '指定なし' end),
        'staff_id', v_staff_id, 'staff_name', coalesce(v_staff.name, v_raw_staff),
        'area', null, 'prefecture', null, 'transport', null, 'co_worker', null, 'request_number', null,
        'notes', v_note, 'disorder_type', null, 'level', null, 'level_3', null,
        'course', v_staff.default_course, 'status', 'confirmed');
      v_base := p_date || '|header|' || v_label || '|' || fsm_norm_name(v_raw_staff);
    else
      v_new := jsonb_build_object(
        'division', nullif(r->>'division', ''), 'type', nullif(r->>'type', ''), 'box', nullif(r->>'box', ''),
        'unit_number', nullif(r->>'unit_number', ''),
        'property_name', coalesce(nullif(r->>'property_name', ''), '（物件名なし）'),
        'work_type', nullif(r->>'work_type', ''), 'description', nullif(r->>'description', ''),
        'target_time', nullif(r->>'target_time', ''),
        'staff_id', v_staff_id, 'staff_name', coalesce(v_staff.name, v_raw_staff),
        'area', nullif(r->>'area', ''), 'prefecture', nullif(r->>'prefecture', ''), 'transport', nullif(r->>'transport', ''),
        'co_worker', nullif(r->>'co_worker', ''), 'request_number', nullif(r->>'request_number', ''),
        'notes', nullif(r->>'notes', ''), 'disorder_type', nullif(r->>'disorder_type', ''),
        'level', nullif(r->>'level', ''), 'level_3', nullif(r->>'level_3', ''),
        'course', v_staff.default_course,
        -- 状況は確定で入れる（2026-12-08 上田さん）。シートの結果が「キャンセル」ならキャンセル
        'status', case when trim(coalesce(r->>'result', '')) = 'キャンセル' then 'cancelled' else 'confirmed' end);
      v_base := p_date || '|row|' || coalesce(nullif(fsm_norm_name(r->>'unit_number'), ''), fsm_norm_name(r->>'property_name')) || '|' || fsm_norm_name(v_raw_staff);
    end if;
    v_occ := jsonb_set(v_occ, array[v_base], to_jsonb(coalesce((v_occ->>v_base)::int, 0) + 1));
    v_key := v_base || '#' || (v_occ->>v_base);
    v_seen_keys := v_seen_keys || v_key;

    -- 1) 前回と同じ鍵
    v_target := null;
    select m.schedule_id, m.synced, m.missing_since, m.owner, m.source into v_map
      from fsm_sheet_rows m where m.work_date = p_date and m.row_key = v_key and not (m.schedule_id = any(v_used)) limit 1;
    if found then v_target := v_map.schedule_id; end if;

    -- 2) 鍵は違うが、同じ日・同じ号機（無ければ物件名）で、今回まだ見えていない取り込み済みの行（対応者・時間を変えた行）
    if v_target is null and v_kind = 'row' then
      select m.schedule_id, m.synced, m.missing_since, m.owner, m.source into v_map
        from fsm_sheet_rows m join schedules s on s.id = m.schedule_id
        where m.work_date = p_date and m.kind = 'row' and not (m.schedule_id = any(v_used))
          and not exists (select 1 from unnest(v_seen_keys) k where k = m.row_key)
          and coalesce(nullif(fsm_norm_name(m.synced->>'unit_number'), ''), fsm_norm_name(m.synced->>'property_name'))
              = coalesce(nullif(fsm_norm_name(v_new->>'unit_number'), ''), fsm_norm_name(v_new->>'property_name'))
        order by m.schedule_id limit 1;
      if found then v_target := v_map.schedule_id; end if;
    end if;

    if v_target is not null then
      -- システム管理の予定: シートの変更は反映しない。
      -- ただし「シート記入待ち」（アプリで対象外の人に振り替えた）なら、シート管理に戻して続ける
      if v_map.owner = 'system' then
        v_reclaim := not v_sys and exists (
          select 1 from fsm_sheet_notices n
          where n.schedule_id = v_target and n.kind = 'sheet_entry_needed' and n.resolved_at is null);
        if not v_reclaim then
          v_sysown := v_sysown + 1;
          if not p_dry_run then
            update fsm_sheet_rows set row_key = v_key, last_seen_at = v_now where schedule_id = v_target;
          end if;
          v_used := v_used || v_target;
          continue;
        end if;
        if not p_dry_run then
          update fsm_sheet_rows set owner = 'sheet' where schedule_id = v_target;
          update fsm_sheet_notices set resolved_at = v_now
            where schedule_id = v_target and kind = 'sheet_entry_needed' and resolved_at is null;
        end if;
      end if;

      -- 3 者比較: 前回の値のまま → シートの値で更新 / アプリで直されている → 残す（両方変わったら食い違い）
      select to_jsonb(s) into v_sched from schedules s where s.id = v_target;
      v_set := '{}'; v_conf := '{}';
      foreach f in array v_fields loop
        v_cur := v_sched->>f; v_old := v_map.synced->>f; v_nv := v_new->>f;
        if v_nv is distinct from v_old then
          if v_cur is not distinct from v_old or (f = 'status' and v_map.missing_since is not null) then
            v_set := v_set || jsonb_build_object(f, v_new->f);
          elsif v_cur is distinct from v_nv and not (f = 'status' and v_nv <> 'cancelled') then
            -- 状況でシートが決めるのはキャンセルだけ。アプリで仮・フリーにしたのは食い違いにしない
            v_conf := v_conf || f;
          end if;
        elsif f = 'status' and v_map.missing_since is not null and v_cur = 'cancelled' then
          v_set := v_set || jsonb_build_object(f, v_new->f); -- シートに戻ってきた → キャンセルを外す
        end if;
      end loop;
      if v_map.missing_since is not null then v_res := v_res + 1; end if;
      if v_set = '{}'::jsonb and cardinality(v_conf) = 0 then v_same := v_same + 1; else
        if v_set <> '{}'::jsonb then v_upd := v_upd + 1; end if;
        if cardinality(v_conf) > 0 then v_cf := v_cf + 1; end if;
      end if;
      if p_source = 'daily' and v_map.source = 'monthly' then v_moved := v_moved + 1; end if;
      if v_sys and v_map.owner = 'sheet' then v_hand := v_hand + 1; end if;
      if not p_dry_run then
        if v_set <> '{}'::jsonb then
          update schedules s set
            division = case when v_set ? 'division' then v_set->>'division' else s.division end,
            type = case when v_set ? 'type' then v_set->>'type' else s.type end,
            box = case when v_set ? 'box' then v_set->>'box' else s.box end,
            unit_number = case when v_set ? 'unit_number' then v_set->>'unit_number' else s.unit_number end,
            property_name = case when v_set ? 'property_name' then v_set->>'property_name' else s.property_name end,
            work_type = case when v_set ? 'work_type' then v_set->>'work_type' else s.work_type end,
            description = case when v_set ? 'description' then v_set->>'description' else s.description end,
            target_time = case when v_set ? 'target_time' then v_set->>'target_time' else s.target_time end,
            staff_id = case when v_set ? 'staff_id' then (v_set->>'staff_id')::bigint else s.staff_id end,
            staff_name = case when v_set ? 'staff_name' then v_set->>'staff_name' else s.staff_name end,
            area = case when v_set ? 'area' then v_set->>'area' else s.area end,
            prefecture = case when v_set ? 'prefecture' then v_set->>'prefecture' else s.prefecture end,
            transport = case when v_set ? 'transport' then v_set->>'transport' else s.transport end,
            co_worker = case when v_set ? 'co_worker' then v_set->>'co_worker' else s.co_worker end,
            request_number = case when v_set ? 'request_number' then v_set->>'request_number' else s.request_number end,
            notes = case when v_set ? 'notes' then v_set->>'notes' else s.notes end,
            disorder_type = case when v_set ? 'disorder_type' then v_set->>'disorder_type' else s.disorder_type end,
            level = case when v_set ? 'level' then v_set->>'level' else s.level end,
            level_3 = case when v_set ? 'level_3' then v_set->>'level_3' else s.level_3 end,
            course = case when v_set ? 'course' then v_set->>'course' else s.course end,
            status = case when v_set ? 'status' then v_set->>'status' else s.status end,
            updated_by = 'シート取り込み', updated_at = v_now
          where s.id = v_target;
        end if;
        -- 月間から入れた予定が行動予定表に載った → 行動予定へ移行済みにする
        if p_source = 'daily' and v_map.source = 'monthly' then
          update schedules set is_transferred = 1 where id = v_target;
        end if;
        -- シートの結果が「完了」で、アプリの結果が空なら入れる。
        -- 完了の時刻はシートに無いので、取り込みが「完了」を初めて見た時刻（＝シートに完了と書いた時刻。数秒〜5 分の遅れ）にする。
        -- 今日の分だけ（過去の日を流し直したときに、流した時刻が入らないように）。アプリで入っている時刻は消さない
        if v_kind = 'row' and trim(coalesce(r->>'result', '')) = '完了' then
          update schedules set result = '完了',
            completed_at = case when coalesce(completed_at, '') = '' and p_date = to_char(v_now at time zone 'Asia/Tokyo', 'YYYY-MM-DD')
                                then v_hm else completed_at end
          where id = v_target and coalesce(result, '') = '';
        end if;
        -- シートの行の順（完了した行を上へ動かした など）を予定の並び順にする。
        -- シートで位置が変わっていなければ書かない（アプリで並べ替えた順を、15 分ごとの送り直しで戻さない）
        if (v_map.synced->>'_row') is distinct from i::text then
          update schedules set sort_order = i where id = v_target and sort_order is distinct from i;
        end if;
        -- 食い違いの項目は「前回の値」を残す（次の取り込みでも食い違いとして出し続け、アプリかシートでそろうまで消さない）
        v_save := v_new || jsonb_build_object('_row', i);
        foreach f in array v_conf loop
          v_save := jsonb_set(v_save, array[f], coalesce(v_map.synced->f, 'null'::jsonb));
        end loop;
        update fsm_sheet_rows set row_key = v_key, synced = v_save, missing_since = null, conflicts = v_conf, last_seen_at = v_now,
            source = p_source, owner = case when v_sys then 'system' else owner end
          where schedule_id = v_target;
        -- シートで対象メンバーに振り替えた → システム管理に引き継いだと知らせる
        if v_sys and v_map.owner = 'sheet' then
          perform fsm_notice(p_date, 'handed_over', v_target,
            format('%s %s は %s さんの予定になったため、システムで管理します（シートの行は消してかまいません）',
                   p_date, v_new->>'property_name', v_new->>'staff_name'),
            'handed_over|' || v_target);
        end if;
      end if;
      v_used := v_used || v_target;
      continue;
    end if;

    -- 3) まだ取り込みと結び付いていない既存の予定（手で取り込んだ行・アプリで作った行）: 同じ日・同じ号機（物件名）・同じ対応者
    v_target := null;
    if v_kind = 'row' then
      select s.id into v_target from schedules s
        where s.date = p_date and not (s.id = any(v_used))
          and not exists (select 1 from fsm_sheet_rows m where m.schedule_id = s.id)
          and coalesce(nullif(fsm_norm_name(s.unit_number), ''), fsm_norm_name(s.property_name))
              = coalesce(nullif(fsm_norm_name(v_new->>'unit_number'), ''), fsm_norm_name(v_new->>'property_name'))
          and (s.staff_id is not distinct from v_staff_id or fsm_norm_name(s.staff_name) = fsm_norm_name(v_raw_staff)
               -- シートは苗字だけで名簿から 1 人に絞れない（「佐藤」）が、アプリでは「佐藤 健文」に決めてある予定
               or (v_staff_id is null and v_raw_staff is not null and fsm_norm_name(s.staff_name) like fsm_norm_name(v_raw_staff) || '%'))
        order by s.is_transferred desc, s.id limit 1;
    else
      select s.id into v_target from schedules s
        where s.date = p_date and not (s.id = any(v_used)) and s.work_type = v_new->>'work_type'
          and not exists (select 1 from fsm_sheet_rows m where m.schedule_id = s.id)
          and (s.staff_id is not distinct from v_staff_id and v_staff_id is not null or fsm_norm_name(s.staff_name) = fsm_norm_name(v_raw_staff)
               or (v_staff_id is null and v_raw_staff is not null and fsm_norm_name(s.staff_name) like fsm_norm_name(v_raw_staff) || '%'))
        order by s.id limit 1;
    end if;
    if v_target is not null then
      if v_sys then
        -- 対象メンバーの予定（システムで作ったもの）がシートにも書かれた → システムの予定はそのまま、知らせるだけ
        v_sysown := v_sysown + 1;
        if not p_dry_run then
          perform fsm_notice(p_date, 'enter_in_system', v_target,
            format('%s %s（%s さん）はシステムで入力する予定です。シートには書かないでください',
                   p_date, v_new->>'property_name', v_new->>'staff_name'),
            'enter_in_system|' || v_target);
        end if;
        v_used := v_used || v_target;
        continue;
      end if;
      v_link := v_link + 1;
      if not p_dry_run then
        -- 結び付けた予定は、前回の値＝今の値として登録し、シートの値で上書きする（シートの方が新しい前提）
        select to_jsonb(s) into v_sched from schedules s where s.id = v_target;
        -- シートの対応者が名簿で決まらないときは、アプリで決めてある対応者を残す（前回の値はシートの文字のままにするので、次からもアプリの値が残る）
        v_keep := v_staff_id is null and v_sched->>'staff_id' is not null;
        update schedules s set
          division = v_new->>'division', type = v_new->>'type', box = v_new->>'box', unit_number = v_new->>'unit_number',
          property_name = v_new->>'property_name', work_type = v_new->>'work_type', description = v_new->>'description',
          target_time = v_new->>'target_time',
          staff_id = case when v_keep then s.staff_id else (v_new->>'staff_id')::bigint end,
          staff_name = case when v_keep then s.staff_name else v_new->>'staff_name' end,
          area = v_new->>'area', prefecture = v_new->>'prefecture', transport = v_new->>'transport', co_worker = v_new->>'co_worker',
          request_number = v_new->>'request_number', notes = coalesce(v_new->>'notes', s.notes), disorder_type = v_new->>'disorder_type',
          level = v_new->>'level', level_3 = v_new->>'level_3', course = coalesce(v_new->>'course', s.course),
          -- 状況は確定にする（シートの結果が「キャンセル」ならキャンセル）。アプリでキャンセルにした予定はキャンセルのまま
          status = case when s.status = 'cancelled' and v_new->>'status' <> 'cancelled' then s.status else v_new->>'status' end,
          sort_order = i, -- シートの行の順
          -- シートの結果が「完了」で、アプリの結果が空なら入れる（完了の時刻は取り込み済みの行と同じ決め方）
          result = case when v_kind = 'row' and trim(coalesce(r->>'result', '')) = '完了' and coalesce(s.result, '') = ''
                        then '完了' else s.result end,
          completed_at = case when v_kind = 'row' and trim(coalesce(r->>'result', '')) = '完了' and coalesce(s.result, '') = ''
                                   and coalesce(s.completed_at, '') = '' and p_date = to_char(v_now at time zone 'Asia/Tokyo', 'YYYY-MM-DD')
                              then v_hm else s.completed_at end,
          is_transferred = case when p_source = 'daily' then 1 else s.is_transferred end,
          updated_by = 'シート取り込み', updated_at = v_now
        where s.id = v_target;
        insert into fsm_sheet_rows (schedule_id, work_date, row_key, kind, synced, last_seen_at, source, owner)
          values (v_target, p_date, v_key, v_kind, v_new || jsonb_build_object('_row', i), v_now, p_source, 'sheet');
        update fsm_sheet_notices set resolved_at = v_now
          where schedule_id = v_target and kind = 'sheet_entry_needed' and resolved_at is null;
      end if;
      v_used := v_used || v_target;
      continue;
    end if;

    -- 4) 新しい予定（対象メンバーなら一度だけ入れて、すぐシステム管理にする）
    v_ins := v_ins + 1;
    if jsonb_array_length(v_samples) < 5 then
      v_samples := v_samples || jsonb_build_object('staff', v_new->>'staff_name', 'unit', v_new->>'unit_number', 'property', v_new->>'property_name', 'kind', v_kind);
    end if;
    if not p_dry_run then
      insert into schedules (status, division, type, box, unit_number, property_name, work_type, description, target_time, date,
                             staff_id, staff_name, area, prefecture, transport, co_worker, request_number, course, notes,
                             disorder_type, level, level_3, result, completed_at, sort_order, is_transferred, created_by, updated_by)
      values (v_new->>'status', v_new->>'division', v_new->>'type', v_new->>'box', v_new->>'unit_number', v_new->>'property_name',
              v_new->>'work_type', v_new->>'description', v_new->>'target_time', p_date,
              (v_new->>'staff_id')::bigint, v_new->>'staff_name', v_new->>'area', v_new->>'prefecture', v_new->>'transport',
              v_new->>'co_worker', v_new->>'request_number', v_new->>'course', v_new->>'notes',
              v_new->>'disorder_type', v_new->>'level', v_new->>'level_3',
              case when v_kind = 'row' and trim(coalesce(r->>'result', '')) = '完了' then '完了' else null end,
              -- 最初から「完了」で入る行（完了してから足した行）も、今日の分は取り込んだ時刻を完了の時刻にする
              case when v_kind = 'row' and trim(coalesce(r->>'result', '')) = '完了'
                        and p_date = to_char(v_now at time zone 'Asia/Tokyo', 'YYYY-MM-DD') then v_hm else null end,
              i, case when p_source = 'daily' then 1 else 0 end, 'シート取り込み', 'シート取り込み')
      returning id into v_new_id;
      insert into fsm_sheet_rows (schedule_id, work_date, row_key, kind, synced, last_seen_at, source, owner)
        values (v_new_id, p_date, v_key, v_kind, v_new || jsonb_build_object('_row', i), v_now, p_source, case when v_sys then 'system' else 'sheet' end);
      if v_sys then
        perform fsm_notice(p_date, 'enter_in_system', v_new_id,
          format('%s %s（%s さん）はシステムで入力する予定です。システムに引き継ぎました。シートには書かないでください',
                 p_date, v_new->>'property_name', v_new->>'staff_name'),
          'enter_in_system|' || v_new_id);
      end if;
      v_used := v_used || v_new_id;
    end if;
  end loop;

  -- シートから消えた行: 行はキャンセル（消さない）、休暇・社内予定は削除。システム管理の予定は触らない。
  -- 月間予定表の取り込みは月間から入れた行だけを見る（行動予定表の取り込みは、その日のすべてを見る）
  for v_map in
    select m.schedule_id, m.kind, m.missing_since, m.source from fsm_sheet_rows m
      where m.work_date = p_date and m.owner = 'sheet' and (p_source = 'daily' or m.source = 'monthly')
        and not (m.schedule_id = any(v_used))
        and not exists (select 1 from unnest(v_seen_keys) k where k = m.row_key)
  loop
    if v_map.kind = 'header' then
      v_rmh := v_rmh + 1;
      if not p_dry_run then delete from schedules where id = v_map.schedule_id; end if;
    elsif v_map.missing_since is null then
      v_can := v_can + 1;
      if not p_dry_run then
        update schedules set status = 'cancelled',
            notes = case when p_source = 'daily' and v_map.source = 'monthly'
                         then concat_ws(E'\n', nullif(notes, ''),
                                '（行動予定表に無いためキャンセル ' || to_char(v_now at time zone 'Asia/Tokyo', 'MM/DD HH24:MI') || '）')
                         else notes end,
            updated_by = 'シート取り込み', updated_at = v_now
          where id = v_map.schedule_id;
        update fsm_sheet_rows set missing_since = v_now, source = p_source where schedule_id = v_map.schedule_id;
      end if;
    end if;
  end loop;

  -- 名残を日ごとに入れ替える
  if not p_dry_run then
    delete from fsm_sheet_remnants where work_date = p_date and source = p_source;
    insert into fsm_sheet_remnants (work_date, source, label, moved_to, unit_number, property_name, work_type, staff_text, cells, sort_order)
      select p_date, p_source, coalesce(nullif(x.value->>'label', ''), '移動済み'), nullif(x.value->>'moved_to', ''),
             nullif(x.value->>'unit_number', ''), nullif(x.value->>'property_name', ''), nullif(x.value->>'work_type', ''),
             nullif(x.value->>'staff_name', ''), x.value, x.ord::int
      from jsonb_array_elements(v_remnants) with ordinality as x(value, ord);
  end if;

  insert into fsm_sync_runs (work_date, dry_run, sheet_rows, inserted, linked, updated, unchanged, conflicts, cancelled, restored,
                             removed_header, unresolved_staff, detail, source)
    values (p_date, p_dry_run, i, v_ins, v_link, v_upd, v_same, v_cf, v_can, v_res, v_rmh, v_unres,
            jsonb_build_object('samples', v_samples, 'token', v_token_name, 'handed_over', v_hand, 'system_owned', v_sysown,
                               'moved_to_daily', v_moved, 'remnants', jsonb_array_length(v_remnants)),
            p_source)
    returning id into v_run_id;

  return jsonb_build_object('date', p_date, 'source', p_source, 'dry_run', p_dry_run, 'sheet_rows', i,
    'inserted', v_ins, 'linked', v_link, 'updated', v_upd, 'unchanged', v_same, 'conflicts', v_cf,
    'cancelled', v_can, 'restored', v_res, 'removed_header', v_rmh, 'unresolved_staff', to_jsonb(v_unres),
    'handed_over', v_hand, 'system_owned', v_sysown, 'moved_to_daily', v_moved, 'remnants', jsonb_array_length(v_remnants),
    'samples', v_samples, 'run_id', v_run_id);
end;
$$;
```

ファイル末尾の `revoke`/`grant` のうち `fsm_sync_sheet_day(text, text, jsonb, boolean)` の 2 行を、次に置き換える:

```sql
revoke all on function public.fsm_sync_sheet_day(text, text, jsonb, boolean, text) from public;
grant execute on function public.fsm_sync_sheet_day(text, text, jsonb, boolean, text) to anon, authenticated;
```

- [ ] **Step 5: テストを動かす**

Run: `cd scripts/sheet-sync; npm test`
Expected: PASS（14 件。Task 1 の「行動予定表の 1 行が予定として入る」も `source` を省いて `daily` のまま通る）

- [ ] **Step 6: Commit**

```bash
git add sql/sheet_sync.sql scripts/sheet-sync/test/db.mjs scripts/sheet-sync/test/sync.test.mjs
git commit -m "feat(sql): 取り込みの関数を月間予定表・スモール対象メンバー・名残に対応させる"
```

---

### Task 4: 行動予定表ができた日の「月間予定表への後からの書き足し」を知らせる関数

**Files:**
- Modify: `sql/sheet_sync.sql`（`fsm_sync_error` の後ろ・末尾の `revoke`/`grant`）
- Test: `scripts/sheet-sync/test/sync.test.mjs`

**Interfaces:**
- Consumes: `fsm_check_token`、`fsm_notice`、`fsm_norm_name`
- Produces: `fsm_check_monthly_locked(p_token text, p_date text, p_rows jsonb) returns jsonb`（`{"date","late_rows"}`。`schedules` は変えない）

- [ ] **Step 1: 失敗するテストを書く**

```js
test('行動予定表ができた日に月間予定表へ後から足された行だけを「行動予定表に書いてください」と知らせる', async () => {
  const db = await freshDb()
  await addStaff(db, '鈴木 一郎')
  await syncDay(db, D, [row({ unit: '1001', property: '物件A', staff: '鈴木' })], { source: 'daily' })
  const monthlyRows = [
    row({ unit: '1001', property: '物件A', staff: '鈴木' }),       // 写し済み → 知らせない
    row({ unit: '5005', property: '後から足した物件', staff: '鈴木' }), // 後から → 知らせる
  ]
  const call = () => db.query(`select fsm_check_monthly_locked($1, $2, $3::jsonb) as res`, ['test-token-for-pglite', D, JSON.stringify(monthlyRows)])
  const res = (await call()).rows[0].res
  assert.equal(res.late_rows, 1)
  await call() // 2 回目でもお知らせは増えない
  const notices = await openNotices(db, 'write_in_daily')
  assert.equal(notices.length, 1)
  assert.match(notices[0].message, /後から足した物件/)
  assert.equal((await schedulesOn(db, D)).length, 1)
})
```

- [ ] **Step 2: テストを動かして失敗を確かめる**

Run: `cd scripts/sheet-sync; npm test`
Expected: FAIL（`function fsm_check_monthly_locked ... does not exist`）

- [ ] **Step 3: 関数を足す**

`sql/sheet_sync.sql` の `fsm_sync_error` の `$$;` の後ろに:

```sql
-- 行動予定表ができた日（＝月間予定表を読まない日）に、月間予定表へ後から足された行を探して知らせる。schedules は変えない
create or replace function public.fsm_check_monthly_locked(p_token text, p_date text, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  r jsonb;
  v_unit text;
  v_cnt int := 0;
begin
  perform fsm_check_token(p_token);
  if p_date !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception '日付の形が正しくありません: %', p_date using errcode = '22023';
  end if;
  for r in select value from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    continue when coalesce(r->>'kind', 'row') <> 'row';
    v_unit := coalesce(nullif(fsm_norm_name(r->>'unit_number'), ''), fsm_norm_name(r->>'property_name'));
    continue when v_unit = '';
    if not exists (
      select 1 from schedules s
      where s.date = p_date
        and coalesce(nullif(fsm_norm_name(s.unit_number), ''), fsm_norm_name(s.property_name)) = v_unit
    ) then
      v_cnt := v_cnt + 1;
      perform fsm_notice(p_date, 'write_in_daily', null,
        format('%s の月間予定表に「%s %s（%s）」が後から書き足されています。行動予定表に書いてください',
               p_date, coalesce(r->>'unit_number', ''), coalesce(r->>'property_name', ''), coalesce(r->>'staff_name', '')),
        'write_in_daily|' || p_date || '|' || v_unit || '|' || fsm_norm_name(r->>'staff_name'));
    end if;
  end loop;
  return jsonb_build_object('date', p_date, 'late_rows', v_cnt);
end;
$$;
```

末尾の `revoke`/`grant` に:

```sql
revoke all on function public.fsm_check_monthly_locked(text, text, jsonb) from public;
grant execute on function public.fsm_check_monthly_locked(text, text, jsonb) to anon, authenticated;
```

- [ ] **Step 4: テストを動かす**

Run: `cd scripts/sheet-sync; npm test`
Expected: PASS（15 件）

- [ ] **Step 5: Commit**

```bash
git add sql/sheet_sync.sql scripts/sheet-sync/test/sync.test.mjs
git commit -m "feat(sql): 行動予定表ができた日に月間予定表へ後から足された行を知らせる関数を追加"
```

---

### Task 5: 月間予定表のタブを日ごとの行に分ける（Apps Script の純粋な関数）

**Files:**
- Create: `scripts/sheet-sync/month-parse.gs`
- Test: `scripts/sheet-sync/test/month-parse.test.mjs`

**Interfaces:**
- Consumes: `sheet-sync.gs` のグローバルの `COLUMNS`・`parseHeader_(line)`（Apps Script は同じプロジェクトのファイルでグローバルを共有する）
- Produces:
  - `parseMonthGrid_(values: string[][], year: number, month: number): { [date: 'YYYY-MM-DD']: { rows: object[], remnants: object[] } }`（`rows` は `kind:'row'` と休暇の `kind:'header'`、`remnants` は `kind:'remnant'`）
  - `findMonthSections_(values)`、`classifyMonthRow_(item)`、`normCell_(v)`、`pad2_(n)`

- [ ] **Step 1: 失敗するテストを書く**

`scripts/sheet-sync/test/month-parse.test.mjs`:

```js
// 月間予定表の読み取りのテスト。見本の表はここで作る（実データは使わない）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

const ctx = vm.createContext({})
for (const f of ['sheet-sync.gs', 'month-parse.gs']) {
  vm.runInContext(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), ctx, { filename: f })
}
const parse = (values, y, m) => JSON.parse(JSON.stringify(ctx.parseMonthGrid_(values, y, m)))

const W = 17
const H = ['タイプ', 'BOX', '号機', '物件名', '種別', '作業内容', '時間', '対応者', 'エリア', '県別', '移動', '同行者', '依頼番号', 'TIME', 'コース', '結果', '備考']
const blank = () => Array(7 * W).fill('')
const header = () => { const r = blank(); for (let k = 0; k < 7; k++) H.forEach((h, i) => { r[k * W + i] = h }); return r }
const days = (list) => { const r = blank(); list.forEach((d, k) => { if (d) r[k * W] = String(d) }); return r }
const notes = (map) => { const r = blank(); for (const [k, v] of Object.entries(map)) r[Number(k) * W] = v; return r }
const job = (k, fields) => { const r = blank(); for (const [label, v] of Object.entries(fields)) r[k * W + H.indexOf(label)] = v; return r }

// 2026 年 12 月: 1 日は火曜（左から 2 つ目の枠）
function december() {
  const titles = blank(); ['月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日', '日曜日'].forEach((t, k) => { titles[k * W] = t })
  return [
    titles,
    header(),                                   // 1 週目の上の見出し（読まない）
    days([null, 1, 2, 3, 4, 5, 6]),
    notes({ 1: '休暇：本間/高城\n障害：佐藤\n同行：池宮' }),
    header(),
    job(1, { タイプ: '\tWEHOC', 号機: '750236', 物件名: '物件A', 種別: '障害', 作業内容: '全BOX動作確認', 時間: '9：30', 対応者: '平本', 同行者: '吉沼\n池宮', コース: '1.9' }),
    job(1, { 号機: '932', 物件名: '物件G', 種別: '障害', 対応者: '11/30へ' }),
    job(1, { 号機: '38412', 物件名: '物件H', 種別: '障害', 対応者: 'キャンセル' }),
    job(1, { 種別: 'フリー', 対応者: '藤井', コース: '3' }),
    job(1, { 作業内容: '休暇', 対応者: '清水' }),
    job(2, { 号機: '60572', 物件名: '物件B', 種別: '定期', 対応者: '築地', 結果: '12/21へ' }),
    blank(),
    days([7, 8, 9, 10, 11, 12, 13]),
    notes({}),
    header(),
    job(0, { 物件名: '物件C（号機なし）', 種別: '工事', 対応者: '神崎', 時間: '10:00' }),
  ]
}

test('枠の日にちから日付を決め、予定の行を読む（全角コロン・先頭のタブ・同行者の改行をそろえる）', () => {
  const out = parse(december(), 2026, 12)
  const d1 = out['2026-12-01'].rows.filter(r => r.kind === 'row')
  assert.equal(d1.length, 1)
  assert.equal(d1[0].unit_number, '750236')
  assert.equal(d1[0].type, 'WEHOC')
  assert.equal(d1[0].target_time, '9:30')
  assert.equal(d1[0].staff_name, '平本')
  assert.equal(d1[0].co_worker, '吉沼,池宮')
  assert.equal(out['2026-12-07'].rows[0].property_name, '物件C（号機なし）')
})

test('灰色の行（「M/Dへ」「キャンセル」）は名残にする。結果の欄の「M/Dへ」も名残', () => {
  const out = parse(december(), 2026, 12)
  assert.deepEqual(out['2026-12-01'].remnants.map(r => [r.label, r.moved_to, r.unit_number]),
    [['移動済み', '11/30', '932'], ['キャンセル', '', '38412']])
  assert.deepEqual(out['2026-12-02'].remnants.map(r => [r.label, r.moved_to]), [['移動済み', '12/21']])
  assert.equal(out['2026-12-02'].rows.length, 0)
})

test('休暇は行・メモの欄の両方から休暇として読み、障害・同行は読まない。フリーの行は読まない', () => {
  const out = parse(december(), 2026, 12)
  const headers = out['2026-12-01'].rows.filter(r => r.kind === 'header')
  assert.deepEqual(headers.map(h => [h.label, h.staff_name]).sort(),
    [['休暇', '本間'], ['休暇', '清水'], ['休暇', '高城']])
  assert.ok(!out['2026-12-01'].rows.some(r => r.staff_name === '藤井'))
})

test('日にちの無い枠（前の月の日）は読まず、予定の無い日も空で返す', () => {
  const out = parse(december(), 2026, 12)
  assert.ok(!('2026-12-00' in out))
  assert.deepEqual(Object.keys(out).sort()[0], '2026-12-01')
  assert.deepEqual(out['2026-12-13'], { rows: [], remnants: [] })
  assert.equal(Object.keys(out).length, 13)
})
```

- [ ] **Step 2: テストを動かして失敗を確かめる**

Run: `cd scripts/sheet-sync; npm test`
Expected: FAIL（`month-parse.gs` が無い）

（シートの「コース」の列は読まない。コース番号は DB の関数が担当者マスタの番号から入れる。2026-12-08 にコース番号は画面から外した）

- [ ] **Step 3: `month-parse.gs` を作る**

`scripts/sheet-sync/month-parse.gs`:

```js
/**
 * 月間予定表（「2026　月間予定表」の「12月」などのタブ）の値を、日ごとの行に分ける。
 * Apps Script（sheet-sync.gs と同じプロジェクト）と Node のテストの両方で動く純粋な関数だけを置く。
 *
 * 表の形（2026-12-08 に 2026・2027 年のファイルで確かめた）:
 *   横に月〜日の 7 日分。1 日 17 列（列 1 + 17k から）。見出しは日別の行動予定表と同じ
 *   縦に週が並ぶ。1 列目が「タイプ」の行が見出しで、その 2 行上が日にち（数字）、1 行上がメモ（休暇：… 障害：…）
 *   週の行数は月によって違う。日にちが空の枠は前後の月の日
 *   灰色の行（別の日に移した名残）は、対応者か結果の欄に「12/7へ」「戻し」「キャンセル」と書かれている
 */

var MONTH_BLOCK_WIDTH = 17;
// メモの欄で休暇として読むラベル（DB の関数が休暇にするラベルと同じ）
var VACATION_LABELS = ['休暇', '公休', '有休', '有給', '有給休暇'];
var MOVED_RE = /^(\d{1,2})\s*[\/／]\s*(\d{1,2})\s*へ/;

/** セルの文字をそろえる: 全角コロン→半角、前後の空白・タブを取る */
function normCell_(v) {
  return String(v === null || v === undefined ? '' : v).replace(/：/g, ':').replace(/^[\s　]+|[\s　]+$/g, '');
}

function pad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

/** 週ごとの区切り（見出しの行・日にちの行・メモの行・終わりの行）を探す */
function findMonthSections_(values) {
  var headers = [];
  for (var r = 2; r < values.length; r++) {
    if (normCell_(values[r][0]) === 'タイプ') headers.push(r);
  }
  return headers.map(function (h, i) {
    return { dayRow: h - 2, noteRow: h - 1, headerRow: h, endRow: i + 1 < headers.length ? headers[i + 1] - 2 : values.length };
  });
}

/** 1 行の種類: 'remnant'（名残）/ 'vacation'（休暇）/ 'row'（予定）/ 'skip'（空・フリーなど） */
function classifyMonthRow_(item) {
  if (MOVED_RE.test(item.staff_name) || MOVED_RE.test(item.result)) return 'remnant';
  if (item.staff_name === '戻し' || item.staff_name === 'キャンセル') return 'remnant';
  if (item.description === '休暇' && item.staff_name) return 'vacation';
  if (item.work_type === 'フリー' && !item.unit_number && !item.property_name) return 'skip';
  if (item.unit_number || item.property_name) return 'row';
  return 'skip';
}

/** 名残: 行の各欄（号機・物件名・作業内容・時間・対応者…）をそのまま持たせ、種類と移した先を足す。予定表で同じ列の灰色の行として出す */
function remnantOf_(item) {
  var m = MOVED_RE.exec(item.staff_name) || MOVED_RE.exec(item.result);
  var label = item.staff_name === 'キャンセル' ? 'キャンセル' : item.staff_name === '戻し' ? '戻し' : '移動済み';
  var out = {};
  Object.keys(item).forEach(function (k) { out[k] = item[k] || ''; });
  out.kind = 'remnant';
  out.label = label;
  out.moved_to = label === '移動済み' && m ? Number(m[1]) + '/' + Number(m[2]) : '';
  return out;
}

/** タブの値（getDisplayValues の 2 次元配列）→ { 'YYYY-MM-DD': { rows: [...], remnants: [...] } } */
function parseMonthGrid_(values, year, month) {
  var out = {};
  findMonthSections_(values).forEach(function (sec) {
    var headerCells = values[sec.headerRow] || [];
    for (var c0 = 0; c0 < headerCells.length; c0 += MONTH_BLOCK_WIDTH) {
      var dayText = normCell_((values[sec.dayRow] || [])[c0]);
      if (!/^\d{1,2}$/.test(dayText)) continue;
      var date = year + '-' + pad2_(month) + '-' + pad2_(Number(dayText));
      var colOf = {};
      for (var c = c0; c < c0 + MONTH_BLOCK_WIDTH && c < headerCells.length; c++) {
        var key = COLUMNS[normCell_(headerCells[c])];
        if (key && colOf[key] === undefined) colOf[key] = c;
      }
      var day = out[date] || (out[date] = { rows: [], remnants: [] });

      // メモの欄: 休暇だけを読む（障害の当番・同行の並び・研修などは読まない）
      String((values[sec.noteRow] || [])[c0] || '').split(/\r?\n/).forEach(function (line) {
        parseHeader_(line).forEach(function (h) {
          if (VACATION_LABELS.indexOf(h.label) >= 0) day.rows.push(h);
        });
      });

      for (var r = sec.headerRow + 1; r < sec.endRow; r++) {
        var cells = values[r] || [];
        var item = {};
        Object.keys(colOf).forEach(function (k) { item[k] = normCell_(cells[colOf[k]]); });
        var kind = classifyMonthRow_(item);
        if (kind === 'skip') continue;
        if (kind === 'remnant') { day.remnants.push(remnantOf_(item)); continue; }
        if (kind === 'vacation') {
          day.rows.push({ kind: 'header', label: '休暇', staff_name: item.staff_name, target_time: '', note: '' });
          continue;
        }
        item.kind = 'row';
        // 同行者がセルの中で改行されている（「吉沼\n池宮」）→ カンマ区切りに
        var rawCo = String(cells[colOf.co_worker] || '');
        item.co_worker = rawCo ? rawCo.split(/\s*\n\s*/).map(function (s) { return s.trim(); }).filter(String).join(',') : '';
        day.rows.push(item);
      }
    }
  });
  return out;
}
```

- [ ] **Step 4: テストを動かす**

Run: `cd scripts/sheet-sync; npm test`
Expected: PASS（DB 15 件 ＋ 読み取り 4 件）

- [ ] **Step 5: Commit**

```bash
git add scripts/sheet-sync/month-parse.gs scripts/sheet-sync/test/month-parse.test.mjs
git commit -m "feat(sheet-sync): 月間予定表のタブを日ごとの予定・休暇・名残に分ける読み取りを追加"
```

---

### Task 6: 月間予定表の定期取り込み（Apps Script）と手順書

**Files:**
- Modify: `scripts/sheet-sync/sheet-sync.gs`
- Modify: `scripts/sheet-sync/README.md`

**Interfaces:**
- Consumes: `parseMonthGrid_`（Task 5）、DB の `fsm_sync_sheet_day(..., p_source)`（Task 3）、`fsm_check_monthly_locked`（Task 4）
- Produces: Apps Script の関数 `syncMonthly()`（10 分ごと）、`dryRunMonthly()`（試し）。`startSchedule()` / `stopSchedule()` は上田さんの版に月間のトリガーを足すだけ

Apps Script は Node で動かせないため、このタスクは手で確かめる（Step 5）。

- [ ] **Step 1: `CONFIG` を足す**

`sheet-sync.gs` の `CONFIG` の `TZ: 'Asia/Tokyo',` の後ろに:

```js
  // 月間予定表（年ごとのファイル。名前は「2026　月間予定表」。ファイル ID は秘密ではない）
  MONTHLY_FILE_IDS: {
    2026: '1OTGDXa3rHkLyMZaTkeQLPOiPLcPMEQP5g2vawdrZ5mY',
    2027: '1SU861sE1eJPU_i0AwyjV7k-fHe--RvloQIi_q1CqjVY',
  },
  // 月間予定表を今月から何か月分読むか
  MONTHS_AHEAD: 3,
```

- [ ] **Step 2: 定期実行に月間予定表を足す（上田さんの同期の仕組みはそのまま）**

`startSchedule` の `ScriptApp.newTrigger('sync').timeBased().everyMinutes(5).create();` の次の行に足す:

```js
  ScriptApp.newTrigger('syncMonthly').timeBased().everyMinutes(10).create();
```

同じ関数の `Logger.log('同期を始めました。…')` の文の最後の `'＋ 5 分ごとの見回り'` を `'＋ 5 分ごとの見回り ＋ 10 分ごとの月間予定表'` に変える。

`stopSchedule` の `if (h === 'sync' || h === 'onSheetChange') {` を次に変える（`TRIG_` の後片付けはそのまま。月間のトリガーには `TRIG_` が無いので消しても何も起きない）:

```js
    if (h === 'sync' || h === 'onSheetChange' || h === 'syncMonthly') {
```

- [ ] **Step 3: 月間予定表の取り込みを足す**

`/* ---------------- 1 日分 ---------------- */` の行の直前に、次を足す:

```js
/* ---------------- 月間予定表 ---------------- */

/**
 * 月間予定表の今月から 3 か月分を取り込む（10 分ごと。夜 20 時〜翌 7 時は 30 分ごと）。
 * 行動予定表の同期（sync・onSheetChange）が使うスクリプトの鍵（getScriptLock）は使わない:
 * 月間は 1〜2 分かかるので、使うと行動予定表の変更時トリガーが待たされて取りこぼす。
 * 月間どうしの重なりだけを別の鍵（getUserLock）で防ぐ。同じ日の月間・行動予定表が同時に送られても、DB の関数が日ごとに順番待ちにする。
 */
function syncMonthly() {
  var now = new Date();
  var hour = Number(Utilities.formatDate(now, CONFIG.TZ, 'H'));
  var minute = Number(Utilities.formatDate(now, CONFIG.TZ, 'm'));
  if ((hour < 7 || hour >= 20) && minute % 30 >= 10) return;
  var lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return; // 前の回がまだ動いている
  try {
    runMonthly_(false);
  } finally {
    lock.releaseLock();
  }
}

/** 月間予定表を「試し」で流す（DB は変わらない）。日ごとの件数を実行ログに出す */
function dryRunMonthly() {
  runMonthly_(true);
}

function runMonthly_(dryRun) {
  var token = PropertiesService.getScriptProperties().getProperty('FSM_SHEET_SYNC_TOKEN');
  if (!token) throw new Error('setup() を先に実行してください');
  var now = new Date();
  var today = Utilities.formatDate(now, CONFIG.TZ, 'yyyy-MM-dd');
  var dailyNames = {}; // 'yyyy-M' → その月の行動予定表のファイル名（MMDD）の一覧
  var total = { days: 0, locked: 0, inserted: 0, linked: 0, updated: 0, cancelled: 0, remnants: 0, handed_over: 0, late_rows: 0 };
  Logger.log((dryRun ? '【試し】' : '【本番】') + '月間予定表 ' + CONFIG.MONTHS_AHEAD + ' か月分');
  for (var i = 0; i < CONFIG.MONTHS_AHEAD; i++) {
    var y = Number(Utilities.formatDate(now, CONFIG.TZ, 'yyyy'));
    var m = Number(Utilities.formatDate(now, CONFIG.TZ, 'M')) + i;
    while (m > 12) { m -= 12; y += 1; }
    var days;
    try {
      days = readMonthTab_(y, m);
    } catch (e) {
      reportError_(token, y + '-' + pad2_(m) + '-01', e);
      Logger.log(y + '年' + m + '月 読めませんでした: ' + e);
      continue;
    }
    if (days === null) { Logger.log(y + '年' + m + '月 のファイルかタブがありません'); continue; }
    Object.keys(days).sort().forEach(function (date) {
      if (date < today) return;
      var d = days[date];
      total.days++;
      try {
        if (dailyExists_(date, dailyNames)) {
          // 行動予定表ができた日: 月間は読まず、後から足された行だけを知らせる（試しでは何もしない）
          total.locked++;
          if (!dryRun) {
            var lk = rpc_('fsm_check_monthly_locked', { p_token: token, p_date: date, p_rows: d.rows });
            total.late_rows += lk.late_rows || 0;
          }
          return;
        }
        var res = rpc_('fsm_sync_sheet_day', {
          p_token: token, p_date: date, p_rows: d.rows.concat(d.remnants), p_dry_run: dryRun, p_source: 'monthly',
        });
        ['inserted', 'linked', 'updated', 'cancelled', 'remnants', 'handed_over'].forEach(function (k) { total[k] += res[k] || 0; });
        if (dryRun) {
          Logger.log([date, '行 ' + res.sheet_rows, '追加 ' + res.inserted, '結び付け ' + res.linked, '更新 ' + res.updated,
            'キャンセル ' + res.cancelled, '名残 ' + res.remnants, '引き継ぎ ' + res.handed_over].join('  '));
        }
      } catch (e) {
        reportError_(token, date, e);
        Logger.log(date + ' 失敗: ' + e);
      }
    });
  }
  Logger.log('合計: ' + JSON.stringify(total));
}

/** 月間予定表の「M月」のタブを読む。ファイルかタブが無ければ null */
function readMonthTab_(year, month) {
  var id = CONFIG.MONTHLY_FILE_IDS[year];
  if (!id) return null;
  var sheet = SpreadsheetApp.openById(id).getSheetByName(month + '月');
  if (!sheet) return null;
  return parseMonthGrid_(sheet.getDataRange().getDisplayValues(), year, month);
}

/** その日の行動予定表のファイル（1．行動予定表/YYYY年/M月/MMDD）があるか。月ごとに一覧を 1 回だけ読む（dayFile_ と同じ決まり） */
function dailyExists_(date, cache) {
  var y = Number(date.slice(0, 4));
  var m = Number(date.slice(5, 7));
  var k = y + '-' + m;
  if (!cache[k]) {
    cache[k] = {};
    var folder = monthFolder_(y, m);
    if (folder) {
      var it = folder.getFiles();
      while (it.hasNext()) {
        var f = it.next();
        if (f.getMimeType() === MimeType.GOOGLE_SHEETS && !f.isTrashed()) cache[k][f.getName()] = true;
      }
    }
  }
  return !!cache[k][date.slice(5, 7) + date.slice(8, 10)];
}
```

`syncDay_` の `var res = rpc_('fsm_sync_sheet_day', ...)` の行を、取り込み元を明示する形にする（DB の関数は `p_source` を省くと `daily` なので、本番の Apps Script を貼り替える前でも動く）:

```js
  var res = rpc_('fsm_sync_sheet_day', { p_token: token, p_date: day, p_rows: rows, p_dry_run: dryRun, p_source: 'daily' });
```

ファイル冒頭の「使い方」のコメントの 4 の後ろに足す:

```js
 *   5. 月間予定表: dryRunMonthly() で今月から 3 か月分を「試し」に流して件数を確かめる。startSchedule() で 10 分ごとの取り込みも始まる
 *      （同じプロジェクトに month-parse.gs も貼ること）
```

- [ ] **Step 4: README に月間予定表の段落を足す**

`scripts/sheet-sync/README.md` は上田さんの今の文（変更時トリガー・見回りの説明）を残し、次だけ直す。

(a) 1 行目の見出しを `# 行動予定表・月間予定表の自動取り込み（Google Apps Script・PC 不要）` にする。

(b) `## 0. 先に DB（富本さん）` の本文の後ろに足す:

```markdown
2026-12-08 に 1 回目を流した。月間予定表・スモール対象メンバーの対応（`staff.system_managed` の列、`fsm_sheet_rows` の `source`/`owner` の列、名残・お知らせの表、関数の作り直し、`schedules` のトリガー）を入れたあとは、同じファイルをもう一度丸ごと流す（全体が 1 つのまとまりなので、途中で失敗したら何も変わらない）。
```

(c) `## 1. Apps Script を用意する（上田さん）` の 2 の後ろに足す:

```markdown
   - 月間予定表も取り込むときは、同じプロジェクトにファイル `month-parse.gs` を足して中身を貼る（`sheet-sync.gs` と同じプロジェクトでないと動かない）
```

(d) `## 注意` の見出しの直前に足す:

````markdown
## 月間予定表（2026-12-08 追加）

- 「2026　月間予定表」など年ごとのファイルの、今月から 3 か月分のタブを 10 分ごと（夜 20 時〜翌 7 時は 30 分ごと）に読む。ファイル ID は `CONFIG.MONTHLY_FILE_IDS`
- **行動予定表のファイルがまだ無い日だけ**取り込む。行動予定表ができた日は月間を読まず、後から足された行はアプリに「行動予定表に書いてください」と出す
- 行動予定表ができると、月間から入れた予定は同じ予定のまま行動予定表の管理に移る。行動予定表に写されなかった予定はキャンセルになる
- 「フリー」の行は読まない。休暇は行・メモの欄の両方から読む。灰色の行（「12/7へ」「戻し」「キャンセル」）は予定にせず、元の日のいちばん下に名残として出す
- 担当者マスタで「システム入力」の印を付けた人（スモール対象メンバー）の予定は、シートから取り込まずシステムで管理する
- 試し: `dryRunMonthly`（DB は変わらない）。実行ログの列は 行・追加・結び付け・更新・キャンセル・名残・引き継ぎ
- 年が変わる前に、翌年の月間予定表のファイル ID を `CONFIG.MONTHLY_FILE_IDS` に足す
- 設計: `docs/superpowers/specs/2026-12-08-monthly-sheet-sync-design.md`

````

- [ ] **Step 5: 手で確かめる（構文と読み取り）**

1. Run: `cd scripts/sheet-sync; npm test` → Expected: PASS（`sheet-sync.gs` を vm で読み込むので、構文の誤りがあればここで落ちる）
2. Run: `node -e "require('vm').createContext({}); new (require('vm').Script)(require('fs').readFileSync('scripts/sheet-sync/sheet-sync.gs','utf8'))"`（リポジトリの直下で） → Expected: 何も出ない
3. 本番の Apps Script での確認は、富本さんが SQL を流したあとの「始める前の作業」（Task 9）で行う

- [ ] **Step 6: Commit**

```bash
git add scripts/sheet-sync/sheet-sync.gs scripts/sheet-sync/README.md
git commit -m "feat(sheet-sync): 月間予定表 3 か月分の定期取り込みと試し実行を追加"
```

---

### Task 7: 担当者マスタに「システム入力」の切り替え

**Files:**
- Modify: `frontend/src/types.ts`（`export interface Staff`。2026-12-08 時点で 45〜55 行目）
- Modify: `frontend/src/components/MasterManagementView.tsx`（ハンドラーは `handleDeleteStaff` の前、表は `<th>状態</th>` の後ろと各行の状態のセルの後ろ）

**Interfaces:**
- Produces: `Staff.system_managed?: boolean`

- [ ] **Step 1: 型を足す**

`frontend/src/types.ts` の `export interface Staff {` の中の `branch?: Branch; // 所属拠点 (tokyo / osaka)` の後ろに（同じ行がほかの interface にもあるので、`Staff` の中のものを直す）:

```ts
  system_managed?: boolean; // スモール対象メンバー（予定をシステムで入力し、シートから取り込まない）
```

- [ ] **Step 2: 切り替えのハンドラーを足す**

`MasterManagementView.tsx` の `const handleDeleteStaff = async (id: number, name: string) => {` の直前に:

```tsx
  // スモール対象メンバーの切り替え（シートの取り込み ⇄ システムで入力）
  const handleToggleSystemManaged = async (st: Staff, next: boolean) => {
    const msg = next
      ? `${st.name} さんを「システムで入力」にします。\nこの人の予定はシートから取り込まず、システムで管理します。よろしいですか？`
      : `${st.name} さんの予定を、シートからの取り込みに戻します。よろしいですか？`;
    if (!window.confirm(msg)) return;
    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('staff').update({ system_managed: next }).eq('id', st.id);
      if (error) throw new Error(error.message);
      onRefresh();
    } catch (err: any) {
      alert(`${err.message || '更新に失敗しました。'}\n（DB に system_managed の列が無いときは、sql/sheet_sync.sql を流してください）`);
    } finally {
      setIsSubmitting(false);
    }
  };

```

- [ ] **Step 3: 一覧に列を足す**

見出しの `<th style={{ width: '100px' }}>状態</th>` の直後に:

```tsx
                    <th style={{ width: '110px', textAlign: 'center' }} title="スモール対象メンバー。印のある人の予定はシートから取り込まず、システムで入力します">システム入力</th>
```

各行で、状態（`isActive` で表示を変えているセル）の `</td>` の直後に:

```tsx
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={!!st.system_managed}
                            disabled={isSubmitting}
                            aria-label={`${st.name} さんをシステムで入力する`}
                            onChange={(e) => handleToggleSystemManaged(st, e.target.checked)}
                          />
                        </td>
```

もし同じ表に `colSpan` を使う行（空のときの案内など）があれば、その数を 1 増やす（`grep -n colSpan frontend/src/components/MasterManagementView.tsx` で確かめる）。

- [ ] **Step 4: ビルドとテスト**

Run: `cd frontend; npm run build; npx vitest run`
Expected: 型エラー 0 件、テストはすべて PASS（140 件以上）

- [ ] **Step 5: Commit**

```bash
git add frontend/src/types.ts frontend/src/components/MasterManagementView.tsx
git commit -m "feat: 担当者マスタにスモール対象メンバー（システム入力）の切り替えを追加"
```

---

### Task 8: 名残（灰色の行）の表示とお知らせの帯

**Files:**
- Create: `frontend/src/utils/sheetSync.ts`
- Create: `frontend/src/utils/sheetSync.test.ts`
- Create: `frontend/src/hooks/useSheetSync.ts`
- Create: `frontend/src/components/shared/SheetSync.tsx`
- Create: `frontend/src/components/shared/SheetSync.css`
- Create: `frontend/src/components/shared/SheetSync.test.tsx`
- Modify: `frontend/src/components/CalendarView.tsx`（import、`currentDate` の state の後ろ、`weeks` の描画の前、週ごとの `maxRows`、日ごとの `<tbody>` の行）

**Interfaces:**
- Consumes: DB の `fsm_sheet_remnants`・`fsm_sheet_notices`（読むだけ）・`fsm_resolve_notice(p_id)`（Task 2）
- Produces:
  - `SheetRemnant`・`SheetNotice` 型、`groupRemnantsByDate(items)`、`remnantNote(r)`、`remnantCell(r, field)`、`fetchRemnants(from, to)`、`fetchOpenNotices()`、`resolveNotice(id)`
  - `useSheetSync(from: string, to: string): { remnantsByDate: Record<string, SheetRemnant[]>; notices: SheetNotice[]; resolve: (id: number) => Promise<void> }`
  - `<SheetRemnantRow item: SheetRemnant fields: string[] cellClassName?: string />`（表の 1 行 `<tr>`）、`<SheetNoticeBar notices: SheetNotice[] onResolve: (id: number) => void />`

- [ ] **Step 1: 失敗するテストを書く**

`frontend/src/utils/sheetSync.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest'
vi.mock('../supabaseClient', () => ({ supabase: {} }))
import { groupRemnantsByDate, remnantNote, remnantCell, type SheetRemnant } from './sheetSync'

const rem = (over: Partial<SheetRemnant>): SheetRemnant => ({
  id: 1, work_date: '2026-12-09', label: '移動済み', moved_to: '12/7', unit_number: '932',
  property_name: '物件G', work_type: '障害', staff_text: '12/7へ', sort_order: 1,
  cells: { unit_number: '932', property_name: '物件G', work_type: '障害', description: '扉の確認', staff_name: '12/7へ', notes: '鍵は管理人室' },
  ...over,
})

describe('groupRemnantsByDate', () => {
  it('日付ごとにまとめ、シートの並び順にそろえる', () => {
    const out = groupRemnantsByDate([
      rem({ id: 2, sort_order: 2 }), rem({ id: 1, sort_order: 1 }), rem({ id: 3, work_date: '2026-12-10' }),
    ])
    expect(out['2026-12-09'].map(r => r.id)).toEqual([1, 2])
    expect(out['2026-12-10'].map(r => r.id)).toEqual([3])
  })
})

describe('remnantNote', () => {
  it('移動済みは「12/7へ移動」、キャンセル・戻しはそのまま', () => {
    expect(remnantNote(rem({}))).toBe('12/7へ移動')
    expect(remnantNote(rem({ label: 'キャンセル', moved_to: null }))).toBe('キャンセル')
    expect(remnantNote(rem({ label: '戻し', moved_to: null }))).toBe('戻し')
  })
})

describe('remnantCell', () => {
  it('各欄はシートの文字。備考は「12/7へ移動」を先頭に、元の備考を後ろに付ける。所要時間は空', () => {
    expect(remnantCell(rem({}), 'property_name')).toBe('物件G')
    expect(remnantCell(rem({}), 'staff_name')).toBe('12/7へ')
    expect(remnantCell(rem({}), 'notes')).toBe('12/7へ移動　鍵は管理人室')
    expect(remnantCell(rem({}), 'time_limit')).toBe('')
    expect(remnantCell(rem({ cells: null }), 'notes')).toBe('12/7へ移動')
  })
})
```

`frontend/src/components/shared/SheetSync.test.tsx`:

```tsx
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
vi.mock('../../supabaseClient', () => ({ supabase: {} }))
import { SheetRemnantRow, SheetNoticeBar } from './SheetSync'
import type { SheetNotice } from '../../utils/sheetSync'

describe('SheetRemnantRow', () => {
  it('予定表と同じ列の灰色の行を出し、備考の列に「12/7へ移動」を入れる', () => {
    const item = { id: 1, work_date: '2026-12-09', label: '移動済み', moved_to: '12/7', unit_number: '932', property_name: '物件G', work_type: '障害', staff_text: '12/7へ', sort_order: 1, cells: { unit_number: '932', property_name: '物件G', work_type: '障害', staff_name: '12/7へ' } }
    const { container } = render(
      <table><tbody><SheetRemnantRow item={item} fields={['unit_number', 'property_name', 'staff_name', 'notes']} /></tbody></table>
    )
    const row = container.querySelector('tr.sheet-remnant-row')
    expect(row).not.toBeNull()
    const cells = Array.from(row!.querySelectorAll('td')).map(td => td.textContent)
    expect(cells).toEqual(['932', '物件G', '12/7へ', '12/7へ移動'])
  })
})

describe('SheetNoticeBar', () => {
  const notices: SheetNotice[] = [
    { id: 1, created_at: '2026-12-08T06:00:00Z', work_date: '2026-12-09', kind: 'write_in_daily', schedule_id: null, message: '後から書き足されています' },
    { id: 2, created_at: '2026-12-08T06:00:00Z', work_date: '2026-12-10', kind: 'sheet_entry_needed', schedule_id: 5, message: '物件Eをシートに書いてください' },
  ]
  it('件数を出し、開くと中身と「確認した」ボタンを出す（シート記入待ちは自動で消えるのでボタンなし）', () => {
    const onResolve = vi.fn()
    render(<SheetNoticeBar notices={notices} onResolve={onResolve} />)
    fireEvent.click(screen.getByRole('button', { name: /シート取り込みのお知らせ 2 件/ }))
    expect(screen.getByText('後から書き足されています')).toBeInTheDocument()
    const buttons = screen.getAllByRole('button', { name: '確認した' })
    expect(buttons).toHaveLength(1)
    fireEvent.click(buttons[0])
    expect(onResolve).toHaveBeenCalledWith(1)
  })
  it('お知らせが無ければ何も出さない', () => {
    const { container } = render(<SheetNoticeBar notices={[]} onResolve={() => {}} />)
    expect(container.firstChild).toBeNull()
  })
})
```

- [ ] **Step 2: テストを動かして失敗を確かめる**

Run: `cd frontend; npx vitest run src/utils/sheetSync.test.ts src/components/shared/SheetSync.test.tsx`
Expected: FAIL（モジュールが無い）

- [ ] **Step 3: `utils/sheetSync.ts` を作る**

```ts
import { supabase } from '../supabaseClient'

/** 月間予定表の灰色の行の名残（予定ではない。元の日のいちばん下に灰色の行で出す） */
export interface SheetRemnant {
  id: number
  work_date: string
  label: string // 移動済み / キャンセル / 戻し
  moved_to: string | null
  unit_number: string | null
  property_name: string | null
  work_type: string | null
  staff_text: string | null
  sort_order: number
  cells: Record<string, string> | null // シートの行の各欄（列の名前は schedules と同じ）
}

export type SheetNoticeKind = 'write_in_daily' | 'enter_in_system' | 'handed_over' | 'sheet_entry_needed'

/** シート取り込みのお知らせ */
export interface SheetNotice {
  id: number
  created_at: string
  work_date: string
  kind: SheetNoticeKind
  schedule_id: number | null
  message: string
}

export function groupRemnantsByDate(items: SheetRemnant[]): Record<string, SheetRemnant[]> {
  const out: Record<string, SheetRemnant[]> = {}
  for (const r of items) (out[r.work_date] ??= []).push(r)
  for (const list of Object.values(out)) list.sort((a, b) => a.sort_order - b.sort_order)
  return out
}

/** 備考の列に入れる文: 「12/7へ移動」/「キャンセル」/「戻し」 */
export function remnantNote(r: SheetRemnant): string {
  return r.label === '移動済み' && r.moved_to ? `${r.moved_to}へ移動` : r.label
}

/** 灰色の行の 1 つの欄の文字。備考は remnantNote を先頭に、元の備考を後ろに付ける。所要時間（シートに無い）は空 */
export function remnantCell(r: SheetRemnant, field: string): string {
  if (field === 'notes') return [remnantNote(r), r.cells?.notes].filter(Boolean).join('　')
  if (field === 'time_limit') return ''
  return r.cells?.[field] ?? ''
}

export async function fetchRemnants(from: string, to: string): Promise<SheetRemnant[]> {
  const { data, error } = await supabase.from('fsm_sheet_remnants').select('*').gte('work_date', from).lte('work_date', to)
  if (error) throw error
  return (data ?? []) as SheetRemnant[]
}

export async function fetchOpenNotices(): Promise<SheetNotice[]> {
  const { data, error } = await supabase
    .from('fsm_sheet_notices')
    .select('id, created_at, work_date, kind, schedule_id, message')
    .is('resolved_at', null)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw error
  return (data ?? []) as SheetNotice[]
}

export async function resolveNotice(id: number): Promise<void> {
  const { error } = await supabase.rpc('fsm_resolve_notice', { p_id: id })
  if (error) throw error
}
```

- [ ] **Step 4: `hooks/useSheetSync.ts` を作る**

```ts
import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchOpenNotices, fetchRemnants, groupRemnantsByDate, resolveNotice, type SheetNotice, type SheetRemnant } from '../utils/sheetSync'

/**
 * シート取り込みの名残・お知らせを読む（1 分ごとに読み直す）。
 * DB にまだ表が無い間（sql/sheet_sync.sql を流す前）は、黙って空のままにする。
 */
export function useSheetSync(from: string, to: string) {
  const [remnants, setRemnants] = useState<SheetRemnant[]>([])
  const [notices, setNotices] = useState<SheetNotice[]>([])

  const load = useCallback(async () => {
    try {
      const [r, n] = await Promise.all([fetchRemnants(from, to), fetchOpenNotices()])
      setRemnants(r)
      setNotices(n)
    } catch (e) {
      console.warn('シート取り込みの情報を読めませんでした', e)
    }
  }, [from, to])

  useEffect(() => {
    void load()
    const t = window.setInterval(() => { void load() }, 60_000)
    return () => window.clearInterval(t)
  }, [load])

  const resolve = useCallback(async (id: number) => {
    await resolveNotice(id)
    setNotices(prev => prev.filter(x => x.id !== id))
  }, [])

  const remnantsByDate = useMemo(() => groupRemnantsByDate(remnants), [remnants])
  return { remnantsByDate, notices, resolve }
}
```

- [ ] **Step 5: `components/shared/SheetSync.tsx` と CSS を作る**

`SheetSync.tsx`:

```tsx
import { useState } from 'react'
import { remnantCell, type SheetNotice, type SheetNoticeKind, type SheetRemnant } from '../../utils/sheetSync'
import './SheetSync.css'

const KIND_LABEL: Record<SheetNoticeKind, string> = {
  write_in_daily: '行動予定表に書いてください',
  enter_in_system: 'システムで入力してください',
  handed_over: 'システムに引き継ぎました',
  sheet_entry_needed: 'シート記入待ち',
}

/**
 * 日のいちばん下に出す名残（移動済み・キャンセル・戻し）の 1 行。予定表と同じ列で灰色に塗る。
 * 予定ではないので、選択・編集・コピーの対象にせず、件数・FE 画面にも含めない
 */
export function SheetRemnantRow({ item, fields, cellClassName = '' }: { item: SheetRemnant; fields: string[]; cellClassName?: string }) {
  return (
    <tr className="sheet-remnant-row" aria-label={`${item.label}の名残`}>
      {fields.map(f => (
        <td key={f} className={`sheet-remnant-cell ${f === 'notes' ? 'is-note' : ''} ${cellClassName}`}>
          {remnantCell(item, f)}
        </td>
      ))}
    </tr>
  )
}

/** シート取り込みのお知らせの帯（たたんで件数だけ。押すと開く） */
export function SheetNoticeBar({ notices, onResolve }: { notices: SheetNotice[]; onResolve: (id: number) => void }) {
  const [open, setOpen] = useState(false)
  if (notices.length === 0) return null
  return (
    <div className="sheet-notice-bar" role="status">
      <button type="button" className="sheet-notice-summary" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        シート取り込みのお知らせ {notices.length} 件
      </button>
      {open && (
        <ul className="sheet-notice-list">
          {notices.map(n => (
            <li key={n.id} className="sheet-notice-item">
              <span className={`sheet-notice-kind is-${n.kind}`}>{KIND_LABEL[n.kind]}</span>
              <span className="sheet-notice-message">{n.message}</span>
              {n.kind !== 'sheet_entry_needed' && (
                <button type="button" className="sheet-notice-resolve" onClick={() => onResolve(n.id)}>確認した</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
```

`SheetSync.css`（色はテーマの変数を使う。`index.css` に無い変数を使わない）:

```css
/* 名残の行: 予定表と同じ列で、行全体を灰色に塗る（シートの灰色の行と同じ見た目）。高さは表のほかの行と同じ */
.day-calendar-table .sheet-remnant-row td.sheet-remnant-cell {
  background: var(--bg-tertiary);
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: default;
}
.day-calendar-table .sheet-remnant-row td.sheet-remnant-cell.is-note {
  color: var(--text-secondary);
  font-weight: 600;
}

.sheet-notice-bar {
  margin: 0 0 8px;
  border: 1px solid var(--border-color, #d0d5dd);
  border-radius: 8px;
  background: var(--bg-secondary, #fff);
}
.sheet-notice-summary {
  width: 100%;
  text-align: left;
  padding: 6px 12px;
  background: none;
  border: none;
  font-weight: 600;
  color: var(--text-primary, inherit);
  cursor: pointer;
}
.sheet-notice-list { list-style: none; margin: 0; padding: 0 12px 8px; display: flex; flex-direction: column; gap: 6px; }
.sheet-notice-item { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.sheet-notice-kind { flex: none; font-weight: 600; color: var(--primary, #4f46e5); }
.sheet-notice-kind.is-write_in_daily,
.sheet-notice-kind.is-enter_in_system { color: var(--danger, #d92d20); }
.sheet-notice-message { flex: 1; }
.sheet-notice-resolve { flex: none; font-size: 12px; }
```

名残の行で使う `--bg-tertiary`・`--text-muted`・`--text-secondary` は 2026-12-08 に `index.css` で明るい・暗いテーマとも定義済みと確かめた。お知らせの帯の `var(--...)` は、実装時に `frontend/src/index.css` を開いて定義済みの名前か確かめ、違う名前ならテーマの名前に合わせる（PR #2 で「未定義の色の変数」による表示崩れを直した経緯があるため）。

- [ ] **Step 6: テストを動かす**

Run: `cd frontend; npx vitest run src/utils/sheetSync.test.ts src/components/shared/SheetSync.test.tsx`
Expected: PASS（6 件）

- [ ] **Step 7: CalendarView に組み込む**

(a) import の段落（`import './CalendarView.css';` の前）に:

```tsx
import { useSheetSync } from '../hooks/useSheetSync';
import { SheetRemnantRow, SheetNoticeBar } from './shared/SheetSync';
```

(b) `const [currentDate, setCurrentDate] = useState(new Date());`（291 行目付近）の直後に:

```tsx
  // シート取り込みの名残・お知らせ（表示中の月の前後 1 週間）
  const sheetFrom = getLocalDateString(new Date(currentDate.getFullYear(), currentDate.getMonth(), 1 - 7));
  const sheetTo = getLocalDateString(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 7));
  const { remnantsByDate, notices: sheetNotices, resolve: resolveSheetNotice } = useSheetSync(sheetFrom, sheetTo);
```

`getLocalDateString` がこの位置より後で宣言されている（`const getLocalDateString = ...` がコンポーネントの中にある）場合は、宣言の後ろへ移す。`grep -n "getLocalDateString =" frontend/src/components/CalendarView.tsx` で確かめる。

(c) 週の描画の直前、`<div className={viewMode === 'card' ? 'month-layout' : 'weeks-plain'}>`（2741 行目付近）の直前に:

```tsx
        <SheetNoticeBar notices={sheetNotices} onResolve={(id) => { void resolveSheetNotice(id); }} />
```

(d) 名残を、その日の表の**いちばん下の行**に灰色の行で出す。週の 7 日の表は横に並び、行の数をそろえて高さを合わせているので、名残も行の数に入れる。

週ごとの行の数（2824 行目付近）を次に置き換える:

```tsx
          // 最多の予定行数を求める (デフォルトで32名いるため、最低でも32行)。名残（灰色の行）もいちばん下の行として数える
          const maxRows = Math.max(...parsedDaysData.map(d => d.schedules.length + (remnantsByDate[d.dateStr]?.length ?? 0)), 32);
```

（`parsedDaysData` の要素の日付の名前が `dateStr` でなければ、その名前に合わせる）

日ごとの表の `<tbody>` の中（3394 行目付近）の `{Array.from({ length: maxRows }).map((_, rowIndex) => {` の直後、`const schedule = daySchedules[rowIndex];` の前に足す:

```tsx
                            // いちばん下の行は名残（移動済み・キャンセル・戻し）。予定の行・空の行より下に、灰色で出す
                            const dayRemnants = remnantsByDate[day.dateStr] ?? [];
                            const remnantIndex = rowIndex - (maxRows - dayRemnants.length);
                            if (remnantIndex >= 0) {
                              return (
                                <SheetRemnantRow
                                  key={`remnant-${dayRemnants[remnantIndex].id}`}
                                  item={dayRemnants[remnantIndex]}
                                  fields={FIELD_ORDER as string[]}
                                  cellClassName={isToday ? 'today-td' : ''}
                                />
                              );
                            }
```

ここの `day` は、同じ `.map` の中で `daySchedules` を作っている日の変数と同じもの（名前が違えばそれに合わせる）。`FIELD_ORDER` は表の列の並び（依頼番号〜備考の 15 列）で、灰色の行も同じ並びになる。予定が多くて名残と重なることは無い（`maxRows` に名残の数を足しているため）。

- [ ] **Step 8: ビルドと全テスト**

Run: `cd frontend; npm run build; npx vitest run`
Expected: 型エラー 0 件、テストはすべて PASS

- [ ] **Step 9: 画面で確かめる**

`npm run dev` で開き、月間予定の「表」を表示する。

1. DB に表がまだ無いので、名残・お知らせは出ず、コンソールに `シート取り込みの情報を読めませんでした` の警告が 1 分ごとに出るだけで、画面が崩れないことを確かめる
2. 灰色の行の見た目は、開発者ツールのコンソールで `useSheetSync` の代わりに見本を返すよう一時的に書き換えて確かめる（確かめたら元に戻す。コミットしない）: いちばん下に灰色の行が出る・列が見出しとそろう・備考に「12/7へ移動」・同じ週のほかの日と高さがそろう
3. 矢印キーで予定のセルを動いたとき、灰色の行に入らない（入ってしまう場合は、セル移動がその行を飛ばすようにする）・灰色の行をクリックしても編集画面が開かない・範囲コピーに灰色の行が入らないことを確かめる

- [ ] **Step 10: Commit**

```bash
git add frontend/src/utils/sheetSync.ts frontend/src/utils/sheetSync.test.ts frontend/src/hooks/useSheetSync.ts frontend/src/components/shared/SheetSync.tsx frontend/src/components/shared/SheetSync.css frontend/src/components/shared/SheetSync.test.tsx frontend/src/components/CalendarView.tsx
git commit -m "feat: 月間予定の表に名残（移動済み・キャンセル）とシート取り込みのお知らせを表示"
```

---

### Task 9: ドキュメントと本番の前の確認

**Files:**
- Modify: `specification.md`（末尾に章を足す）
- Modify: `walkthrough.md`（日付見出しを足す。既存の並びに合わせ、末尾に足す）

- [ ] **Step 1: `specification.md` に章を足す**

末尾に「月間予定表・行動予定表の自動取り込み（スモール期間）」の章を足し、次を書く: 背景（スモール期間のシート併用・東京だけ）、どの日をどちらのシートから読むか、行の種類ごとの扱い（予定・休暇・フリーは読まない・名残）、スモール対象メンバーと管理元の行き来、DB の変更（`staff.system_managed`・`fsm_sheet_rows.source/owner`・`fsm_sheet_remnants`・`fsm_sheet_notices`・トリガー・関数）、アプリの変更（担当者マスタ・名残・お知らせの帯）、影響範囲（`sql/sheet_sync.sql` の 1 回目は 2026-12-08 に本番へ適用済みで、今回の分は流し直しを待つ状態。`schedules` への書き込みは関数の中だけ・トリガーは `staff_id` の変更と追加のときにお知らせを足すだけ）。設計書 `docs/superpowers/specs/2026-12-08-monthly-sheet-sync-design.md` へのリンクを付ける。

- [ ] **Step 2: `walkthrough.md` に追記する**

`## 2026-12-08: 月間予定表・行動予定表の自動取り込み（スモール期間）` の見出しで、1. ご要望（富本さん: シートで更新した予定をシステムに自動反映したい・月間予定表 3 か月分・東京だけ・大阪は直接入力・スモール対象メンバーはシステム管理）、2. 対応内容（タスク 1〜8 の要約）、3. 検証結果（`scripts/sheet-sync` の `npm test` の件数、`frontend` の `npm run build` と `npx vitest run` の件数）、4. 本番の前に残っている作業（下の Step 4）を書く。

- [ ] **Step 3: 全体を確かめる**

Run: `cd scripts/sheet-sync; npm test`
Expected: PASS（19 件）

Run: `cd frontend; npm run build; npx vitest run`
Expected: 型エラー 0 件、すべて PASS

- [ ] **Step 4: 本番の前に残る作業を書き出す（実行はしない）**

`walkthrough.md` の 4 に、次をそのまま書く（どれも富本さんの確認のあとで行う）:

1. 上田さんに `develop` の変更を見てもらう（`sql/sheet_sync.sql`・`scripts/sheet-sync/`）
2. 富本さんが Supabase の SQL Editor で `sql/sheet_sync.sql` を**もう一度丸ごと**流す（2026-12-08 の 1 回目に、列・表・関数・トリガーが足される。全体が 1 つのまとまりなので、失敗したら何も変わらない）
3. 上田さんの Apps Script のプロジェクト（トークンは登録済み）に `month-parse.gs` を足し、`sheet-sync.gs` を新しい版に貼り替える → `dryRunMonthly()` で件数を富本さん・上田さんで確かめる
4. 件数に問題なければ `startSchedule()` を実行し直す（行動予定表の同期に、10 分ごとの月間予定表が加わる）
5. スモール対象メンバーが決まったら、担当者マスタで「システム入力」に印を付ける
6. `main` への反映は富本さんの「本番に適用」の指示のあと

- [ ] **Step 5: Commit**

```bash
git add specification.md walkthrough.md
git commit -m "docs: 月間予定表・行動予定表の自動取り込みの仕様と変更履歴を追記"
```
