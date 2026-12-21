import { useEffect, useRef, type RefObject } from 'react'

/**
 * 下のタブの帯（iOS 26 のリキッドグラス風）のレンズの動き。
 * - 押したタブへばねでヌルっと移り、少しだけ行き過ぎて戻る
 * - 押している・なぞっている・移っている間は水のしずく（.is-pressing）になり、左右に少しだけ広がる
 * - 指でなぞるとレンズが付いてきて、離した所のタブを選ぶ
 * - 止まっている間は、選んでいるタブの下に黒っぽい枠として座る
 * レンズの位置は毎フレーム DOM に直接書く（React の描き直しを挟むとカクつくため）。
 * なぞっている間に色を付けるタブには .is-lit を付ける（選んでいるタブの色も同じ印で出す）。
 */
export function useLiquidTabbar(
  barRef: RefObject<HTMLElement | null>,
  count: number,
  index: number,
  onSelect: (i: number) => void,
) {
  const onSelectRef = useRef(onSelect)
  useEffect(() => {
    onSelectRef.current = onSelect
  })
  const api = useRef<{ setIndex: (i: number) => void } | null>(null)

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const lens = bar.querySelector<HTMLElement>('.m-lens')
    if (!lens) return
    const tabs = () => [...bar.querySelectorAll<HTMLElement>('.m-tab')]
    const PAD = 5
    const slot = () => (bar.clientWidth - PAD * 2) / count
    const indexAt = (cx: number) =>
      Math.max(0, Math.min(count - 1, Math.floor((cx - bar.getBoundingClientRect().left - PAD) / slot())))

    let cur = index
    let x = cur * slot()
    let v = 0
    let g = 0
    let gv = 0
    let follow: number | null = null
    let held = false
    let raf = 0
    let last = 0
    let busyUntil = 0
    const K = 180 // 横の動きの硬さ
    const C = 22 // 横の動きの減り方（少しだけ行き過ぎて戻る）
    const GK = 260 // しずくの広がりの硬さ
    const GC = 24 // しずくの広がりの減り方（ほとんど揺れない）

    const light = (i: number) => tabs().forEach((t, k) => t.classList.toggle('is-lit', k === i))
    const place = (w: number, extra: number, out: number) => {
      lens.style.top = `${out}px`
      lens.style.bottom = `${out}px`
      lens.style.width = `${w + extra}px`
      lens.style.transform = `translateX(${PAD + x - extra / 2}px)`
    }
    const frame = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000 || 0.016)
      last = now
      const w = slot()
      const target = follow != null ? follow : cur * w
      v += (K * (target - x) - C * v) * dt
      x += v * dt
      const moving = held || Math.abs(v) > 30
      gv += (GK * ((moving ? 1 : 0) - g) - GC * gv) * dt
      g += gv * dt
      // 速さによる伸びは控えめに、しずくの広がりも小さく（上下は 1px、左右は 6px ほど）
      const stretch = Math.min(Math.abs(v) * 0.02, w * 0.18)
      const spread = 12 * Math.max(0, g)
      place(w, stretch + spread, PAD - 6 * g)
      light(follow != null || Math.abs(v) > 40 ? Math.max(0, Math.min(count - 1, Math.round(x / w))) : cur)
      bar.classList.toggle('is-pressing', g > 0.3)
      const settled = Math.abs(target - x) < 0.3 && Math.abs(v) < 1 && Math.abs(g) < 0.01 && Math.abs(gv) < 0.05
      if (settled && follow == null && !held && now > busyUntil) {
        x = target
        v = 0
        g = 0
        gv = 0
        raf = 0
        place(w, 0, PAD)
        light(cur)
        bar.classList.remove('is-pressing')
        return
      }
      raf = requestAnimationFrame(frame)
    }
    const kick = (ms = 0) => {
      busyUntil = Math.max(busyUntil, performance.now() + ms)
      if (!raf) {
        last = performance.now()
        raf = requestAnimationFrame(frame)
      }
    }

    let startX = 0
    let moved = false
    const down = (e: PointerEvent) => {
      held = true
      moved = false
      startX = e.clientX
      try {
        bar.setPointerCapture(e.pointerId)
      } catch {
        /* 合成したイベントでは取れないことがある */
      }
      kick()
    }
    const move = (e: PointerEvent) => {
      if (!held || (!moved && Math.abs(e.clientX - startX) < 4)) return
      moved = true
      const w = slot()
      follow = Math.max(
        -w * 0.15,
        Math.min((count - 1) * w + w * 0.15, e.clientX - bar.getBoundingClientRect().left - PAD - w / 2),
      )
      kick()
    }
    const up = (e: PointerEvent) => {
      if (!held) return
      held = false
      follow = null
      const i = indexAt(e.clientX)
      cur = i
      kick(450)
      onSelectRef.current(i)
    }
    const cancel = () => {
      held = false
      follow = null
      kick()
    }
    bar.addEventListener('pointerdown', down)
    bar.addEventListener('pointermove', move)
    bar.addEventListener('pointerup', up)
    bar.addEventListener('pointercancel', cancel)
    // 帯の幅が変わったら（スクロールで縮む・画面の向き）、レンズを付いていかせる
    const ro = new ResizeObserver(() => kick(450))
    ro.observe(bar)
    place(slot(), 0, PAD)
    light(cur)
    api.current = {
      setIndex: (i: number) => {
        if (i === cur) return
        cur = i
        kick(450)
      },
    }
    return () => {
      bar.removeEventListener('pointerdown', down)
      bar.removeEventListener('pointermove', move)
      bar.removeEventListener('pointerup', up)
      bar.removeEventListener('pointercancel', cancel)
      ro.disconnect()
      if (raf) cancelAnimationFrame(raf)
      api.current = null
    }
    // 帯を作り直すのはタブの数が変わったときだけ（選んでいるタブは下の effect で渡す）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barRef, count])

  // 外から選んだタブが変わったとき（通知から今日へ移るなど）もレンズを動かす
  useEffect(() => {
    api.current?.setIndex(index)
  }, [index])
}
