import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Pencil } from 'lucide-react';
import type { Schedule } from '../../types';
import { candidateRange, listRefnoCandidates, type RefnoCandidate } from '../../utils/refnoCandidates';
import { fcRequestUrl } from '../../utils/fcLink';
import './RefnoPicker.css';

// 表の「要入力」（障害で依頼番号が空）を押すと開く、FC の依頼から依頼番号を選ぶ欄。
// 候補は号機が同じで、依頼日が予定日の 30 日前〜当日の FC の依頼（utils/refnoCandidates.ts）

interface Props {
  /** 開く位置（画面の座標。印の左下） */
  at: { x: number; y: number };
  schedule: Pick<Schedule, 'id' | 'date' | 'unit_number'>;
  onPick: (refno: string) => Promise<void>;
  /** 候補に無いとき、セルに手で入れる */
  onManual: () => void;
  onClose: () => void;
}

/** 欄の周りの余白（px）。ここまではカーソルが外れても閉じない */
const LEAVE_MARGIN = 16;
/** 印のある側に残す幅（px） */
const BUTTON_REACH = 40;

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

export const RefnoPicker: React.FC<Props> = ({ at, schedule, onPick, onManual, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [list, setList] = useState<RefnoCandidate[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    let cancelled = false;
    listRefnoCandidates(schedule).then(
      rows => !cancelled && setList(rows),
      (e: Error) => {
        if (cancelled) return;
        setError(e.message || '候補を読めませんでした');
        setList([]);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [schedule]);

  // 中身が変わったら（読み込み後）位置を決め直す。入りきらなければ上向き・左向きに開く
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 160;
    const w = ref.current?.offsetWidth ?? 280;
    const top = at.y + h + 8 > window.innerHeight ? Math.max(8, at.y - h - 32) : at.y;
    const left = at.x + w + 8 > window.innerWidth ? Math.max(8, window.innerWidth - w - 8) : at.x;
    setPos({ left, top });
  }, [at, list]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node)) return;
      onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    // カーソルが欄から離れたら閉じる（結果の選択肢と同じ）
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

  const range = schedule.date ? candidateRange(schedule.date) : null;
  const pickable = (list || []).filter(c => !c.usedBy).length;

  return createPortal(
    <div
      ref={ref}
      className="rp-panel"
      style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}
      role="menu"
      aria-label="依頼番号の候補"
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      onDoubleClick={e => e.stopPropagation()}
    >
      <div className="rp-head">
        <span>依頼番号の候補</span>
        <span className="rp-sub">
          号機 {schedule.unit_number || '—'}
          {range && `・依頼日 ${md(range.from)}〜${md(range.to)}`}
        </span>
      </div>
      {list === null ? (
        <div className="rp-loading">
          <span className="spinner" style={{ width: 20, height: 20 }} />
        </div>
      ) : (
        <>
          {list.length === 0 && <div className="rp-empty">{error || 'FC に候補の依頼がありません'}</div>}
          {list.map(c => {
            const url = fcRequestUrl(c.refno, schedule.unit_number);
            return (
              <div key={c.refno} className={`rp-row${c.usedBy ? ' is-used' : ''}`}>
                <button
                  type="button"
                  role="menuitem"
                  className="rp-option"
                  disabled={busy || !!c.usedBy}
                  title={c.usedBy ? `${md(c.usedBy.date)} の予定（${c.usedBy.propertyName}）で使っています` : `${c.refno} を入れる`}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onPick(c.refno);
                      onClose();
                    } catch {
                      setBusy(false);
                    }
                  }}
                >
                  <span className="rp-refno">{c.refno}</span>
                  <span className="rp-date">{md(c.requestDate)}</span>
                  <span className="rp-note">{c.usedBy ? `使用中（${md(c.usedBy.date)}）` : c.propertyName}</span>
                </button>
                {url && (
                  <a
                    className="rp-fc"
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="FC でこの依頼を開いて中身を確かめる（社内ネットのみ）"
                    aria-label={`${c.refno} を FC で開く`}
                  >
                    <ExternalLink size={16} />
                  </a>
                )}
              </div>
            );
          })}
          {pickable > 1 && <div className="rp-hint">候補が {pickable} 件あります。FC で中身を確かめて選んでください</div>}
        </>
      )}
      <button
        type="button"
        className="rp-manual"
        disabled={busy}
        onClick={() => {
          onClose();
          onManual();
        }}
      >
        <Pencil size={12} />
        手で入力する
      </button>
    </div>,
    document.body
  );
};
