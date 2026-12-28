import { BadgeCheck, HardHat, Wrench } from 'lucide-react';
import type { WorkKindCount } from '../../utils/workKindCount';
import './WorkKindCounts.css';

/** 「障害 40件」「承認済 5件」「工事 3件」の札（行動予定の見出し・月間予定の見出しと日付の横で共通） */
export const WorkKindCounts = ({ count, scope, small = false }: {
  count: WorkKindCount;
  /** 何の件数か（「12/28」「今月」）。カーソルを乗せたときの説明に使う */
  scope: string;
  small?: boolean;
}) => (
  <span className={`wk-counts${small ? ' is-small' : ''}`} role="group" aria-label={`${scope}の障害・依頼者承認済・工事の件数`}>
    <span className={`wk-count is-trouble${count.trouble === 0 ? ' is-zero' : ''}`} title={`${scope}の障害の件数（種別が 障害・2次。キャンセルは除く）`}>
      <Wrench size={small ? 12 : 16} aria-hidden="true" />
      <span>障害</span>
      <span className="wk-count-num">{count.trouble}</span>
      <span className="wk-count-unit">件</span>
    </span>
    <span className={`wk-count is-approved${count.approved === 0 ? ' is-zero' : ''}`} title={`${scope}の依頼者承認済の件数（障害には含めない。キャンセルは除く）`}>
      <BadgeCheck size={small ? 12 : 16} aria-hidden="true" />
      <span>承認済</span>
      <span className="wk-count-num">{count.approved}</span>
      <span className="wk-count-unit">件</span>
    </span>
    <span className={`wk-count is-construction${count.construction === 0 ? ' is-zero' : ''}`} title={`${scope}の工事の件数（種別が 工事・設置。LRT の工事は、何人で行っても 1 件。キャンセルは除く）`}>
      <HardHat size={small ? 12 : 16} aria-hidden="true" />
      <span>工事</span>
      <span className="wk-count-num">{count.construction}</span>
      <span className="wk-count-unit">件</span>
    </span>
  </span>
);
