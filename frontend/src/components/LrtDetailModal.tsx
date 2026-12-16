import React, { useEffect } from 'react';
import { X, ExternalLink } from 'lucide-react';
import type { Schedule } from '../types';
import { LRT_TASK_STATUS_LABEL } from '../utils/lrtSchedules';

interface LrtDetailModalProps {
  schedule: Schedule | null;
  onClose: () => void;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

const formatDate = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const wd = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return `${y}年${m}月${d}日（${wd}）`;
};

/**
 * LRT（工事進行管理）から読み込んだ工事予定の詳細。見るだけで、ここからは直せない。
 * 直すときは「LRT で開く」から LRT の案件ページへ。
 */
export const LrtDetailModal: React.FC<LrtDetailModalProps> = ({ schedule, onClose }) => {
  useEffect(() => {
    if (!schedule) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [schedule, onClose]);

  if (!schedule) return null;
  const detail = schedule.lrt_detail;
  // 住所に都道府県が入っていればそのまま、無ければ前に付ける
  const address = detail?.address?.trim() || '';
  const pref = schedule.prefecture || '';
  const place = address && pref && !address.startsWith(pref) ? `${pref} ${address}` : address || pref;

  const rows: { label: string; value: React.ReactNode }[] = [
    { label: '日付', value: formatDate(schedule.date) },
    {
      label: '担当',
      value: `${schedule.staff_name ?? ''}${detail?.role === 'companion' ? '（同行）' : ''}`,
    },
    { label: '号機', value: schedule.unit_number || '—' },
    { label: '物件名', value: schedule.property_name || '—' },
    { label: '住所', value: place || '—' },
    {
      label: '同行者',
      value: detail && detail.coWorkers.length > 0 ? detail.coWorkers.join('、') : '—',
    },
  ];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content lrt-detail"
        role="dialog"
        aria-modal="true"
        aria-label="LRT の工事予定"
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 className="modal-title">
            <span className="lrt-badge">LRT</span>工事予定
          </h2>
          <button className="modal-close" onClick={onClose} aria-label="閉じる">
            <X size={20} />
          </button>
        </div>

        <dl className="lrt-detail-grid">
          {rows.map(r => (
            <React.Fragment key={r.label}>
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </React.Fragment>
          ))}
          <dt>作業</dt>
          <dd>
            {detail && detail.tasks.length > 0 ? (
              <ul className="lrt-detail-tasks">
                {detail.tasks.map((t, i) => (
                  <li key={`${t.label}-${i}`}>
                    <span>{t.label}</span>
                    <span className={`lrt-task-status lrt-task-status-${t.status}`}>
                      {LRT_TASK_STATUS_LABEL[t.status] ?? t.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              schedule.description || '—'
            )}
          </dd>
        </dl>

        <p className="lrt-detail-note">
          この予定は LRT（工事進行管理）から読み込んでいます。予定表では直せません。
        </p>

        <div className="lrt-detail-actions">
          <button className="btn btn-secondary" onClick={onClose}>
            閉じる
          </button>
          {schedule.lrt_url && (
            <a className="btn btn-primary lrt-detail-open" href={schedule.lrt_url} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} />
              LRT で開く
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
