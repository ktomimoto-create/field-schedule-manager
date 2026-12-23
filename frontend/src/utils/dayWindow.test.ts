import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDayWindow } from './dayWindow'

type Entry = { target: Element; isIntersecting: boolean; boundingClientRect: { left: number; right: number; top: number; bottom: number } }
const at = (left: number) => ({ left, right: left + 100, top: 0, bottom: 100 })
let fire: (entries: Entry[]) => void = () => {}

class FakeObserver {
  constructor(cb: (entries: Entry[]) => void) { fire = cb }
  observe() {}
  unobserve() {}
  disconnect() {}
}

const dayEl = (sig: string, height: number) => {
  const el = document.createElement('div')
  el.dataset.windowSig = sig
  Object.defineProperty(el, 'offsetHeight', { value: height })
  return el
}

const rootEl = () => {
  const el = document.createElement('div')
  el.getBoundingClientRect = () => ({ left: 0, right: 1000, top: 0, bottom: 800 }) as DOMRect
  return el
}

describe('createDayWindow', () => {
  beforeEach(() => { vi.stubGlobal('IntersectionObserver', FakeObserver) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('見えている日と、残すと決めた日だけを描く', () => {
    const w = createDayWindow(['2026-12-22', '2026-12-23'])
    const el = dayEl('a', 100)
    w.register('2026-12-24', el)
    w.watch(rootEl(), () => ['2026-12-01'])
    fire([{ target: el, isIntersecting: true, boundingClientRect: at(100) }])
    expect(['2026-12-01', '2026-12-22', '2026-12-23', '2026-12-24'].filter(w.has)).toEqual(['2026-12-01', '2026-12-24'])
  })

  it('まだ見えていない日は 1 コマに 1 日ずつ描く', () => {
    const frames: (() => void)[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb))
    const w = createDayWindow([])
    const days = ['2026-12-24', '2026-12-25', '2026-12-26']
    const els = days.map(() => dayEl('a', 100))
    days.forEach((d, i) => w.register(d, els[i]))
    w.watch(rootEl(), () => [])
    fire(els.map((target, i) => ({ target, isIntersecting: true, boundingClientRect: at(950 + i * 100) })))
    expect(days.filter(w.has)).toEqual(['2026-12-24'])
    frames.shift()?.()
    expect(days.filter(w.has)).toEqual(['2026-12-24', '2026-12-25'])
    frames.shift()?.()
    expect(days.filter(w.has)).toEqual(days)
  })

  it('描く日が変わったときだけ知らせる', () => {
    const w = createDayWindow(['2026-12-23'])
    const listener = vi.fn()
    w.subscribe(listener)
    w.show(['2026-12-23'])
    w.add('2026-12-23')
    expect(listener).not.toHaveBeenCalled()
    w.add('2026-12-24')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('外した日の高さを覚え、中身の条件が変わったら使わない', () => {
    const w = createDayWindow(['2026-12-23'])
    w.register('2026-12-23', dayEl('10行', 640))
    w.show(['2026-12-24'])
    expect(w.heightOf('2026-12-23', '10行')).toBe(640)
    expect(w.heightOf('2026-12-23', '12行')).toBeUndefined()
  })

  it('見張れない環境では全部の日を描く', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    expect(createDayWindow([]).has('2026-12-01')).toBe(true)
  })
})
