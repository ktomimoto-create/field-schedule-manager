import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Megaphone, X } from 'lucide-react';
import { RELEASE_NOTES, formatReleaseDate, isNewerThanSeen, type ReleaseNote } from '../../data/releaseNotes';
import './WhatsNewModal.css';

// 更新のお知らせ（アカウントのメニューから開く）。日付ごとに、何が変わったかを新しい順に並べる

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** 開く前に見ていたお知らせの id。これより新しい日付に「新着」を付ける */
  seenId: string | null;
  notes?: ReleaseNote[];
}

export const WhatsNewModal: React.FC<Props> = ({ isOpen, onClose, seenId, notes = RELEASE_NOTES }) => {
  useEffect(() => {
    if (!isOpen) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div className="wn-overlay" onClick={onClose}>
      <div
        className="wn-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wn-title"
        onClick={e => e.stopPropagation()}
      >
        <div className="wn-head">
          <span className="wn-head-icon"><Megaphone size={16} /></span>
          <h3 id="wn-title">更新のお知らせ</h3>
          <button type="button" className="wn-close" onClick={onClose} title="閉じる（Esc）" aria-label="閉じる">
            <X size={16} />
          </button>
        </div>
        <div className="wn-body">
          {notes.length === 0 && <p className="wn-empty">お知らせはまだありません。</p>}
          {notes.map(note => (
            <section key={note.id} className="wn-day">
              <div className="wn-day-head">
                <span className="wn-date">{formatReleaseDate(note.date)}</span>
                {isNewerThanSeen(note.id, seenId) && <span className="wn-new">新着</span>}
              </div>
              {note.sections.map(sec => (
                <div key={sec.heading} className="wn-section">
                  <h4>{sec.heading}</h4>
                  <ul>
                    {sec.items.map(item => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
};
