import { Lock } from 'lucide-react';
import type { Branch } from '../../types';
import { dayCloseDateLabel, DAY_CLOSE_DEADLINE_HM, type OverdueDay } from '../../utils/dayCloseReminder';
import './DayCloseReminderBar.css';

interface Props {
  /** 締め切り（翌営業日 10:00）を過ぎても完了確定していない日（古い順） */
  days: OverdueDay[];
  /** 日を押したら、その日の表へ（確定のボタンがある画面） */
  onJump: (date: string, branch: Branch) => void;
  /** 「ほか N 日」を押したら、月間予定の「完了確定」へ */
  onOpenList: () => void;
}

/** 一度に並べる日の数（それより多ければ「ほか N 日」） */
const MAX_DAYS = 5;

/**
 * 予定完了確定の押し忘れの帯（予定管理者だけ）。表の上に出し、確定するまで消えない。
 * 2026-12-22 上田さん「完了確定が押されていない日を気づかせたい」
 */
export function DayCloseReminderBar({ days, onJump, onOpenList }: Props) {
  if (!days.length) return null;
  const shown = days.slice(0, MAX_DAYS);
  const rest = days.length - shown.length;
  return (
    <div className="dcr-bar" role="status">
      <span className="dcr-head" title={`予定の日の翌営業日 ${DAY_CLOSE_DEADLINE_HM} までに完了確定してください`}>
        <Lock size={16} aria-hidden="true" />
        <span>完了確定していない日</span>
      </span>
      <span className="dcr-days">
        {shown.map(d => (
          <button
            key={`${d.date}|${d.branch}`}
            type="button"
            className="dcr-day"
            onClick={() => onJump(d.date, d.branch)}
            title={`${dayCloseDateLabel(d.date)}の表を開く（予定 ${d.count.toLocaleString()} 件）`}
          >
            {dayCloseDateLabel(d.date)}
          </button>
        ))}
        {rest > 0 && (
          <button type="button" className="dcr-more" onClick={onOpenList} title="月間予定の「完了確定」で全部を見る">
            ほか <span className="dcr-num">{rest}</span> 日
          </button>
        )}
      </span>
    </div>
  );
}
