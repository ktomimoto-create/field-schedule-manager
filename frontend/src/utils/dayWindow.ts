// 月間予定の表（1 日 1 枚 × 35 日・約 5 万セル）のうち、画面に見えている日とそのまわりだけを描くための入れ物。
// 全部の日を描くと、開くのに数秒かかり、セルを 1 つ押すだけでも全部の日を描き直して固まる（2026-12-23 上田さん「月間の挙動、まだ遅くない？」）。
//
// 日の枠そのものは全部並べたままにし（スクロールの位置と幅は変わらない）、中の表だけを出し入れする。
// 「どの日を描くか」は React の状態ではなくここで持つ。スクロールで変わったときに、出し入れする日だけを描き直すため

export interface DayWindow {
  has: (date: string) => boolean;
  subscribe: (listener: () => void) => () => void;
  /** 描く日を入れ替える */
  show: (dates: Iterable<string>) => void;
  /** 今の日に加えて描く */
  add: (date: string) => void;
  /** 日の枠を覚える（見えているかを見張るため）。返す関数で外す */
  register: (date: string, el: HTMLElement) => () => void;
  /** スクロールする枠の中で、見えている日を見張り始める。返す関数で止める */
  watch: (root: HTMLElement, keep: () => Iterable<string>) => () => void;
  /** 表を外す間、同じ高さの空の枠を置くための高さ。中身の印（行数など）が変わったら使わない */
  heightOf: (date: string, sig: string) => number | undefined;
}

// 見えている範囲の外に、先に描いておく幅（px。縦・横）。広いほど流したときに空が見えにくいが、描く日が増えて押したときの動きが重くなる
const MARGIN = '400px 600px';

export const createDayWindow = (initial: Iterable<string>): DayWindow => {
  const canWatch = typeof IntersectionObserver !== 'undefined';
  let shown = new Set(initial);
  const inView = new Set<string>();
  const listeners = new Set<() => void>();
  const elements = new Map<HTMLElement, string>();
  const heights = new Map<string, { sig: string; height: number }>();
  let observer: IntersectionObserver | null = null;

  const show = (dates: Iterable<string>) => {
    const next = new Set(dates);
    if (next.size === shown.size && [...next].every(d => shown.has(d))) return;
    // 外す日は、外す前の高さを覚える（空の枠に使う）
    for (const [el, date] of elements) {
      if (shown.has(date) && !next.has(date) && el.dataset.windowSig) heights.set(date, { sig: el.dataset.windowSig, height: el.offsetHeight });
    }
    shown = next;
    listeners.forEach(l => l());
  };

  return {
    // 見張れない環境（テストなど）では、今までどおり全部の日を描く
    has: date => !canWatch || shown.has(date),
    subscribe: listener => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    show,
    add: date => { if (!shown.has(date)) show([...shown, date]); },
    register: (date, el) => {
      elements.set(el, date);
      observer?.observe(el);
      return () => {
        elements.delete(el);
        observer?.unobserve(el);
        // 月を替えて同じ日の枠が作り直されたときは、新しい枠の方を残す
        if (![...elements.values()].includes(date)) inView.delete(date);
      };
    },
    watch: (root, keep) => {
      if (!canWatch) return () => {};
      // もう見えている日はすぐ描き、これから見える日は 1 コマに 1 日ずつ描く（1 日で約 1,700 セルあり、まとめて描くと流している途中で止まる）
      let frame = 0;
      const step = () => {
        const next = [...inView].find(d => !shown.has(d));
        frame = 0;
        if (!next) return;
        show([...shown, next]);
        frame = requestAnimationFrame(step);
      };
      observer = new IntersectionObserver(entries => {
        const box = root.getBoundingClientRect();
        const now = new Set<string>(keep());
        for (const e of entries) {
          const date = elements.get(e.target as HTMLElement);
          if (!date) continue;
          if (!e.isIntersecting) { inView.delete(date); continue; }
          inView.add(date);
          const r = e.boundingClientRect;
          if (r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom) now.add(date);
        }
        for (const date of shown) if (inView.has(date)) now.add(date);
        show(now);
        if (!frame) frame = requestAnimationFrame(step);
      }, { root, rootMargin: MARGIN });
      for (const el of elements.keys()) observer.observe(el);
      return () => {
        cancelAnimationFrame(frame);
        observer?.disconnect();
        observer = null;
      };
    },
    heightOf: (date, sig) => {
      const h = heights.get(date);
      return h && h.sig === sig && h.height > 0 ? h.height : undefined;
    },
  };
};
