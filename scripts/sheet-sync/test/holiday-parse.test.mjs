// 休日出勤表の読み取りのテスト。見本の表はここで作る（実データの形だけまねる）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

const ctx = vm.createContext({})
for (const f of ['sheet-sync.gs', 'month-parse.gs', 'holiday-duty.gs']) {
  vm.runInContext(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), ctx, { filename: f })
}
const plain = (v) => JSON.parse(JSON.stringify(v))
const parse = (values, y, m) => plain(ctx.parseHolidayGrid_(values, y, m))
const tabMonth = (name) => plain(ctx.holidayTabMonth_(name))

// 「27年1月」のタブの形: 12 行目に日付、その下にディス・事務・外回り1〜12・他部署、そのあと「現在」と別業務出勤枠
function january() {
  const W = 16
  const r = (b, cells = [], extra = {}) => {
    const row = Array(W).fill('')
    row[1] = b
    cells.forEach((v, i) => { row[2 + i] = v })
    for (const [k, v] of Object.entries(extra)) row[Number(k)] = v
    return row
  }
  return [
    r('入力はグループ長以上でお願いいたします。', [], { 0: '入力規定' }),
    r(''),
    r('', ['1月1日', '1月2日', '1月9日', '1月11日']),
    r('ディス', ['杉山　竜星', '土橋　翔太郎', '杉山　竜星', '大阪']),
    r('事務1', ['', '', '大川　久美子', '']),
    r('外回り1', ['原　悠介', '平本　篤', '阿部　光男', '岡﨑　勝二']),
    r('外回り2', ['', '', '吉沼　亮', '小山　信行']),
    r('外回り3', ['', '', '畦崎　良行​', '']),
    r('外回り 4', ['', '', '小林　咲', '']),
    r('外回り12', ['', '', '', '']),
    r('他部署1', ['千葉　徹也', '', '', '']),
    r('備考', [], { 0: '現在' }),
    r('=sum', ['2', '1', '6', '3'], { 0: '必要数' }),
    r('57', ['10', '4', '9', ''], { 0: '残' }),
    r('別業務出勤枠', ['1月1日', '1月2日', '1月9日', '1月11日']),
    r('外回り1', ['別の人', '', '', '']),
  ]
}

test('日付の行と枠の行（ディス・事務・外回り・他部署）を読み、日ごとの名前と必要な人数にする', () => {
  assert.deepEqual(parse(january(), 2027, 1), [
    { date: '2027-01-01', required: 10, names: [
      { slot: 'ディス', name: '杉山　竜星' },
      { slot: '外回り1', name: '原　悠介' },
      { slot: '他部署1', name: '千葉　徹也' },
    ] },
    { date: '2027-01-02', required: 4, names: [{ slot: 'ディス', name: '土橋　翔太郎' }, { slot: '外回り1', name: '平本　篤' }] },
    { date: '2027-01-09', required: 9, names: [
      { slot: 'ディス', name: '杉山　竜星' },
      { slot: '事務1', name: '大川　久美子' },
      { slot: '外回り1', name: '阿部　光男' },
      { slot: '外回り2', name: '吉沼　亮' },
      { slot: '外回り3', name: '畦崎　良行' },
      { slot: '外回り4', name: '小林　咲' },
    ] },
    { date: '2027-01-11', required: null, names: [
      { slot: 'ディス', name: '大阪' },
      { slot: '外回り1', name: '岡﨑　勝二' },
      { slot: '外回り2', name: '小山　信行' },
    ] },
  ])
})

test('「現在」より下（別業務出勤枠）は読まない', () => {
  const names = parse(january(), 2027, 1).flatMap(d => d.names.map(n => n.name))
  assert.ok(!names.includes('別の人'))
})

test('日付の見出しが無いタブは空', () => {
  assert.deepEqual(parse([['', '名簿'], ['', '山内　秀規']], 2027, 1), [])
})

test('12 月のタブに 1 月の日付があれば次の年にする', () => {
  const values = [['', '', '12月31日', '1月1日'], ['', 'ディス', 'a', 'b'], ['', 'ディス補佐', 'c', 'd'], ['', '外回り1', '築地　峻一', '原　悠介']]
  assert.deepEqual(parse(values, 2026, 12).map(d => d.date), ['2026-12-31', '2027-01-01'])
})

test('タブの名前から年月を読む（後ろの空白は無視、ほかのタブは null）', () => {
  assert.deepEqual(tabMonth('27年1月'), { year: 2027, month: 1 })
  assert.deepEqual(tabMonth('26年11月 '), { year: 2026, month: 11 })
  assert.equal(tabMonth('名簿'), null)
  assert.equal(tabMonth('2022.11以降'), null)
})
