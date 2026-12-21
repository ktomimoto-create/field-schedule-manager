import { describe, expect, it } from 'vitest'
import { layoutFromPlan } from './layoutDay'
import { planStaffDay } from '../dayPlan'
import { MOVE_UNKNOWN_MIN } from '../route'
import type { Schedule } from '../../types'
import { makeSchedule } from '../../test/factories'

// 位置が分からない（号機に住所が無い）ときの置き方。移動は 1 区間 MOVE_UNKNOWN_MIN（15 分＋余裕 10 分）
const plan = (items: Schedule[]) => planStaffDay({ items, posOf: () => null, base: null, mode: 'transit' })
const layout = (items: Schedule[]) => layoutFromPlan({ ...plan(items), mode: 'transit' })
const visit = (id: number, o: Partial<Schedule> = {}) => makeSchedule({ id, property_name: `物件${id}`, ...o })
const M = MOVE_UNKNOWN_MIN

describe('planStaffDay（ガントと時間軸で共通の置き方）', () => {
  it('時間の無い訪問は 9:00 の出動から移動して 60 分ずつ並べる', () => {
    const { placed } = plan([visit(1), visit(2)])
    expect(placed.map(p => [p.start, p.end, p.estimated])).toEqual([
      [540 + M, 600 + M, true],
      [600 + 2 * M, 660 + 2 * M, true],
    ])
  })

  it('時刻指定はその時刻に置き、「16:30~」も 16:30 から', () => {
    const { placed } = plan([visit(1, { target_time: '16:30~' }), visit(2, { target_time: '10:00' })])
    expect(placed.find(p => p.schedule.id === 1)).toMatchObject({ start: 990, estimated: false })
    expect(placed.find(p => p.schedule.id === 2)).toMatchObject({ start: 600, estimated: false })
  })

  it('行の順ではなく時間の指定を守る順に置く（時刻指定の枠を避ける）', () => {
    const { placed } = plan([visit(1), visit(2, { target_time: '10:00' })])
    const free = placed.find(p => p.schedule.id === 1)!
    const fixed = placed.find(p => p.schedule.id === 2)!
    expect(fixed.start).toBe(600)
    // 時間の無い訪問は、10:00 の訪問と重ならない
    expect(free.end <= fixed.start - M || free.start >= fixed.end).toBe(true)
  })

  it('TIME の所要時間でカードの長さ（終わり）が変わる', () => {
    const { placed } = plan([visit(1, { target_time: '10:00', time_limit: '90' }), visit(2, { target_time: '14:00', time_limit: '0.5' })])
    expect(placed.find(p => p.schedule.id === 1)).toMatchObject({ start: 600, end: 690 })
    expect(placed.find(p => p.schedule.id === 2)).toMatchObject({ start: 840, end: 870 })
  })

  it('PM 指定は 13:00 より前には置かない', () => {
    const { placed } = plan([visit(1, { target_time: 'PM' })])
    expect(placed[0].start).toBeGreaterThanOrEqual(780)
  })

  it('午後まで続く日は 12:00〜13:00 に昼休憩を入れ、12:00 をまたぐ訪問は昼のあとへ回す', () => {
    const { lunch, placed } = plan([visit(1), visit(2), visit(3), visit(4)])
    expect(lunch).toEqual([720, 780])
    // 3 件目は 11:50 に 2 件目が終わり 12:00 までに着けないので、13:00 から移動して着いた時刻
    expect(placed.find(p => p.schedule.id === 3)!.start).toBe(780 + M)
    // 昼休憩の間に訪問は置かない
    expect(placed.every(p => p.end <= lunch![0] || p.start >= lunch![1])).toBe(true)
  })

  it('「〜迄」に間に合わない見込みは late', () => {
    const { placed } = plan([visit(1, { target_time: '9:00迄' })])
    expect(placed[0].late).toBe(true)
  })

  it('同じ建物の訪問は同じ時刻に重ねる', () => {
    const { placed } = plan([visit(1, { property_name: '同じ棟' }), visit(2, { property_name: '同じ棟' })])
    expect(placed[0].start).toBe(placed[1].start)
  })
})

