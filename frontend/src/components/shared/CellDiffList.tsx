import React from 'react';
import { cellDiffs, FIELD_LABELS, STATUS_LABELS, type CellChange } from '../../utils/cellEdits';

/**
 * セルの貼り付け・書き換えを保存する前の確認のポップの本文：物件名・列・前 → 後（多いときは 8 か所まで）。
 * 行動予定表（GridView）と月間予定表（CalendarView）で同じ。見た目は GridView.css の .cell-diff-*
 */
export const CellDiffList: React.FC<{ changes: CellChange[] }> = ({ changes }) => {
  const rows = changes.flatMap(c => cellDiffs(c.before, c.after).map(d => ({ ...d, id: c.id, name: c.name })));
  const shown = rows.slice(0, 8);
  const cut = (v: string) => (v.length > 40 ? `${v.slice(0, 40)}…` : v);
  const shownValue = (field: string, v: string) => (field === 'status' ? STATUS_LABELS[v] ?? v : v);
  return (
    <ul className="cell-diff-list">
      {shown.map(d => (
        <li key={`${d.id}-${String(d.field)}`}>
          <span className="cell-diff-where">{d.name}・{FIELD_LABELS[d.field] ?? String(d.field)}</span>
          <span className="cell-diff-values">
            <span className={`cell-diff-from${d.from ? '' : ' is-empty'}`}>{d.from ? cut(shownValue(String(d.field), d.from)) : '（空）'}</span>
            <span className="cell-diff-arrow">→</span>
            <span className={`cell-diff-to${d.to ? '' : ' is-empty'}`}>{d.to ? cut(shownValue(String(d.field), d.to)) : '（空）'}</span>
          </span>
        </li>
      ))}
      {rows.length > shown.length && <li className="cell-diff-more">ほか {rows.length - shown.length} か所</li>}
    </ul>
  );
};
