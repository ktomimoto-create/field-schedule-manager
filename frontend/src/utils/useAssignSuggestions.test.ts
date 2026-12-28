// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeSchedule, makeStaff } from '../test/factories';
import type { DayPlanContext } from './dayPlan';

const POS = { home: { lat: 35.694, lng: 139.778 }, nakano: { lat: 35.7074, lng: 139.6638 }, mitaka: { lat: 35.6836, lng: 139.5596 } };
const state = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock('./dayPlan', async orig => ({ ...(await orig<typeof import('./dayPlan')>()), useDayPlanContext: () => state.ctx }));
vi.mock('./geocode', () => ({ fetchAddressesByUnit: vi.fn(async () => ({})), geocodeAddress: vi.fn(async () => POS.mitaka) }));
vi.mock('./holidayDuty', async orig => ({ ...(await orig<typeof import('./holidayDuty')>()), fetchHolidayDuty: vi.fn(async () => null) }));
import { useAssignSuggestions } from './useAssignSuggestions';

const DATE = '2099-06-10';
const A = makeStaff({ id: 1, name: '見本 一郎', employee_code: '000001' });
const B = makeStaff({ id: 2, name: '例田 二郎', employee_code: '000002' });
const visit = (id: number, unit: string, staff_id: number) => makeSchedule({ id, unit_number: unit, property_name: `物件${unit}`, date: DATE, staff_id, sort_order: id });
const input = {
  staff: [A, B],
  schedules: [visit(1, 'N1', 1), visit(2, 'M1', 2)],
  target: makeSchedule({ id: 'new', unit_number: 'T1', property_name: '足す物件', date: DATE, staff_id: null }),
  address: '見本市1-1',
  branch: 'tokyo' as const,
  feEvents: [],
};
const ctx = (over: Partial<DayPlanContext>): DayPlanContext => ({
  date: DATE, feEvents: [], sitePos: {}, homeBase: () => POS.home, reservations: null, knownSurnames: [], branchPos: () => POS.home, ...over,
});
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const names = (r: { list: { member: { name: string } }[] }) => r.list.map(s => s.member.name).sort();

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('useAssignSuggestions（住所をまだ調べている間）', () => {
  it('10 秒たっても、場所が分からない予定のある人は出さない。分かったら足す', async () => {
    state.ctx = ctx({ sitePos: { N1: POS.nakano } });
    const { result, rerender } = renderHook(() => useAssignSuggestions(input));
    await wait(1_000);
    expect(result.current).toMatchObject({ loading: true, list: [] });
    await wait(10_000);
    expect(result.current).toMatchObject({ loading: false, pending: true });
    expect(names(result.current)).not.toContain('例田 二郎');
    expect(names(result.current)).toContain('見本 一郎');
    state.ctx = ctx({ sitePos: { N1: POS.nakano, M1: POS.mitaka } });
    rerender();
    expect(result.current.pending).toBe(false);
    expect(names(result.current)).toEqual(['例田 二郎', '見本 一郎'].sort());
  });

  it('1 分たっても調べられない人がいれば、待つのをやめて知らせる', async () => {
    state.ctx = ctx({ sitePos: { N1: POS.nakano } });
    const { result } = renderHook(() => useAssignSuggestions(input));
    await wait(61_000);
    expect(result.current).toMatchObject({ loading: false, pending: false, missing: true });
    expect(names(result.current)).not.toContain('例田 二郎');
  });

  it('出る場所が分からなければ、だれも出さない', async () => {
    state.ctx = ctx({ sitePos: { N1: POS.nakano, M1: POS.mitaka }, homeBase: () => null });
    const { result } = renderHook(() => useAssignSuggestions(input));
    await wait(11_000);
    expect(result.current).toMatchObject({ loading: false, noPlace: true, list: [] });
  });
});
