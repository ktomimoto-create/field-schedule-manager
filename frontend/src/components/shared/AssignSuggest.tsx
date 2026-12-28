import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { Branch, Schedule, Staff } from '../../types';
import { getShortName } from '../../types';
import { useDayPlanContext } from '../../utils/dayPlan';
import type { FeEvent } from '../../utils/feEvents';
import { getFreeRowStaff } from '../../utils/freeRowStaff';
import { fetchAddressesByUnit, geocodeAddress, type LatLng } from '../../utils/geocode';
import { applyHolidayDuty, fetchHolidayDuty, isOffDay, type HolidayDuty } from '../../utils/holidayDuty';
import { getHolidaySet } from '../../utils/holidays';
import { areaQueryFallback } from '../../utils/areaPositions';
import { hmToMin } from '../../utils/scheduleDisplay';
import { nowHmJst, todayJst } from '../../utils/timeline/dates';
import { isInOffice } from '../../utils/dayPlan';
import { usePlaceLabel } from '../../utils/usePlaceLabel';
import { assignCandidates, suggestAssignees, SUGGEST_DAY_END, type AssignSuggestion } from '../../utils/suggestAssignee';
import { NameBadge, PlaceChip } from './ScheduleCells';
import { Spinner } from './Spinner';
import './AssignSuggest.css';

// 予定の追加・編集で、この予定を入れられそうな人を近い順に出す。開いたときだけ調べる（計算は utils/suggestAssignee）

const FIRST_COUNT = 5;
/** 場所を調べ終わらなくても、この時間がたったら分かった分で出す */
const WAIT_MS = 10_000;

const hm = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min) % 60).padStart(2, '0')}`;
const shiftDate = (date: string, days: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

interface Props {
  staff: Staff[];
  /** この拠点の予定（LRT を含む） */
  schedules: Schedule[];
  /** 入れたい予定（入力中の内容） */
  target: Schedule;
  /** 物件マスタの住所（分かっていれば） */
  address: string;
  branch: Branch;
  feEvents: FeEvent[];
  selectedName: string;
  onPick: (member: Staff) => void;
}

/** 入れたい予定の場所。undefined = 調べている途中、null = 分からない */
const useTargetPos = (target: Schedule, address: string): LatLng | null | undefined => {
  const unit = (target.unit_number || '').trim();
  const fallback = areaQueryFallback(target.prefecture || '', target.area || '');
  const key = `${address}|${unit}|${fallback}`;
  const [found, setFound] = useState<{ key: string; pos: LatLng | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    // 号機を打っている途中では問い合わせない
    const timer = window.setTimeout(async () => {
      const addr = address || (unit ? (await fetchAddressesByUnit([unit]).catch(() => ({} as Record<string, string>)))[unit] : '') || '';
      const pos = (addr ? await geocodeAddress(addr) : null) ?? (fallback ? await geocodeAddress(fallback) : null);
      if (!cancelled) setFound({ key, pos });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, address, unit, fallback]);
  return found?.key === key ? found.pos : undefined;
};

export const AssignSuggest: React.FC<Props> = ({ staff, schedules, target, address, branch, feEvents, selectedName, onPick }) => {
  const { date } = target;
  const daySchedules = useMemo(
    () => schedules.filter(s => s.date === date && String(s.id) !== String(target.id)),
    [schedules, date, target.id],
  );
  const ctx = useDayPlanContext(daySchedules, staff, date, feEvents);
  const placeOf = usePlaceLabel(daySchedules);
  const targetPos = useTargetPos(target, address);

  // 休日出勤表（土日・祝日・年末年始に出る人）。読めなければ絞らない
  const [duty, setDuty] = useState<{ key: string; value: HolidayDuty | null } | null>(null);
  const dutyKey = `${branch}|${date}`;
  useEffect(() => {
    let cancelled = false;
    void fetchHolidayDuty(branch, shiftDate(date, -31), shiftDate(date, 31))
      .catch(() => null)
      .then(value => {
        if (!cancelled) setDuty({ key: dutyKey, value });
      });
    return () => {
      cancelled = true;
    };
  }, [branch, date, dutyKey]);

  const [nowHm, setNowHm] = useState(() => nowHmJst());
  useEffect(() => {
    const id = window.setInterval(() => setNowHm(nowHmJst()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const [waitedKey, setWaitedKey] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setWaitedKey(dutyKey), WAIT_MS);
    return () => window.clearTimeout(id);
  }, [dutyKey]);
  const [showAll, setShowAll] = useState(false);

  const waited = waitedKey === dutyKey;
  const dutyReady = duty?.key === dutyKey;
  const sitesReady = daySchedules.every(s => isInOffice(s) || !(s.unit_number || '').trim() || (s.unit_number || '').trim() in ctx.sitePos);
  const baseReady = !!ctx.homeBase('') && (branch !== 'osaka' || !!ctx.branchPos?.('osaka'));
  const loading = targetPos === undefined || !(waited || (dutyReady && sitesReady && baseReady));

  const onDuty = useMemo(
    () => applyHolidayDuty(getFreeRowStaff(staff, branch === 'osaka'), date, dutyReady ? duty.value : null, isOffDay(date, getHolidaySet(date, date))),
    [staff, branch, date, dutyReady, duty],
  );
  const list = useMemo<AssignSuggestion[]>(() => {
    if (loading || !targetPos) return [];
    const { candidates } = assignCandidates(staff, daySchedules, onDuty);
    return suggestAssignees(candidates, target, targetPos, ctx, date === todayJst() ? hmToMin(nowHm) : null);
  }, [loading, targetPos, staff, daySchedules, onDuty, target, ctx, date, nowHm]);

  if (loading) {
    return (
      <div className="as-panel is-center">
        <Spinner size={20} />
      </div>
    );
  }
  if (!targetPos) return <div className="as-panel as-empty">場所が分からないので探せません。号機を確かめてください。</div>;
  if (list.length === 0) return <div className="as-panel as-empty">この日に入れられる人が見つかりません。</div>;

  const shown = showAll ? list : list.slice(0, FIRST_COUNT);
  const selected = getShortName(selectedName);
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
          const isSel = !!selected && selected === getShortName(s.member.name);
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
                  <NameBadge name={s.member.name} member={s.member} />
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