describe('完了した訪問は前に寄せる', () => {
  it('完了した訪問は、まだの訪問より前に置く（行の順が後ろでも）', () => {
    const { placed } = plan([visit(1), visit(2), visit(3, { result: '完了' })])
    const order = [...placed].sort((a, b) => a.start - b.start).map(p => Number(p.schedule.id))
    expect(order).toEqual([3, 1, 2])
  })
  it('完了の時刻の順に並べ、時刻の無いものを先にする', () => {
    const { placed } = plan([visit(1, { result: '完了', completed_at: '15:00' }), visit(2, { result: '完了', completed_at: '11:00' }), visit(3, { result: '完了' })])
    const order = [...placed].sort((a, b) => a.start - b.start).map(p => Number(p.schedule.id))
    expect(order).toEqual([3, 2, 1])
  })
  it('完了の時刻が入っている訪問は、カードをその時刻までにする（見込みの 60 分ではなく）', () => {
    // 9:00 の出動から移動して 9:00+M に着き、10:10 に完了
    const { placed } = plan([visit(1, { result: '完了', completed_at: '10:10' }), visit(2)])
    expect(placed.find(p => p.schedule.id === 1)).toMatchObject({ start: 540 + M, end: 610 })
    // 次の訪問は、完了した時刻のあとに移動してから
    expect(placed.find(p => p.schedule.id === 2)!.start).toBe(610 + M)
  })

  it('見込みより早く終わったときも、カードは完了の時刻まで（短くなる）', () => {
    const { placed } = plan([visit(1, { result: '完了', completed_at: '9:45' })])
    expect(placed[0]).toMatchObject({ start: 540 + M, end: 585 })
  })

  it('時刻指定の訪問も、完了の時刻が入っていればその時刻まで', () => {
    const { placed } = plan([visit(1, { result: '完了', target_time: '10:00', completed_at: '11:20' })])
    expect(placed[0]).toMatchObject({ start: 600, end: 680 })
  })

  it('完了の時刻が置いた位置より前（記録の食い違い）なら、今までどおり見込みの長さ', () => {
    const { placed } = plan([visit(1, { result: '完了', completed_at: '9:00' })])
    expect(placed[0]).toMatchObject({ start: 540 + M, end: 600 + M })
  })

  it('時刻指定の訪問は完了していてもその時刻のまま', () => {
    const { placed } = plan([visit(1, { result: '完了', target_time: '14:00' }), visit(2)])
    expect(placed.find(p => p.schedule.id === 1)!.start).toBe(840)
  })
  it('完了した訪問は「〜迄」より遅い位置でも遅れの赤にしない', () => {
    const { placed } = plan([visit(1, { result: '完了', target_time: '9:00迄' })])
    expect(placed[0].late).toBe(false)
  })
})

describe('出動の見込み', () => {
  it('AM 指定は 9:00 に会社を出て着いた時刻から（早出しない）', () => {
    const { placed, depart } = plan([visit(1, { target_time: 'AM' })])
    expect(depart).toBe(540)
    expect(placed[0].start).toBe(540 + M)
  })
  it('8:00 指定は間に合うように早めに出る', () => {
    const { placed, depart } = plan([visit(1, { target_time: '8:00' })])
    expect(depart).toBe(480 - M)
    expect(placed[0].start).toBe(480)
  })
})

describe('近い訪問は続けて回す', () => {
  // 築地さん 10/23: ヌーヴェル赤羽台の 5 号棟・13 号棟（近い）の間に、15 時までに終える 13〜15時 の訪問が入ってしまう形
  const P = { home: { lat: 35.69, lng: 139.775 }, a: { lat: 35.72, lng: 139.74 }, n5: { lat: 35.786, lng: 139.716 }, n13: { lat: 35.783, lng: 139.719 }, mega: { lat: 35.79, lng: 139.705 } }
  const pos: Record<number, { lat: number; lng: number }> = { 1: P.a, 2: P.n5, 3: P.mega, 4: P.n13 }
  it('同じ団地の棟は間に別の訪問を挟まず、まとめて後ろへ回す', () => {
    const items = [visit(1, { target_time: 'AM' }), visit(2), visit(3, { target_time: '13~15時' }), visit(4)]
    const { placed } = planStaffDay({ items, posOf: s => pos[Number(s.id)] ?? null, base: P.home, mode: 'transit' })
    const order = [...placed].sort((a, b) => a.start - b.start).map(p => Number(p.schedule.id))
    expect(order.indexOf(4) - order.indexOf(2)).toBe(1)
  })
  it('近い 2 件の間に 12:00〜13:00 の昼が入っても、午前から回し始める（昼のあとへまとめて回さない）', () => {
    const { placed, lunch } = planStaffDay({ items: [visit(2), visit(4)], posOf: s => pos[Number(s.id)] ?? null, base: P.home, mode: 'transit' })
    expect(lunch).toEqual([720, 780])
    expect(placed.find(p => p.schedule.id === 2)!.start).toBeLessThan(720)
    expect(placed.find(p => p.schedule.id === 4)!.start).toBe(780)
  })
})

