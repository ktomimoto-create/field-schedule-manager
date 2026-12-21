import type { CSSProperties } from 'react';
import { STAGE_LABEL, type ProgressSegment } from '../../utils/progressSegments';
import './SegmentProgressBar.css';

/**
 * 予定 1 件 = 1 枠の進みのバー（動態マップの担当の見出しのバーと同じ見た目）。
 * 済んだ枠は左から薄い → 濃い青緑、移動中は青、作業中は水色の枠、未着手は灰色。
 */
export function SegmentProgressBar({ segments, done, className = '' }: { segments: ProgressSegment[]; done: number; className?: string }) {
  return (
    <span
      className={`seg-progress ${className}`.trim()}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={segments.length}
      aria-valuenow={done}
      title={`完了 ${done} / ${segments.length}件`}
    >
      {segments.map((sg, i) => (
        <span
          key={i}
          className={`seg-progress-seg is-${sg.stage}`}
          style={sg.tone != null ? ({ '--tone': `${Math.round(sg.tone * 100)}%` } as CSSProperties) : undefined}
          title={`${sg.label}：${STAGE_LABEL[sg.stage]}`}
        />
      ))}
    </span>
  );
}
