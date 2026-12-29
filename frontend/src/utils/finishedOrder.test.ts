import { describe, it, expect } from 'vitest'
import { gatherByStaff, orderByDivisionTier, orderFinishedFirst, orderFinishedFirstByStaff, orderStaffByEmployeeCode, placeKeyOf } from './finishedOrder'
import type { ScheduleStatus } from '../types'

const s = (id: string, result: string | null, completed_at: string | null = null) => ({ id, result, completed_at })

describe('orderFinishedFirst', () => {
  it('終わった予定を上にまとめ、完了時刻の早い順に並べる。まだの予定は渡された順のまま', () => {
    const out = orderFinishedFirst([
      s('A', null),
      s('B', '完了', '14:31'),
      s('C', null),
      s('D', '完了', '12:00'),
      s('E', 'NG', '13:05'),
    ])
    expect(out.map(x => x.id)).toEqual(['D', 'E', 'B', 'A', 'C'])
  })
  it('完了時刻の無い終わった予定は、時刻のある分のあと', () => {
    const out = orderFinishedFirst([s('A', '完了'), s('B', '完了', '15:00'), s('C', null)])
    expect(out.map(x => x.id)).toEqual(['B', 'A', 'C'])
  })
  it('同じ時刻なら渡された順。キャンセルはまだの側', () => {
    const out = orderFinishedFirst([s('A', '完了', '12:00'), s('B', 'キャンセル'), s('C', '完了', '12:00')])
    expect(out.map(x => x.id)).toEqual(['A', 'C', 'B'])
  })
})

describe('orderFinishedFirstByStaff', () => {
  const r = (id: string, staff_id: number | null, result: string | null, completed_at: string | null = null, status: ScheduleStatus = 'confirmed') =>
    ({ id, staff_id, result, completed_at, status })
  it('同じ担当者のまとまりごとに、終わった予定を上に・終わった時刻の早い順に並べる', () => {
    const out = orderFinishedFirstByStaff([
      r('平本1', 1, '完了', '14:13'),
      r('平本2', 1, null),
      r('平本3', 1, '完了', '11:00'),
      r('藤井1', 2, null),
      r('藤井2', 2, '完了', '11:57'),
      r('藤井3', 2, '完了', '14:29'),
    ])
    expect(out.map(x => x.id)).toEqual(['平本3', '平本1', '平本2', '藤井2', '藤井3', '藤井1'])
  })
  it('担当者のいない予定とキャンセルは動かさない', () => {
    const out = orderFinishedFirstByStaff([
      r('委託1', null, null),
      r('委託2', null, '完了', '09:00'),
      r('A', 1, null),
      r('B', 1, '完了', '10:00'),
      r('取消', 1, '完了', '08:00', 'cancelled'),
    ])
    expect(out.map(x => x.id)).toEqual(['委託1', '委託2', 'B', 'A', '取消'])
  })
})

describe('orderFinishedFirstByStaff（名簿に無い名前）', () => {
  it('名簿に無い名前のまとまりも、終わった予定を上に・終わった時刻の早い順に並べる', () => {
    const n = (id: string, result: string | null, completed_at: string | null = null) =>
      ({ id, staff_id: null, staff_name: 'ALSOK大阪', result, completed_at, status: 'confirmed' as ScheduleStatus })
    const out = orderFinishedFirstByStaff([n('a', null), n('b', '完了', '13:52'), n('c', '完了', '13:47')])
    expect(out.map(x => x.id)).toEqual(['c', 'b', 'a'])
  })
})

describe('gatherByStaff', () => {
  const r = (id: string, staff_id: number | null, status: ScheduleStatus = 'confirmed') => ({ id, staff_id, status })
  it('同じ担当者の予定を、その人がいちばん初めに出てくる位置にまとめる（コース違い・LRT の行も）', () => {
    const out = gatherByStaff([
      r('米田29', 66),
      r('米田30', 66),
      r('森', 63),
      r('金田LRT', 70),
      r('米田LRT', 66),
      r('sok広島', null),
    ])
    expect(out.map(x => x.id)).toEqual(['米田29', '米田30', '米田LRT', '森', '金田LRT', 'sok広島'])
  })
  it('担当者のいない予定とキャンセルは動かさない', () => {
    const out = gatherByStaff([
      r('A1', 1),
      r('委託', null),
      r('B', 2),
      r('A2', 1),
      r('取消', 1, 'cancelled'),
    ])
    expect(out.map(x => x.id)).toEqual(['A1', 'A2', '委託', 'B', '取消'])
  })
  it('名簿に無い名前（委託の会社名）も名前ごとにまとめる。名前の無い予定は動かさない', () => {
    const n = (id: string, staff_name: string | null) => ({ id, staff_id: null, staff_name, status: 'confirmed' as ScheduleStatus })
    const out = gatherByStaff([
      n('sok福岡1', 'sok福岡'),
      n('ALSOK大阪1', 'ALSOK大阪'),
      n('空', null),
      n('ALSOK大阪2', 'ALSOK大阪'),
      n('sok福岡2', 'sok 福岡'),
    ])
    expect(out.map(x => x.id)).toEqual(['sok福岡1', 'sok福岡2', 'ALSOK大阪1', 'ALSOK大阪2', '空'])
  })
})

