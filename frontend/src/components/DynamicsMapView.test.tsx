// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { forwardRef, useImperativeHandle } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeSchedule, makeStaff } from '../test/factories';
import type { Schedule, Staff } from '../types';
import { todayJst } from '../utils/timeline/dates';

const { fit, POS } = vi.hoisted(() => ({
  fit: vi.fn<(points: { lat: number; lng: number }[], maxZoom?: number) => boolean>(() => true),
  POS: { 見本市1: { lat: 35.1, lng: 139.1 }, 例田市2: { lat: 35.2, lng: 139.2 }, 滋賀県草津市3: { lat: 35.0, lng: 135.9 } } as Record<string, { lat: number; lng: number }>,
}));
vi.mock('./MapCanvas', () => ({
  MapCanvas: forwardRef((_: unknown, ref) => {
    useImperativeHandle(ref, () => ({ fit, view: () => {} }));
    return null;
  }),
}));
vi.mock('../supabaseClient', () => ({ supabase: {}, talkScriptSupabase: {} }));
vi.mock('../utils/geocode', () => ({
  fetchAddressesByUnit: async () => ({ U1: '見本市1', U2: '例田市2' }),
  geocodeAddress: async (a: string) => POS[a] ?? null,
  lookupAddress: async (a: string) => POS[a] ?? null,
  reverseGeocode: async () => null,
}));
vi.mock('../utils/weather', async orig => ({ ...(await orig<typeof import('../utils/weather')>()), useWeather: () => ({ frames: [], typhoons: [], warnings: [] }) }));
vi.mock('../utils/feEvents', async orig => ({ ...(await orig<typeof import('../utils/feEvents')>()), listPositionTrail: async () => [] }));
vi.mock('../utils/vehicleDay', async orig => ({ ...(await orig<typeof import('../utils/vehicleDay')>()), useVehicleDay: () => null }));

import { DynamicsMapView } from './DynamicsMapView';

const DATE = todayJst();
const staff = [makeStaff({ id: 1, name: '見本 一郎' }), makeStaff({ id: 2, name: '例田 二郎', default_course: '2' })];
const schedules = [
  makeSchedule({ id: 1, date: DATE, staff_id: 1, unit_number: 'U1', property_name: '見本マンション' }),
  makeSchedule({ id: 2, date: DATE, staff_id: 2, unit_number: 'U2', property_name: '例レジデンス' }),
];
const head = () => screen.getAllByRole('button').find(b => b.className === 'board-column-header' && b.textContent?.includes('見本'))!;
const column = () => head().closest('.staff-board-column')!;
const press = () => act(async () => void fireEvent.click(head()));

const show = (rows: Schedule[], people: Staff[]) =>
  act(async () => {
    render(<DynamicsMapView schedules={rows} staff={people} feEvents={[]} isSandbox={false} currentUserRole="developer" currentStaffId={null}
      onOpenEditModal={() => {}} onUpdateResult={async () => {}} onReorder={async () => {}} />);
  });
beforeEach(() => {
  localStorage.clear();
  fit.mockClear();
});
afterEach(cleanup);

it('選んだ人をもう一度押すと、選択を外して全員の広さに戻す', async () => {
  await show(schedules, staff);
  await press();
  expect(column().className).toContain('is-selected');
  expect(document.querySelector('.dm-card')).not.toBeNull();
  expect(fit.mock.lastCall?.[0]).toEqual([POS['見本市1']]);
  await press();
  expect(column().className).not.toContain('is-selected');
  expect(document.querySelector('.dm-card')).toBeNull();
  expect(fit.mock.lastCall?.[0]).toEqual([POS['見本市1'], POS['例田市2']]);
  await press();
  expect(column().className).toContain('is-selected');
});

it('外すときは、その人の予定の開け閉めを変えない', async () => {
  await show(schedules, staff);
  await press();
  await press();
  expect(column().className).not.toContain('is-collapsed');
  await press();
  await act(async () => void fireEvent.click(column().querySelector('.board-collapse-btn')!));
  expect(column().className).toContain('is-collapsed');
  await press();
  expect(column().className).toContain('is-collapsed');
  expect(column().className).not.toContain('is-selected');
});

it('LRT から来た予定も、一覧と地図に出す。物件マスタに無い物件は、LRT の住所で場所を決める', async () => {
  const lrt = makeSchedule({
    id: 'lrt:p1:x:3', source: 'lrt', date: DATE, staff_id: 3, unit_number: 'U3', property_name: '草津の現場', work_type: '工事',
    lrt_detail: { projectId: 'p1', email: 'c@example.com', role: 'assignee', address: '滋賀 〒525-0000 滋賀県草津市3', prefecture: '滋賀県', tasks: [], coWorkers: [] },
  });
  await show([...schedules, lrt], [...staff, makeStaff({ id: 3, name: '仮谷 三郎', default_course: '3' })]);
  const row = screen.getAllByRole('button').find(b => b.className === 'board-column-header' && b.textContent?.includes('仮谷'))!;
  const col = row.closest('.staff-board-column')!;
  expect(col.textContent).toContain('草津の現場');
  // 結果は LRT で直すので、ここでは選べない
  expect(col.querySelector('.lrt-badge')).not.toBeNull();
  expect(col.querySelector('.select-result')).toBeNull();
  await act(async () => void fireEvent.click(row));
  expect(fit.mock.lastCall?.[0]).toEqual([POS['滋賀県草津市3']]);
});
