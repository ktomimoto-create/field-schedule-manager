import React from 'react';
import { Copy } from 'lucide-react';
import './CopyTextButton.css';

/**
 * 表のマスの右端に、行に乗せたときだけ出すコピーのボタン（行動予定表・月間予定表）。
 * 出ていないときも場所は空けておき、マスの文字や札に重ねない。
 * 押したときに、マスの選択・編集（mousedown・ダブルクリック）を始めない。
 */
export const CopyTextButton: React.FC<{
  text: string;
  /** 何をコピーするか（ツールチップに出す。例: 号機） */
  what: string;
  onDone: (text: string, ok: boolean) => void;
}> = ({ text, what, onDone }) => {
  if (!text) return null;
  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      onDone(text, true);
    } catch (err) {
      console.error('Failed to copy:', err);
      onDone(text, false);
    }
  };
  return (
    <button
      type="button"
      className="cell-copy-btn"
      title={`${what}をコピー`}
      aria-label={`${what}をコピー`}
      onClick={copy}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Copy size={12} aria-hidden />
    </button>
  );
};

/** 号機のマスの中身（番号と、右端に号機だけをコピーするボタン） */
export const UnitNumberCell: React.FC<{ unitNumber: string | null | undefined; onCopied: (text: string, ok: boolean) => void }> = ({ unitNumber, onCopied }) =>
  unitNumber ? (
    // 「751275～751277」や、号機の欄に入った物件名は、ボタンに重ねず 3 行まで折り返す（全文はマウスを合わせると出る）
    <div className={`unit-cell${unitNumber.trim().length > 7 ? ' is-long' : ''}`}>
      <span className="unit-cell-text" title={unitNumber.trim().length > 7 ? unitNumber : undefined}>{unitNumber}</span>
      <CopyTextButton text={unitNumber.trim()} what="号機" onDone={onCopied} />
    </div>
  ) : null;