describe('layoutFromPlan（ガントの帯・段・移動）', () => {
  it('キャンセル・休暇は帯にしない', () => {
    const { bars } = layout([visit(1, { status: 'cancelled' }), visit(2, { work_type: '休暇' }), visit(3)])
    expect(bars.map(b => b.schedule.id)).toEqual([3])
  })

  it('時刻指定は実線（fixed）、指定なしは点線（estimated）', () => {
    const { bars } = layout([visit(1), visit(2, { target_time: '13:00' })])
    expect(bars.find(b => b.schedule.id === 2)!.basis).toBe('fixed')
    expect(bars.find(b => b.schedule.id === 1)!.basis).toBe('estimated')
  })

  it('各訪問の前に移動の見込みを置く', () => {
    const { gaps } = layout([visit(1, { target_time: '9:00' }), visit(2, { target_time: '10:30' })])
    expect(gaps).toContainEqual({ from: 630 - M, to: 630, travel: { minutes: M, mode: 'train' } })
  })

  it('昼は 12:00〜13:00。前の訪問のあと、12:00 に着くように移動して昼', () => {
    const { gaps, waits, lunch } = layout([visit(1, { target_time: '10:00' }), visit(2, { target_time: '13:00' })])
    expect(lunch).toEqual([720, 780])
    expect(gaps).toContainEqual({ from: 720 - M, to: 720, travel: { minutes: M, mode: 'train' } })
    expect(waits.some(w => w.from >= 780 && w.to > w.from)).toBe(false)
  })

  it('12:00〜13:00 に時刻指定があるときは、今までどおり 12:00 以降の空きで昼', () => {
    const { lunch } = layout([visit(1, { target_time: '10:00' }), visit(2, { target_time: '12:30' }), visit(3, { target_time: '16:00' })])
    expect(lunch).not.toBeNull()
    expect(lunch).not.toEqual([720, 780])
    // 12:30〜13:30 の訪問とは重ならない
    expect(lunch![1] <= 750 || lunch![0] >= 810).toBe(true)
  })

  it('移動を始めるまでの空きは待ちとして置き、移動の線につなぐ', () => {
    const { waits } = layout([visit(1, { target_time: '9:30' }), visit(2, { target_time: '11:30' })])
    expect(waits).toContainEqual({ from: 630, to: 690 - M, target: '11:30' })
  })

  it('重なる帯は段を分ける', () => {
    const { bars, laneCount } = layout([visit(1, { property_name: '同じ棟' }), visit(2, { property_name: '同じ棟' })])
    expect(laneCount).toBe(2)
    expect(bars.map(b => b.lane).sort()).toEqual([0, 1])
  })
})

describe('交通込みの移動時間（trafficMin）', () => {
  const P = { home: { lat: 35.69, lng: 139.775 }, a: { lat: 35.72, lng: 139.74 }, b: { lat: 35.786, lng: 139.716 } }
  const pos: Record<number, { lat: number; lng: number }> = { 1: P.a, 2: P.b }
  const items = [visit(1), visit(2)]
  const posOf = (s: Schedule) => pos[Number(s.id)] ?? null
  it('車の区間は、分かった所要時間に余裕の 10 分を足して使い、traffic を立てる', () => {
    const { placed } = planStaffDay({ items, posOf, base: P.home, mode: 'car', trafficMin: () => 40 })
    expect(placed.map(p => [p.move, p.traffic])).toEqual([[50, true], [50, true]])
    expect(placed[1].start - placed[0].end).toBeGreaterThanOrEqual(50)
  })
  it('分からない区間（null）は今までどおり直線距離からの見込み', () => {
    const plain = planStaffDay({ items, posOf, base: P.home, mode: 'car' })
    const withNull = planStaffDay({ items, posOf, base: P.home, mode: 'car', trafficMin: () => null })
    expect(withNull.placed.map(p => p.move)).toEqual(plain.placed.map(p => p.move))
    expect(withNull.placed.every(p => !p.traffic)).toBe(true)
  })
  it('電車の人には使わない', () => {
    const { placed } = planStaffDay({ items, posOf, base: P.home, mode: 'transit', trafficMin: () => 40 })
    expect(placed.every(p => !p.traffic)).toBe(true)
  })
  it('とても短い所要時間でも最低 5 分＋余裕 10 分', () => {
    const { placed } = planStaffDay({ items, posOf, base: P.home, mode: 'car', trafficMin: () => 1 })
    expect(placed[1].move).toBe(15)
  })
})
