import { describe, it, expect } from 'vitest';
import type { Staff } from '../types';
import { applyHolidayDuty, buildHolidayDuty, holidayCompanions, isCompanionOnlyOnHoliday, isOffDay } from './holidayDuty';

const st = (id: number, name: string): Staff => ({ id, name, role: 'staff', is_active: 1, default_course: String(id) } as Staff);

const hiramoto = st(1, '平本 篤');
const abe = st(18, '阿部 光男');
const ikemiya = st(44, '池宮 秀平');
const all = [hiramoto, abe, ikemiya];

const duty = buildHolidayDuty(
  ['2027-01-09', '2027-01-10', '2027-01-11'],
  [
    { date: '2027-01-09', slot: 'ディス', name: '平本　篤', staff_id: 1 },
    { date: '2027-01-09', slot: '外回り1', name: '阿部　光男', staff_id: 18 },
    { date: '2027-01-09', slot: '外回り2', name: '池宮　秀平', staff_id: 44 },
    { date: '2027-01-09', slot: '外回り3', name: '小林　咲', staff_id: null },
    { date: '2027-01-09', slot: '外回り4', name: 'ドルジ', staff_id: null },
    { date: '2027-01-11', slot: '外回り1', name: '平本　篤', staff_id: 1 },
  ],
);

describe('isOffDay', () => {
  const holidays = new Set(['2027-01-11']);
  it('土日と祝日', () => {
    expect(isOffDay('2027-01-09', holidays)).toBe(true);  // 土
    expect(isOffDay('2027-01-10', holidays)).toBe(true);  // 日
    expect(isOffDay('2027-01-11', holidays)).toBe(true);  // 成人の日
    expect(isOffDay('2027-01-12', holidays)).toBe(false); // 火
  });
});

describe('isCompanionOnlyOnHoliday', () => {
  it('小林・石﨑・中塚・池宮・濱田は同行だけ（異体字・空白もそろえる）', () => {
    expect(isCompanionOnlyOnHoliday('池宮 秀平')).toBe(true);
    expect(isCompanionOnlyOnHoliday('石崎　虹香')).toBe(true);
    expect(isCompanionOnlyOnHoliday('石﨑 虹香')).toBe(true);
    expect(isCompanionOnlyOnHoliday('小林咲')).toBe(true);
    expect(isCompanionOnlyOnHoliday('中塚 良成')).toBe(true);
    expect(isCompanionOnlyOnHoliday('濱田 正貴')).toBe(true);
    expect(isCompanionOnlyOnHoliday('阿部 光男')).toBe(false);
  });
});

describe('applyHolidayDuty', () => {
  it('休日出勤表に載っている日は、外回りの出勤者だけ（ディスの人・同行だけの人は出さない）', () => {
    expect(applyHolidayDuty(all, '2027-01-09', duty, true).map(s => s.id)).toEqual([18]);
  });

  it('休日出勤表に載っている日に出勤者がいなければ、誰も出さない', () => {
    expect(applyHolidayDuty(all, '2027-01-10', duty, true)).toEqual([]);
  });

  it('祝日でも、載っていれば出勤者を出す', () => {
    expect(applyHolidayDuty(all, '2027-01-11', duty, true).map(s => s.id)).toEqual([1]);
  });

  it('土日・祝日で休日出勤表に無い日は、誰も出さない', () => {
    expect(applyHolidayDuty(all, '2027-01-16', duty, true)).toEqual([]);
  });

  it('平日で休日出勤表に無い日は、今までどおり全員', () => {
    expect(applyHolidayDuty(all, '2027-01-12', duty, false)).toEqual(all);
  });

  it('平日でも休日出勤表に載っている日（年末など）は出勤者だけ', () => {
    const d = buildHolidayDuty(['2026-12-30'], [{ date: '2026-12-30', slot: '外回り1', name: '平本　篤', staff_id: 1 }]);
    expect(applyHolidayDuty(all, '2026-12-30', d, false).map(s => s.id)).toEqual([1]);
  });

  it('休日出勤表をまだ読めていない（null）なら、今までどおり全員', () => {
    expect(applyHolidayDuty(all, '2027-01-09', null, true)).toEqual(all);
  });

  it('その拠点で、表示中の範囲に休日出勤表の日が 1 日も無ければ、土日も今までどおり全員（大阪が入れ始める前など）', () => {
    const empty = buildHolidayDuty([], []);
    expect(applyHolidayDuty(all, '2027-01-09', empty, true)).toEqual(all);
  });
});

describe('holidayCompanions', () => {
  it('その日の外回りに入っている同行だけの人の苗字（マスタに無い人も）', () => {
    expect(holidayCompanions(duty, '2027-01-09')).toEqual(['池宮', '小林']);
  });

  it('同行だけの人がいない日・載っていない日は空', () => {
    expect(holidayCompanions(duty, '2027-01-11')).toEqual([]);
    expect(holidayCompanions(duty, '2027-01-16')).toEqual([]);
    expect(holidayCompanions(null, '2027-01-09')).toEqual([]);
  });
});
