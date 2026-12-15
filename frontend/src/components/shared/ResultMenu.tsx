import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RESULT_CHOICES, type ResultChoice } from '../../utils/result';
import './ResultMenu.css';

// 行動予定の表の「結果」のボタンを押すと開く選択肢（完了・NG・キャンセル・未対応に戻す）

interface Props {
  /** 開く位置（画面の座標。ボタンの左下） */
  at: { x: number; y: number };
  /** 今の結果（空は未対応） */
  current: string;
  onSelect: (choice: ResultChoice) => Promise<void>;
  onClose: () => void;
}

export const ResultMenu: React.FC<Props> = ({ at, current, onSelect, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const now = (current || '').trim();

  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 160;
    const w = ref.current?.offsetWidth ?? 140;
    // 入りきらなければ上向き・左向きに開く
    const top = at.y + h + 8 > window.innerHeight ? Math.max(8, at.y - h) : at.y;
    const left = at.x + w + 8 > window.innerWidth ? Math.max(8, at.x - w) : at.x;
    setPos({ left, top });
  }, [at]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node)) return;
      onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      className="rm-panel"
      style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}
      role="menu"
      aria-label="結果"
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      onDoubleClick={e => e.stopPropagation()}
    >
      {RESULT_CHOICES.map(o => {
        const isCurrent = o.value === now;
        return (
          <button
            key={o.label}
            type="button"
            role="menuitemradio"
            aria-checked={isCurrent}
            className={`rm-option rm-${o.value === '' ? 'reset' : o.value === '完了' ? 'done' : o.value === 'NG' ? 'ng' : 'cancel'}${isCurrent ? ' is-current' : ''}`}
            disabled={busy || isCurrent}
            onClick={async () => {
              setBusy(true);
              try {
                await onSelect(o.value);
                onClose();
              } catch {
                setBusy(false);
              }
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>,
    document.body
  );
};
