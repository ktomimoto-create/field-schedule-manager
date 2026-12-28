import { useEffect, useMemo, useState } from 'react';
import type { Branch, Schedule, Staff } from '../types';
import { areaQueryFallback } from './areaPositions';
import { useDayPlanContext } from './dayPlan';
import type { FeEvent } from './feEvents';
import { getFreeRowStaff } from './freeRowStaff';
import { fetchAddressesByUnit, geocodeAddress, type LatLng } from './geocode';
import { applyHolidayDuty, fetchHolidayDuty, isOffDay, type HolidayDuty } from './holidayDuty';
import { getHolidaySet } from './holidays';
import { hmToMin } from './scheduleDisplay';
import { assignCandidates, sitesKnown, suggestAssignees, type AssignSuggestion } from './suggestAssignee';
import { nowHmJst, todayJst } from './timeline/dates';

// 「入れられそうな人」の材料（場所・その日の予定・休日出勤表）を読み、近い順に並べて返す。計算は suggestAssignee.ts。
// 予定の画面の一覧（AssignSuggest）と「AIに頼む」（AskPanel）が同じ結果を使う

/** 場所を調べ終わらなくても、この時間がたったら、場所が全部分かっている人だけ先に出す */
const WAIT_MS = 10_000;
/** 残りの人の場所を待つのをやめる時間。調べられなかった号機があると、いつまでも分からないため */
const GIVE_UP_MS = 60_000;

const shiftDate = (date: string, days: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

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

export interface AssignInput {
  staff: Staff[];
  /** この拠点の予定（LRT を含む） */
  schedules: Schedule[];
  /** 入れたい予定（入力中の内容） */
  target: Schedule;
  /** 物件マスタの住所（分かっていれば） */
  address: string;
  branch: Branch;
  feEvents: FeEvent[];
}

export interface AssignResult {
  loading: boolean;
  /** 一部の人だけ先に出していて、残りの人の場所をまだ調べている */
  pending: boolean;
  /** 場所を調べられず、出していない人がいる */
  missing: boolean;
  /** 入れたい予定の場所か、出る場所が分からない（候補を出せない） */
  noPlace: boolean;
  list: AssignSuggestion[];
  /** その日に休みの予定がある人 */
  onLeave: Staff[];
  /** 休みの日で、休日出勤表を読めたときだけ: 出る人の id */
  dutyIds: Set<number> | null;
  daySchedules: Schedule[];
}

export const useAssignSuggestions = ({ staff, schedules, target, address, branch, feEvents }: AssignInput): AssignResult => {
  const { date } = target;
  const daySchedules = useMemo(
    () => schedules.filter(s => s.date === date && String(s.id) !== String(target.id)),
    [schedules, date, target.id],
  );
  const ctx = useDayPlanContext(daySchedules, staff, date, feEvents);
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
  const [gaveUpKey, setGaveUpKey] = useState('');
  useEffect(() => {
    const ids = [window.setTimeout(() => setWaitedKey(dutyKey), WAIT_MS), window.setTimeout(() => setGaveUpKey(dutyKey), GIVE_UP_MS)];
    return () => ids.forEach(id => window.clearTimeout(id));
  }, [dutyKey]);

  const waited = waitedKey === dutyKey;
  const dutyReady = duty?.key === dutyKey;
  const sitesReady = sitesKnown(daySchedules, ctx.sitePos);
  // 出る場所（本社・大阪支店）が分からないうちは、だれの移動も出せない
  const baseReady = !!ctx.homeBase('') && (branch !== 'osaka' || !!ctx.branchPos?.('osaka'));
  const loading = targetPos === undefined || !(waited || (dutyReady && sitesReady && baseReady));

  const offDay = isOffDay(date, getHolidaySet(date, date));
  const onDuty = useMemo(
    () => applyHolidayDuty(getFreeRowStaff(staff, branch === 'osaka'), date, dutyReady ? duty.value : null, offDay),
    [staff, branch, date, dutyReady, duty, offDay],
  );
  const people = useMemo(() => assignCandidates(staff, daySchedules, onDuty), [staff, daySchedules, onDuty]);
  const list = useMemo<AssignSuggestion[]>(
    () =>
      loading || !targetPos || !baseReady
        ? []
        : suggestAssignees(people.candidates.filter(c => sitesKnown(c.items, ctx.sitePos)), target, targetPos, ctx, date === todayJst() ? hmToMin(nowHm) : null),
    [loading, targetPos, baseReady, people, target, ctx, date, nowHm],
  );
  const dutyIds = useMemo(
    () => (dutyReady && duty.value?.days.has(date) ? new Set(onDuty.map(st => st.id)) : null),
    [dutyReady, duty, date, onDuty],
  );
  const noPlace = !loading && (!targetPos || !baseReady);
  const partial = !loading && !noPlace && !sitesReady;
  const gaveUp = gaveUpKey === dutyKey;
  return { loading, pending: partial && !gaveUp, missing: partial && gaveUp, noPlace, list, onLeave: people.onLeave, dutyIds, daySchedules };
};
