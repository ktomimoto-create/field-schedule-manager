import { describe, expect, it, vi } from 'vitest'
import { createUnitSpecStore, toUnitSpec, typeBoxForExport, typeBoxOf, unitsNeedingSpec, type MasterRow } from './unitSpec'

const row = (unit: string, type: string | null = 'WEHOC', box: number | null = 15, name = 'レーベンスクエア川口'): MasterRow =>
  ({ unit_number: unit, model_type: type, box_count: box, property_name: name })
const sched = (o: Partial<{ type: string | null; box: string | null; unit_number: string | null; property_name: string }> = {}) =>
  ({ type: null, box: null, unit_number: '32666', property_name: 'レーベンスクエア川口シルフィア', ...o })

describe('typeBoxOf', () => {
  it('空なら物件マスタの値を出す', () => {
    expect(typeBoxOf(sched(), toUnitSpec(row('32666')))).toEqual({ type: 'WEHOC', box: '15', typeFromMaster: true, boxFromMaster: true })
  })
  it('予定に入っている値が先', () => {
    expect(typeBoxOf(sched({ type: 'MK', box: '39' }), toUnitSpec(row('32666', 'MK', 28)))).toEqual({ type: 'MK', box: '39', typeFromMaster: false, boxFromMaster: false })
  })
  it('BOX が「追加」の行は BOX 数を出し、コピー・Excel には「追加」を残す', () => {
    const s = sched({ box: '追加' })
    const tb = typeBoxOf(s, toUnitSpec(row('32666')))
    expect(tb.box).toBe('15')
    expect(typeBoxForExport(s, tb)).toEqual({ type: 'WEHOC', box: '追加' })
  })
  it('物件名が食い違う号機の値は出さない', () => {
    expect(typeBoxOf(sched({ property_name: 'まったく別の建物' }), toUnitSpec(row('32666'))).type).toBe('')
  })
  it('物件名が決まっていない予定は号機だけで出す', () => {
    expect(typeBoxOf(sched({ property_name: '（物件名なし）' }), toUnitSpec(row('32666'))).type).toBe('WEHOC')
  })
  it('マスタに無い・BOX 数が 0 なら空', () => {
    expect(typeBoxOf(sched(), undefined)).toEqual({ type: '', box: '', typeFromMaster: false, boxFromMaster: false })
    expect(typeBoxOf(sched(), toUnitSpec(row('32666', null, 0))).box).toBe('')
  })
})

describe('unitsNeedingSpec', () => {
  it('タイプか BOX が空の予定の号機だけを、重ねずに返す', () => {
    expect(unitsNeedingSpec([
      sched(), sched(), sched({ unit_number: '7322', type: 'H' }), sched({ unit_number: '2877', type: 'H', box: '追加' }),
      sched({ unit_number: '99', type: 'H', box: '9' }), sched({ unit_number: null }), sched({ unit_number: 'ヴィルヌーブ南浦和' }),
    ])).toEqual(['2877', '32666', '7322'])
  })
})

describe('createUnitSpecStore', () => {
  const make = (read: (u: string[]) => Promise<MasterRow[]>, saved: string | null = null, clock = { t: 0 }) => {
    const box = { v: saved }
    const store = createUnitSpecStore({ read, load: () => box.v, save: v => { box.v = v }, now: () => clock.t })
    return { store, box, clock }
  }
  it('同じときに頼まれた号機を 1 回で読み、知っている号機は読み直さない', async () => {
    const read = vi.fn(async (u: string[]) => u.map(x => row(x)))
    const { store } = make(read)
    const changed = vi.fn()
    store.subscribe(changed)
    await Promise.all([store.request(['1', '2']), store.request(['2', '3'])])
    expect(read.mock.calls.map(c => c[0])).toEqual([['1', '2', '3']])
    expect(store.get(' 3 ')?.t).toBe('WEHOC')
    expect(changed).toHaveBeenCalledTimes(1)
    await store.request(['1', '3'])
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('100 号機ずつ分けて読む', async () => {
    const read = vi.fn(async (u: string[]) => u.map(x => row(x)))
    await make(read).store.request(Array.from({ length: 230 }, (_, i) => String(i)))
    expect(read.mock.calls.map(c => c[0].length)).toEqual([100, 100, 30])
  })
  it('端末に覚えた値を次に使い、30 日たったら読み直す', async () => {
    const read = vi.fn(async (u: string[]) => u.map(x => row(x)))
    const first = make(read)
    await first.store.request(['1'])
    const day = 24 * 60 * 60_000
    expect(make(read, first.box.v, { t: 29 * day }).store.get('1')?.b).toBe('15')
    expect(make(read, first.box.v, { t: 31 * day }).store.get('1')).toBeUndefined()
    expect(make(read, 'こわれた値').store.get('1')).toBeUndefined()
  })
  it('BOX が空の号機は覚え込まず、10 分後と次に開いたときに読み直す', async () => {
    let box: number | null = null
    const read = vi.fn(async (u: string[]) => u.map(x => row(x, 'RA2', box)))
    const first = make(read)
    await first.store.request(['131622'])
    expect(first.store.get('131622')).toMatchObject({ t: 'RA2', b: '' })
    await first.store.request(['131622'])
    expect(read).toHaveBeenCalledTimes(1)
    box = 11 // 同期が BOX 数を入れた
    const reopened = make(read, first.box.v, { t: 1000 })
    await reopened.store.request(['131622'])
    expect(reopened.store.get('131622')?.b).toBe('11')
    first.clock.t = 11 * 60_000
    await first.store.request(['131622'])
    expect(first.store.get('131622')?.b).toBe('11')
    await first.store.request(['131622'])
    expect(read).toHaveBeenCalledTimes(3)
  })
  it('無い号機・読めなかった号機は 10 分たつまで聞き直さず、失敗しても投げない', async () => {
    const read = vi.fn(async (): Promise<MasterRow[]> => { throw new Error('通信エラー') })
    const { store, clock } = make(read)
    await store.request(['1'])
    await store.request(['1'])
    expect(read).toHaveBeenCalledTimes(1)
    clock.t = 11 * 60_000
    await store.request(['1'])
    expect(read).toHaveBeenCalledTimes(2)
  })
})
