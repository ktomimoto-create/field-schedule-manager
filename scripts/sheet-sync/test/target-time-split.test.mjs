// 時間の欄に入らない文字を備考へ移すテスト（sheet-sync.gs の splitTargetTime_ / moveTimeRestToNotes_）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

const ctx = vm.createContext({})
vm.runInContext(readFileSync(new URL('../sheet-sync.gs', import.meta.url), 'utf8'), ctx, { filename: 'sheet-sync.gs' })
const split = (v) => JSON.parse(JSON.stringify(ctx.splitTargetTime_(v)))
const move = (item) => JSON.parse(JSON.stringify(ctx.moveTimeRestToNotes_(item)))

test('時間に入れてよい形はそのまま', () => {
  for (const v of ['9:30', '15:30迄', '13:00~14:00', '12/24迄', '10時', '13時半', '必ず', 'PM', '午後', '~15:00', '9：30', '13:00～14:00', '10時～12時']) {
    assert.deepEqual(split(v), { time: v, rest: '' }, v)
  }
})

test('アプリが入れる決まった値（終日・指定なし）は残す', () => {
  assert.deepEqual(split('終日'), { time: '終日', rest: '' })
  assert.deepEqual(split('指定なし'), { time: '指定なし', rest: '' })
})

test('改行のある注記は改行を残して残りに', () => {
  assert.deepEqual(split('月火木金17時まで\n管理サービス事務所は16棟'), { time: '17:00迄', rest: '月火木金17時まで\n管理サービス事務所は16棟' })
  assert.deepEqual(split('16時まで\n大京ログセンターへ連絡要（03-3796-6235）'), { time: '16:00迄', rest: '大京ログセンターへ連絡要（03-3796-6235）' })
  assert.deepEqual(split('PM\n管理事務所は敷地内'), { time: 'PM', rest: '管理事務所は敷地内' })
  assert.deepEqual(split('9：15駐輪場'), { time: '9:15', rest: '9：15駐輪場' })
})

test('1 行目だけが時間のときは画面と同じ形に整える', () => {
  assert.deepEqual(split('AM\n時間確認中'), { time: 'AM', rest: '時間確認中' })
  assert.deepEqual(split('火水木金\n15:30まで\n管理人へ連絡'), { time: '15:30迄', rest: '火水木金\n15:30まで\n管理人へ連絡' })
  assert.deepEqual(split('午後\n管理事務所は敷地内'), { time: 'PM', rest: '管理事務所は敷地内' })
})

test('時間に入らない文字は残りに分ける', () => {
  assert.deepEqual(split('9:15エントランス集合'), { time: '9:15', rest: '9:15エントランス集合' })
  assert.deepEqual(split('10時開始'), { time: '10:00', rest: '10時開始' })
  assert.deepEqual(split('12:00～13:00作業NG'), { time: '12:00~13:00', rest: '12:00～13:00作業NG' })
  assert.deepEqual(split('管理人：アソウ様の携帯（080-8734-7943）'), { time: '', rest: '管理人：アソウ様の携帯（080-8734-7943）' })
  assert.deepEqual(split('防災センター　24時間勤務'), { time: '', rest: '防災センター　24時間勤務' })
  assert.deepEqual(split('12/16へ'), { time: '', rest: '12/16へ' })
  assert.deepEqual(split('集合時間未定'), { time: '', rest: '集合時間未定' })
  assert.deepEqual(split(''), { time: '', rest: '' })
})

test('残りは備考の頭へ・同じものは二重に足さない', () => {
  assert.deepEqual(move({ target_time: '9:15エントランス集合', notes: '鍵あり' }), { target_time: '9:15', notes: '9:15エントランス集合 鍵あり' })
  assert.deepEqual(move({ target_time: '9:15エントランス集合', notes: '9:15エントランス集合 鍵あり' }), { target_time: '9:15', notes: '9:15エントランス集合 鍵あり' })
  assert.deepEqual(move({ target_time: '集合時間未定', notes: '' }), { target_time: '', notes: '集合時間未定' })
  assert.deepEqual(move({ target_time: '9:00', notes: '' }), { target_time: '9:00', notes: '' })
})
