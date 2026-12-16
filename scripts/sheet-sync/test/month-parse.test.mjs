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

test('同じ人の休暇がメモの欄と休暇の行の両方にあっても、休暇は 1 件だけ（空白の違いもそろえる）', () => {
  const values = [
    days([1, 2]),
    notes({ 0: '有休：本間\n休暇：高城', 1: '休暇：本間' }),
    header(),
    job(0, { 作業内容: '休暇', 対応者: '本 間' }),
    job(0, { 作業内容: '休暇', 対応者: '清水' }),
    job(1, { 作業内容: '休暇', 対応者: '本間' }),
  ]
  const out = parse(values, 2026, 12)
  const vac = (d) => out[d].rows.filter(r => r.kind === 'header').map(h => [h.label, h.staff_name])
  assert.deepEqual(vac('2026-12-01'), [['有休', '本間'], ['休暇', '高城'], ['休暇', '清水']])
  assert.deepEqual(vac('2026-12-02'), [['休暇', '本間']])
})

test('行動予定表の 1 行目で、名前の所が時刻だけの全員の行事（賞与授与式：9:00（本社3F））は、担当の無い社内予定にする', () => {
  const line = '休暇：藤田/高田(PM)/伊比/池宮　　吉沼：営業　　　　賞与授与式：9:00（本社3F）'
  const out = JSON.parse(JSON.stringify(ctx.parseHeader_(line)))
  assert.deepEqual(out.map(h => [h.label, h.staff_name, h.target_time, h.note]),
    [['休暇', '藤田', '', ''], ['休暇', '高田', '', 'PM'], ['休暇', '伊比', '', ''], ['休暇', '池宮', '', ''], ['吉沼', '営業', '', ''],
     ['賞与授与式', '', '9:00', '本社3F']])
  // 時刻の書き方が違っても同じ（13時・10:00～12:00）
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.parseHeader_('全体朝礼：13時　安全大会：10:00～12:00（本社）'))).map(h => [h.label, h.staff_name, h.target_time, h.note]),
    [['全体朝礼', '', '13時', ''], ['安全大会', '', '10:00~12:00', '本社']])
  // 人の名前に時刻のかっこが付くのは今までどおり（下田（8:30））
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.parseHeader_('健康診断：下田（8:30）'))).map(h => [h.staff_name, h.target_time]), [['下田', '8:30']])
})
