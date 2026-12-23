import React, { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { DayWindow } from '../utils/dayWindow';

interface WindowedDayProps {
  dayWindow: DayWindow;
  date: string;
  /** 画面の外でも描いておく（入力中の日など。外すと入れかけの文字が消える） */
  pinned: boolean;
  /** 中身の高さが変わる条件（行数・全文表示など）。変わったら覚えた高さを使わない */
  sig: string;
  /** まだ描いたことがない日の、仮の高さ（px） */
  estimatedHeight: number;
  className: string;
  style?: React.CSSProperties;
  /** 表の中身。描く日だけ呼ぶ */
  children: () => React.ReactNode;
}

/** 月間予定の表の 1 日の枠。見えている日とそのまわりだけ中身を描き、ほかの日は同じ大きさの空の枠にする */
export const WindowedDay: React.FC<WindowedDayProps> = ({ dayWindow, date, pinned, sig, estimatedHeight, className, style, children }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const inWindow = useSyncExternalStore(dayWindow.subscribe, () => dayWindow.has(date));
  useLayoutEffect(() => (ref.current ? dayWindow.register(date, ref.current) : undefined), [dayWindow, date]);
  const show = inWindow || pinned;
  return (
    <div ref={ref} id={`day-block-${date}`} className={className} style={style} data-window-sig={show ? sig : undefined}>
      {show ? children() : <div aria-hidden="true" style={{ height: `${(dayWindow.heightOf(date, sig) ?? estimatedHeight + 6) - 6}px` }} />}
    </div>
  );
};
