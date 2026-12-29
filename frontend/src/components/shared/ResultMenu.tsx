import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CornerUpLeft, UserCheck } from 'lucide-react';
import { RESULT_CHOICES, type ResultChoice } from '../../utils/result';
import './ResultMenu.css';

// 行動予定の表の「結果」のボタンを押すと開く選択肢（完了・NG・キャンセル・未対応に戻す）

interface Props {
  /** 開く位置（画面の座標。ボタンの左下） */
  at: { x: number; y: number };
  /** 今の結果（空は未対応） */
  current: string;
  onSelect: (choice: ResultChoice) => Promise<void>;
  /** 管理者がまだ確認していない完了・NG のとき: 「確認する」を一番上に出す（押すとオレンジ → 緑・赤） */
  onCheck?: () => Promise<void>;
  /** 完了・NG のとき: 「差し戻す」を出す（コメントを書くポップを開く） */
  onSendBack?: () => void;
  /** 差し戻しのコメントなど、選択肢の上に出すもの */
  note?: ReactNode;
  onClose: () => void;
}

/** 選択肢の周りの余白（px）。ここまではカーソルが外れても閉じない */
const LEAVE_MARGIN = 16;
/** ボタンのある側に残す幅（px）。ボタン（高さ 28px）＋すき間ぶん */
const BUTTON_REACH = 44;

export const ResultMenu: React.FC<Props> = ({ at, current, onSelect, onCheck, onSendBack, note, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [busy, setBusy] = useState(false);
  // 保存中はカーソルが離れても閉じない（mousemove の中から今の値を読む）
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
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
    // カーソルが選択肢から離れたら閉じる（表のほかの所に合わせたら消える・2026-12-17 上田さん）。
    // ボタンから選択肢へ動かす間は閉じないよう、選択肢の周り LEAVE_MARGIN と、ボタンのある側 BUTTON_REACH は残す
    const leave = (e: MouseEvent) => {
      if (busyRef.current || !ref.current) return;
      const r = ref.current.getBoundingClientRect();
      const opensDown = r.top >= at.y - 1;
      const top = r.top - (opensDown ? BUTTON_REACH : LEAVE_MARGIN);
      const bottom = r.bottom + (opensDown ? LEAVE_MARGIN : BUTTON_REACH);
      const inside = e.clientX >= r.left - LEAVE_MARGIN && e.clientX <= r.right + LEAVE_MARGIN && e.clientY >= top && e.clientY <= bottom;
      if (!inside) onClose();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    document.addEventListener('mousemove', leave);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
      document.removeEventListener('mousemove', leave);
    };
  }, [onClose, at.y]);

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
      {note && <div className="rm-note">{note}</div>}
      {onCheck && (
        <button
          type="button"
          role="menuitem"
          className="rm-option rm-check"
          disabled={busy}
          title="中身を見たら押す（管理者確認）"
          onClick={async () => {
            setBusy(true);
            try {
              await onCheck();
              onClose();
            } catch {
              setBusy(false);
            }
          }}
        >
          <UserCheck size={12} />
          確認する
        </button>
      )}
      {onSendBack && (
        <button
          type="button"
          role="menuitem"
          className="rm-option rm-sendback"
          disabled={busy}
          title="コメントを付けて、対応者に直してもらう（結果と時刻は変わらない）"
          onClick={onSendBack}
        >
          <CornerUpLeft size={12} />
          差し戻す
        </button>
      )}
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
