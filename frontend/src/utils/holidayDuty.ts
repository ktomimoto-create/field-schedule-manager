import { supabase } from '../supabaseClient';
import type { Branch, Staff } from '../types';

/**
 * 休日出勤表（sql/holiday_duty.sql。東京は Apps Script が「新_休日出勤表」から取り込む。第 2 段階で Waypoint から入れる）で、
 * 月間予定の表の土日・祝日に「フリー」の行を出す人を絞り、同行だけの人を上の欄に出す。仕様: specification.md 39 章
 */
export interface HolidayDuty {
  /** 休日出勤表に載っている日（その拠点・読んだ範囲） */
  days: Set<string>;
  /** 日ごとの「外回り」の出勤者（担当者マスタに当たった人だけ） */
  staffIdsByDate: Map<string, Set<number>>;
  /** 日ごとの「外回り」の同行だけの人の苗字（マスタに無い人も） */
  companionsByDate: Map<string, string[]>;
}

export interface HolidayDutyRow {
  date: string;
  slot: string;
  name: string;
  staff_id: number | string | null;
}

const isFieldSlot = (slot: string) => /^外回り/.test(slot);
const surnameOf = (name: string) => name.trim().split(/[\s　]+/)[0] ?? '';

/** 土日・祝日に出勤しても、必ず誰かの同行になる人（自分のフリーの行は出さない。2026-12-16 富本さん） */
export const HOLIDAY_COMPANION_ONLY = ['小林', '石崎', '中塚', '池宮', '濱田'];

const normName = (s: string) => s.replace(/[\s　]+/g, '').replace(/﨑/g, '崎').replace(/髙/g, '高');

export const isCompanionOnlyOnHoliday = (name: string | null | undefined): boolean => {
  const n = normName(name ?? '');
  return n !== '' && HOLIDAY_COMPANION_ONLY.some(k => n.startsWith(k));
};

/** 土日か祝日か（date は 'YYYY-MM-DD'） */
export const isOffDay = (date: string, holidays: Set<string>): boolean => {
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  return dow === 0 || dow === 6 || holidays.has(date);
};

export const buildHolidayDuty = (days: string[], duty: HolidayDutyRow[]): HolidayDuty => {
  const staffIdsByDate = new Map<string, Set<number>>();
  const companionsByDate = new Map<string, string[]>();
  const sorted = [...duty].sort((a, b) =>
    a.slot.localeCompare(b.slot, 'ja', { numeric: true }));
  for (const r of sorted) {
    if (!isFieldSlot(r.slot)) continue;
    if (isCompanionOnlyOnHoliday(r.name)) {
      const list = companionsByDate.get(r.date) ?? [];
      const sn = surnameOf(r.name);
      if (sn && !list.includes(sn)) list.push(sn);
      companionsByDate.set(r.date, list);
    }
    if (r.staff_id === null || r.staff_id === undefined) continue;
    const set = staffIdsByDate.get(r.date) ?? new Set<number>();
    set.add(Number(r.staff_id));
    staffIdsByDate.set(r.date, set);
  }
  return { days: new Set(days), staffIdsByDate, companionsByDate };
};

/** 上の欄（休暇・社内予定）に「同行：…」と出す苗字。外回りの枠の順 */
export const holidayCompanions = (duty: HolidayDuty | null, date: string): string[] =>
  duty?.companionsByDate.get(date) ?? [];

/**
 * その日にフリーの行を出す担当者。
 * - 休日出勤表に載っている日（土日・祝日・年末年始）: 外回りの出勤者だけ。同行だけの人は出さない
 * - 土日・祝日で載っていない日: 誰も出さない
 * - それ以外の平日: 今までどおり（staff のまま）
 * - 休日出勤表をまだ読めていない（duty が null。表を作る前など）: 今までどおり
 * - その拠点で、読んだ範囲に休日出勤表の日が 1 日も無い（大阪が入れ始める前など）: 今までどおり
 */
export const applyHolidayDuty = (staff: Staff[], date: string, duty: HolidayDuty | null, offDay: boolean): Staff[] => {
  if (!duty || duty.days.size === 0) return staff;
  if (duty.days.has(date)) {
    const ids = duty.staffIdsByDate.get(date) ?? new Set<number>();
    return staff.filter(st => ids.has(st.id) && !isCompanionOnlyOnHoliday(st.name));
  }
  return offDay ? [] : staff;
};

/** その拠点の from〜to の休日出勤表を読む。表がまだ無い・読めないときは例外 */
export async function fetchHolidayDuty(branch: Branch, from: string, to: string): Promise<HolidayDuty> {
  const [daysRes, dutyRes] = await Promise.all([
    supabase.from('fsm_holiday_days').select('date').eq('branch', branch).gte('date', from).lte('date', to),
    supabase.from('fsm_holiday_duty').select('date, slot, name, staff_id').eq('branch', branch).gte('date', from).lte('date', to),
  ]);
  if (daysRes.error) throw daysRes.error;
  if (dutyRes.error) throw dutyRes.error;
  return buildHolidayDuty(
    (daysRes.data ?? []).map((r: { date: string }) => r.date),
    (dutyRes.data ?? []) as HolidayDutyRow[],
  );
}
