import { describe, it, expect } from 'vitest'
import { isAllowedTargetTime, prependTimeRest, splitTargetTime } from './targetTimeSplit'

describe('splitTargetTime', () => {
  it('入れてよい形はそのまま（必ず・AM・PM・時刻・迄・範囲・日付）', () => {
    expect(splitTargetTime('必ず')).toEqual({ time: '必ず', rest: '' })
    expect(splitTargetTime('午後')).toEqual({ time: 'PM', rest: '' })
    expect(splitTargetTime('AM')).toEqual({ time: 'AM', rest: '' })
    expect(splitTargetTime('15:30迄')).toEqual({ time: '15:30迄', rest: '' })
    expect(splitTargetTime('13:00~14:00')).toEqual({ time: '13:00~14:00', rest: '' })
    expect(splitTargetTime('13:00～14:00')).toEqual({ time: '13:00~14:00', rest: '' })
    expect(splitTargetTime('12/24迄')).toEqual({ time: '12/24迄', rest: '' })
    expect(splitTargetTime('10時')).toEqual({ time: '10:00', rest: '' })
  })
  it('時間以外の文字は rest に分ける', () => {
    expect(splitTargetTime('9:15エントランス集合')).toEqual({ time: '9:15', rest: '9:15エントランス集合' })
    expect(splitTargetTime('10時開始')).toEqual({ time: '10:00', rest: '10時開始' })
    expect(splitTargetTime('朝9:00')).toEqual({ time: '9:00', rest: '朝9:00' })
    expect(splitTargetTime('13:00-14:00 現地')).toEqual({ time: '13:00~14:00', rest: '13:00-14:00 現地' })
    expect(splitTargetTime('10時～12時')).toEqual({ time: '10:00~12:00', rest: '' })
    expect(splitTargetTime('月火木金13時30分まで')).toEqual({ time: '13:30迄', rest: '月火木金13時30分まで' })
    expect(splitTargetTime('13：00ラウンジ集合　タッチスイッチの確認')).toEqual({ time: '13:00', rest: '13：00ラウンジ集合　タッチスイッチの確認' })
    expect(splitTargetTime('16時まで\n大京ログセンターへ連絡要（03-3796-6235）')).toEqual({ time: '16:00迄', rest: '大京ログセンターへ連絡要（03-3796-6235）' })
  })
  it('アプリが入れる決まった値（終日・指定なし）は残す', () => {
    expect(splitTargetTime('終日')).toEqual({ time: '終日', rest: '' })
    expect(splitTargetTime('指定なし')).toEqual({ time: '指定なし', rest: '' })
  })
  it('改行のある注記は改行を残して rest に', () => {
    expect(splitTargetTime('月火木金17時まで\n管理サービス事務所は16棟')).toEqual({ time: '17:00迄', rest: '月火木金17時まで\n管理サービス事務所は16棟' })
    expect(splitTargetTime('PM\n管理事務所は敷地内')).toEqual({ time: 'PM', rest: '管理事務所は敷地内' })
  })
  it('電話番号・棟の番号・24時間・日付だけは時間にしない', () => {
    expect(splitTargetTime('管理人：アソウ様の携帯（080-8734-7943）に連絡')).toEqual({ time: '', rest: '管理人：アソウ様の携帯（080-8734-7943）に連絡' })
    expect(splitTargetTime('管理ｻｰﾋﾞｽ事務所は8号棟に隣接')).toEqual({ time: '', rest: '管理ｻｰﾋﾞｽ事務所は8号棟に隣接' })
    expect(splitTargetTime('防災センター　24時間勤務')).toEqual({ time: '', rest: '防災センター　24時間勤務' })
    expect(splitTargetTime('12/16へ')).toEqual({ time: '', rest: '12/16へ' })
    expect(splitTargetTime('入れない場合、三井お客様センターへ：0120-865631')).toEqual({ time: '', rest: '入れない場合、三井お客様センターへ：0120-865631' })
  })
  it('時間らしいところが無ければ全部を rest に', () => {
    expect(splitTargetTime('集合時間未定')).toEqual({ time: '', rest: '集合時間未定' })
  })
  it('空は空', () => {
    expect(splitTargetTime('')).toEqual({ time: '', rest: '' })
    expect(splitTargetTime(null)).toEqual({ time: '', rest: '' })
  })
})

describe('isAllowedTargetTime', () => {
  it('数字・:・/・~・迄 と 必ず・AM・PM だけ', () => {
    expect(isAllowedTargetTime('9:00')).toBe(true)
    expect(isAllowedTargetTime('迄')).toBe(false)
    expect(isAllowedTargetTime('9:00頃')).toBe(false)
  })
})

describe('prependTimeRest', () => {
  it('備考の頭に足す・同じものは二重に足さない', () => {
    expect(prependTimeRest('エントランス集合', '')).toBe('エントランス集合')
    expect(prependTimeRest('エントランス集合', '鍵あり')).toBe('エントランス集合 鍵あり')
    expect(prependTimeRest('エントランス集合', 'エントランス集合 鍵あり')).toBe('エントランス集合 鍵あり')
    expect(prependTimeRest('', '鍵あり')).toBe('鍵あり')
  })
})
