import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './TooltipLayer.css';

// ボタンなどにカーソルを乗せたときの説明（ブラウザ標準の title の吹き出しの代わり）。
// 画面全体で 1 つだけ置く。title を持つ要素に乗ったら、title を data-tip へ移して標準の吹き出しを止め、
// テーマに合わせた吹き出しを要素の下（入らなければ上）に出す。各画面のコードは今まで通り title を書けばよい。

const DELAY_MS = 350;

interface Tip {
  text: string;
  x: number;
  y: number;
  place: 'below' | 'above';
  /** 乗せた要素の上端・下端（吹き出しが入らないときに上下を入れ替えるのに使う） */
  top: number;
  bottom: number;
}

const textOf = (el: HTMLElement): string => {
  const t = el.getAttribute('title');
  if (t) {
    el.setAttribute('data-tip', t);
    el.removeAttribute('title');
    return t;
  }
  return el.getAttribute('data-tip') || '';
};

// メニューを開いている間（aria-expanded="true"）は、その要素の説明を出さない（中のメニューに乗るたびに出て邪魔なため）
const isExpanded = (el: HTMLElement) => el.getAttribute('aria-expanded') === 'true';

export default function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const timer = useRef<number | null>(null);
  const current = useRef<HTMLElement | null>(null);

  useEffect(() => {
    // 指で触る端末（スマホ・タブレット）では出さない。押したときにマウスが乗った扱いになり、
    // 押したボタンの下に説明が残ってしまうため（2026-12-21 iPhone の下のタブで「通知」が出ていた）
    if (typeof window.matchMedia === 'function' && !window.matchMedia('(hover: hover)').matches) return;
    const clear = () => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = null;
      current.current = null;
      setTip(null);
    };
    const onOver = (e: MouseEvent) => {
      // 人の名前（情報カードを出すところ）では説明を出さない（全体事項の札の説明とカードが重なるため）
      if ((e.target as HTMLElement | null)?.closest?.('[data-person-hover]')) {
        clear();
        return;
      }
      const el = (e.target as HTMLElement | null)?.closest?.('[title], [data-tip]') as HTMLElement | null;
      if (!el || el === current.current) return;
      const text = textOf(el);
      clear();
      if (!text || isExpanded(el)) return;
      current.current = el;
      timer.current = window.setTimeout(() => {
        if (current.current !== el || !el.isConnected || isExpanded(el)) return;
        const r = el.getBoundingClientRect();
        const below = r.bottom + 8 + 40 < window.innerHeight;
        setTip({ text, x: r.left + r.width / 2, y: below ? r.bottom + 6 : r.top - 6, place: below ? 'below' : 'above', top: r.top, bottom: r.bottom });
      }, DELAY_MS);
    };
    const onOut = (e: MouseEvent) => {
      const el = current.current;
      if (!el) return;
      const to = e.relatedTarget as Node | null;
      if (to && el.contains(to)) return;
      clear();
    };
    document.addEventListener('mouseover', onOver);
    document.addEventListener('mouseout', onOut);
    document.addEventListener('mousedown', clear, true);
    document.addEventListener('scroll', clear, true);
    window.addEventListener('blur', clear);
    return () => {
      document.removeEventListener('mouseover', onOver);
      document.removeEventListener('mouseout', onOut);
      document.removeEventListener('mousedown', clear, true);
      document.removeEventListener('scroll', clear, true);
      window.removeEventListener('blur', clear);
    };
  }, []);

  // 乗せていた要素が画面の切り替えなどで消えたら、吹き出しも消す
  useEffect(() => {
    if (!tip) return;
    const t = window.setInterval(() => {
      if (!current.current || !current.current.isConnected) {
        current.current = null;
        setTip(null);
      }
    }, 300);
    return () => window.clearInterval(t);
  }, [tip]);

  // 画面の端からはみ出さないように位置をそろえる（描画直後に実寸で直す。state は使わない）
  //   横: 左右の端に寄せる。縦: 複数行の吹き出しは 40px より高いので、下に入らなければ上へ、上にも入らなければ画面内に収める
  const boxRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!tip || !box) return;
    box.style.marginLeft = '0px';
    const r = box.getBoundingClientRect();
    const margin = 8;
    let dx = 0;
    if (r.left < margin) dx = margin - r.left;
    else if (r.right > window.innerWidth - margin) dx = window.innerWidth - margin - r.right;
    box.style.marginLeft = `${dx}px`;

    const h = r.height;
    const vh = window.innerHeight;
    const fitsBelow = tip.bottom + 6 + h <= vh - margin;
    const fitsAbove = tip.top - 6 - h >= margin;
    let place = tip.place;
    if (place === 'below' && !fitsBelow && fitsAbove) place = 'above';
    else if (place === 'above' && !fitsAbove && fitsBelow) place = 'below';
    let top = place === 'below' ? tip.bottom + 6 : tip.top - 6 - h;
    top = Math.max(margin, Math.min(top, vh - margin - h));
    box.classList.remove('is-above', 'is-below');
    box.classList.add(`is-${place}`);
    box.style.top = `${top}px`;
    box.style.transform = 'translateX(-50%)';
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div
      ref={boxRef}
      className={`app-tooltip is-${tip.place}`}
      role="tooltip"
      style={{ left: tip.x, top: tip.y }}
    >
      {tip.text}
    </div>,
    document.body
  );
}
