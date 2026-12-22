import { startTransition, useEffect, useRef, type RefObject } from 'react'

/**
 * 下のタブの帯（iOS 26 のリキッドグラス風）のレンズの動き。
 * - 押したタブへばねでヌルっと移り、ほんの少しだけ行き過ぎて戻る
 * - 押している・なぞっている・移っている間は、透明な水のしずくになり、少しだけふくらむ
 *   （2026-12-22 上田さん「白くなって浮くけど、iOSは水なので透明？でヌルっと移動してほしい」）。
 *   見た目は --g（0〜1）で、止まっている黒っぽい枠と水のしずくを少しずつ入れ替える（クラスで一気に切り替えない）
 * - 指でなぞるとレンズが付いてきて、離した所のタブを選ぶ
 * - 止まっている間は、選んでいるタブの下に黒っぽい枠として座る
 * - しずくの中には、タブのアイコンと文字の写し（.m-lens-row）を少し拡大して置き、SVG のゆがみ（#m-water）で
 *   水面のように揺らす。揺れは動く速さに合わせて強くなり、流れる向きに波が進む
 *   （2026-12-22 上田さん「水なので、下のアイコンとかが水面に揺れるように見えないとダメだよね」）
 * レンズは毎フレーム transform と --g だけを書く（幅や上下を書き換えると、そのたびに組み直しが起きてカクつく）。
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
    const water = bar.querySelector<HTMLElement>('.m-water')
    if (!lens) return
    const tabs = [...bar.querySelectorAll<HTMLElement>(':scope > .m-tab')]
    const ghosts = [...bar.querySelectorAll<HTMLElement>('.m-ghost')]
    const row = bar.querySelector<HTMLElement>('.m-lens-row')
    const disp = bar.querySelector<SVGFEDisplacementMapElement>('#m-water feDisplacementMap')
    const flowEl = bar.querySelector<SVGFEOffsetElement>('#m-water feOffset')
    const PAD = 5
    const MAG = 0.14 // しずくの中の拡大（動いている間 1.14 倍）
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
    const K = 200 // 横の動きの硬さ
    const C = 22 // 横の動きの減り方（1px ほど行き過ぎて戻る。0.6 秒ほどで止まる）
    const GK = 170 // しずくに変わる速さ
    const GC = 26 // しずくの変わり方の減り方（揺れない）

    let lit = -1
    const light = (i: number) => {
      if (i === lit) return
      lit = i
      tabs.forEach((t, k) => t.classList.toggle('is-lit', k === i))
      ghosts.forEach((t, k) => t.classList.toggle('is-lit', k === i))
    }
    let flow = 0
    let waving = false
    // 幅は帯の幅が変わったときだけ書く。動きは transform（位置と、しずくのふくらみ・伸び）と --g だけ
    let width = -1
    const place = (w: number, sx: number, sy: number, gg: number) => {
      if (Math.abs(w - width) > 0.1) {
        width = w
        lens.style.width = `${w}px`
        if (water) water.style.width = `${w}px`
        if (row) row.style.width = `${w * count}px`
      }
      const tf = `translate3d(${PAD + x}px, 0, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
      lens.style.transform = tf
      if (water) water.style.transform = tf
      const k = Math.max(0, Math.min(1, gg))
      bar.style.setProperty('--g', k.toFixed(3))
      // 写しを本物のタブの位置に合わせ、しずくの真ん中を中心に拡大する
      if (row) {
        row.style.transformOrigin = `${(x + w / 2).toFixed(1)}px 50%`
        row.style.transform = `translate3d(${(-x).toFixed(1)}px, 0, 0) scale(${(1 + MAG * k).toFixed(4)})`
      }
    }
    // 水面の揺れ: 動く速さに合わせてゆがみを強め、波を流れる向きに進める。止まったらゆがみを消す
    const wave = (k: number, speed: number, dt: number) => {
      if (!disp || !flowEl) return
      if (k < 0.02) {
        if (waving) {
          disp.setAttribute('scale', '0')
          // 止まっている間はゆがみの処理を外す（スマホの負担を減らす）
          if (row) row.style.filter = 'none'
          waving = false
        }
        return
      }
      if (!waving && row) row.style.filter = ''
      waving = true
      flow += (12 + Math.min(speed, 900) * 0.12) * dt * (v < 0 ? -1 : 1)
      flowEl.setAttribute('dx', flow.toFixed(2))
      flowEl.setAttribute('dy', (Math.sin(flow * 0.07) * 6).toFixed(2))
      disp.setAttribute('scale', (k * (5 + Math.min(speed / 90, 7))).toFixed(2))
    }
    const frame = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000 || 0.016)
      last = now
      const w = slot()
      const target = follow != null ? follow : cur * w
      v += (K * (target - x) - C * v) * dt
      x += v * dt
      const moving = held || Math.abs(v) > 25
      gv += (GK * ((moving ? 1 : 0) - g) - GC * gv) * dt
      g += gv * dt
      const gg = Math.max(0, g)
      // しずくは少しだけふくらみ（横 8%・縦 10%）、速く動くほど横に伸びて縦に少し縮む（水が流れる感じ）
      const stretch = Math.min(Math.abs(v) / w, 3) * 0.06
      place(w, 1 + 0.08 * gg + stretch, 1 + 0.1 * gg - stretch * 0.35, gg)
      wave(gg, Math.abs(v), dt)
      light(follow != null || Math.abs(v) > 40 ? Math.max(0, Math.min(count - 1, Math.round(x / w))) : cur)
      const settled = Math.abs(target - x) < 0.3 && Math.abs(v) < 1 && Math.abs(g) < 0.01 && Math.abs(gv) < 0.05
      if (settled && follow == null && !held && now > busyUntil) {
        x = target
        v = 0
        g = 0
        gv = 0
        raf = 0
        place(w, 1, 1, 0)
        wave(0, 0, 0)
        light(cur)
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
      // 次の画面を描く重い処理は後回しにして、レンズの動きを止めない
      startTransition(() => onSelectRef.current(i))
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
    place(slot(), 1, 1, 0)
    if (row) row.style.filter = 'none'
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
