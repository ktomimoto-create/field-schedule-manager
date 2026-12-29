// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { forwardRef, useImperativeHandle } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeSchedule, makeStaff } from '../test/factories';
import { todayJst } from '../utils/timeline/dates';

const { fit, POS } = vi.hoisted(() => ({
  fit: vi.fn<(points: { lat: number; lng: number }[], maxZoom?: number) => boolean>(() => true),
  POS: { 見本市1: { lat: 35.1, lng: 139.1 }, 例田市2: { lat: 35.2, lng: 139.2 } } as Record<string, { lat: number; lng: number }>,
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

beforeEach(async () => {
  localStorage.clear();
  fit.mockClear();
  await act(async () => {
    render(<DynamicsMapView schedules={schedules} staff={staff} feEvents={[]} isSandbox={false} currentUserRole="developer" currentStaffId={null}
      onOpenEditModal={() => {}} onUpdateResult={async () => {}} onReorder={async () => {}} />);
  });
});
afterEach(cleanup);

it('選んだ人をもう一度押すと、選択を外して全員の広さに戻す', async () => {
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
