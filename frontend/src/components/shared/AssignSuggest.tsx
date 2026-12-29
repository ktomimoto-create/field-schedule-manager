import React, { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { Staff } from '../../types';
import { findStaffByName, getShortName } from '../../types';
import { isInOffice } from '../../utils/dayPlan';
import { SUGGEST_DAY_END } from '../../utils/suggestAssignee';
import { useAssignSuggestions, type AssignInput } from '../../utils/useAssignSuggestions';
import { usePlaceLabel } from '../../utils/usePlaceLabel';
import { NameBadge, PlaceChip } from './ScheduleCells';
import { Spinner } from './Spinner';
import './AssignSuggest.css';

// 予定の追加・編集で、この予定を入れられそうな人を近い順に出す。開いたときだけ調べる（材料の読み込みは utils/useAssignSuggestions、計算は utils/suggestAssignee）

const FIRST_COUNT = 5;
const hm = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min) % 60).padStart(2, '0')}`;
interface Props extends AssignInput {
  selectedName: string;
  onPick: (member: Staff) => void;
}

export const AssignSuggest: React.FC<Props> = ({ staff, schedules, target, address, branch, feEvents, selectedName, onPick }) => {
  const { loading, pending, missing, noPlace, list, daySchedules } = useAssignSuggestions({ staff, schedules, target, address, branch, feEvents });
  const placeOf = usePlaceLabel(daySchedules);
  const [showAll, setShowAll] = useState(false);

  if (loading || (pending && list.length === 0)) {
    return (
      <div className="as-panel is-center">
        <Spinner size={20} />
      </div>
    );
  }
  if (noPlace) return <div className="as-panel as-empty">場所が分からないので探せません。少し待っても出なければ、号機を確かめてください。</div>;
  if (list.length === 0) return <div className="as-panel as-empty">{missing ? '場所を調べられませんでした。少し待って、もう一度開いてください。' : 'この日に入れられる人が見つかりません。'}</div>;

  const shown = showAll ? list : list.slice(0, FIRST_COUNT);
  const selectedId = findStaffByName(staff, selectedName)?.id;
  // 同じ苗字の人が候補に 2 人いるときは、姓名で出して見分けられるようにする
  const isSharedName = (m: Staff) => list.some(o => o.member.id !== m.id && getShortName(o.member.name) === getShortName(m.name));
  return (
    <div className="as-panel">
      <div className="as-row as-head" aria-hidden="true">
        <span>対応者</span>
        <span>入れる所</span>
        <span className="as-r" title="この予定を入れると増える移動の見込み">移動</span>
        <span className="as-r" title="この予定の作業の見込み">作業</span>
        <span className="as-r" title="この予定を入れたあと、その日の最後の訪問が終わる見込み">終わり</span>
      </div>
      <ul className="as-list" aria-label="入れられそうな人">
        {shown.map(s => {
          const isSel = selectedId === s.member.id;
          const prevPlace = s.prev && !isInOffice(s.prev) ? placeOf(s.prev) : null;
          return (
            <li key={s.member.id}>
              <button
                type="button"
                className={`as-row as-item${isSel ? ' is-selected' : ''}`}
                aria-pressed={isSel}
                title={`${s.member.name} を対応者にする（今 ${s.count} 件）`}
                onClick={() => onPick(s.member)}
              >
                <span className="as-name">
                  <NameBadge name={s.member.name} member={s.member} full={isSharedName(s.member)} />
                  {isSel && <Check size={12} aria-hidden />}
                </span>
                <span className="as-where">
                  {s.count === 0 ? (
                    '予定なし'
                  ) : s.sameSite ? (
                    '同じ物件'
                  ) : (
                    s.prev && prevPlace ? <><PlaceChip place={prevPlace} noFocus />のあと</> : `${s.order}件目`
                  )}
                </span>
                <span className="as-r"><span className="as-num">+{Math.round(s.addMove)}</span>分</span>
                <span className={`as-r as-num${s.problem === 'late' ? ' is-bad' : ''}`} title={s.problem === 'late' ? '時間指定に間に合わない見込み' : undefined}>
                  {hm(s.start)}〜{hm(s.end)}
                </span>
                <span className={`as-r as-num${s.dayEnd > SUGGEST_DAY_END ? ' is-bad' : ''}`}>{hm(s.dayEnd)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {pending && <div className="as-pending"><Spinner size={16} label="ほかの人の場所を調べています" /></div>}
      {missing && <div className="as-missing">場所を調べられず、出していない人がいます。</div>}
      <div className="as-foot">
        <span>近さと空き時間だけの見込みです（技術・同行の要否は見ていません）</span>
        {list.length > FIRST_COUNT && (
          <button type="button" className={`as-more${showAll ? ' is-open' : ''}`} onClick={() => setShowAll(v => !v)} title={showAll ? '上の 5 人だけにする' : `ほかの ${list.length - FIRST_COUNT} 人も見る`} aria-label={showAll ? '上の 5 人だけにする' : `ほかの ${list.length - FIRST_COUNT} 人も見る`}>
            <ChevronDown size={16} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
};