describe('orderStaffByEmployeeCode', () => {
  const codes: Record<number, string> = { 1: '000828', 2: '000368', 63: '000373', 66: '000789', 55: '000419' }
  const codeOf = (id: number) => codes[id]
  const r = (id: string, staff_id: number | null, division = 'FTS', status: ScheduleStatus = 'confirmed') => ({ id, staff_id, division, status })
  it('担当者のいる予定を社員番号の小さい順に（東京・大阪を問わず）', () => {
    const out = orderStaffByEmployeeCode([r('平本', 1), r('築地', 2), r('米田', 66), r('有本', 55), r('森', 63)], codeOf)
    expect(out.map(x => x.id)).toEqual(['築地', '森', '有本', '米田', '平本'])
  })
  it('担当者のいない FTS・委託・キャンセルの位置は変えず、社員番号の無い人は番号のある人のあと', () => {
    const out = orderStaffByEmployeeCode([
      r('取消', 1, 'FTS', 'cancelled'),
      r('委託FR', 31, '委託'),
      r('未定', null),
      r('番号なし', 27),
      r('米田', 66),
      { ...r('委託会社', null, '委託'), staff_name: 'ALSOK大阪' },
      r('築地', 2),
    ], codeOf)
    expect(out.map(x => x.id)).toEqual(['築地', '米田', '番号なし', '未定', '委託FR', '委託会社', '取消'])
  })
  it('委託でも名前の無い予定は、未定のすぐ下に集める（「担当なし」の枠を 1 か所にする）', () => {
    const rows = [
      { ...r('神戸', null, '委託'), staff_name: 'ALSOK神戸' }, { ...r('姫路市', null, '委託'), staff_name: '' },
      { ...r('福岡', null, '委託'), staff_name: 'ALSOK福岡' }, { ...r('大津市', null, '委託'), staff_name: null },
      { ...r('未定', null, '未定'), staff_name: '' },
    ]
    const want = ['未定', '姫路市', '大津市', '神戸', '福岡']
    expect(orderStaffByEmployeeCode(rows, codeOf).map(x => x.id)).toEqual(want)
    expect(orderByDivisionTier(rows).map(x => x.id)).toEqual(want)
  })
  it('FTS → 未定 → 委託 → キャンセルの順（区分が空で担当者も名前も無い予定は未定）', () => {
    const out = orderStaffByEmployeeCode([
      r('取消', null, '', 'cancelled'),
      r('委託', null, '委託'),
      r('未定', null, '未定'),
      r('空', null, ''),
      r('FTS未設定', null),
      r('築地', 2),
    ], codeOf)
    expect(out.map(x => x.id)).toEqual(['築地', 'FTS未設定', '未定', '空', '委託', '取消'])
    expect(orderByDivisionTier([
      r('取消', 2, 'FTS', 'cancelled'), r('委託', null, '委託'), r('未定', null, '未定'), r('平本', 1), r('築地', 2),
    ]).map(x => x.id)).toEqual(['平本', '築地', '未定', '委託', '取消'])
  })
})

describe('orderFinishedFirstByStaff（同じエリアを隣り合わせに）', () => {
  const r = (id: string, name: string, area: string, result: string | null = null, completed_at: string | null = null) =>
    ({ id, staff_id: null, staff_name: name, area, result, completed_at, status: 'confirmed' as ScheduleStatus })
  const ids = (list: ReturnType<typeof r>[]) => orderFinishedFirstByStaff(list, x => x.area).map(x => x.id)

  it('最後に終わった予定と同じエリアが先頭、そのほかは先に出てくる順', () => {
    expect(ids([
      r('1', 'ALSOK阪神', '西宮市', '完了', '12:26'), r('2', 'ALSOK阪神', '東灘区'), r('3', 'ALSOK阪神', '伊丹市'), r('4', 'ALSOK阪神', '尼崎市'),
      r('5', 'ALSOK阪神', '芦屋市'), r('6', 'ALSOK阪神', '西宮市'), r('7', 'ALSOK阪神', '尼崎市'),
    ])).toEqual(['1', '6', '2', '3', '4', '7', '5'])
  })
  it('先に終わったエリアの残りも、まだのエリアより上に集める', () => {
    expect(ids([
      r('1', 'ALSOK阪神', '西宮市', '完了', '12:26'), r('2', 'ALSOK阪神', '東灘区'), r('3', 'ALSOK阪神', '伊丹市', '完了', '12:40'), r('4', 'ALSOK阪神', '尼崎市'),
      r('5', 'ALSOK阪神', '尼崎市'), r('6', 'ALSOK阪神', '芦屋市'), r('7', 'ALSOK阪神', '西宮市'),
    ])).toEqual(['1', '3', '7', '2', '4', '5', '6'])
  })
  it('終わったエリアが 2 つとも残っていれば、あとに終わったエリアから', () => {
    expect(ids([r('1', 'A', '北区', '完了', '10:00'), r('2', 'A', '西区', '完了', '11:00'), r('3', 'A', '南区'), r('4', 'A', '北区'), r('5', 'A', '西区')])).toEqual(['1', '2', '5', '4', '3'])
  })
  it('終わった予定は、エリアが違っても終わった順のまま上に置く', () => {
    expect(ids([r('1', 'A', '北区'), r('2', 'A', '西区', '完了', '11:00'), r('3', 'A', '北区', 'NG', '10:00'), r('4', 'A', '西区')])).toEqual(['3', '2', '4', '1'])
  })
  it('エリアが分からない予定は最後。隣の対応者の予定とは混ぜない', () => {
    expect(ids([r('1', 'A', ''), r('2', 'A', '北区'), r('3', 'B', '北区'), r('4', 'B', '西区'), r('5', 'B', '北区')])).toEqual(['2', '1', '3', '5', '4'])
  })
  it('別の県の同じ名前の区は、別のエリア', () => {
    expect(placeKeyOf({ prefLabel: '大阪府', areaLabel: '北区' })).not.toBe(placeKeyOf({ prefLabel: '23区', areaLabel: '北区' }))
    expect(placeKeyOf({ prefLabel: '大阪府', areaLabel: '' })).toBe('')
    expect(placeKeyOf(null)).toBe('')
  })
})
