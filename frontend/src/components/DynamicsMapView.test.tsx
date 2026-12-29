// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { forwardRef, useImperativeHandle } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeSchedule, makeStaff } from '../test/factories';
import type { Schedule, Staff } from '../types';
import { todayJst } from '../utils/timeline/dates';

const { fit, POS, trail } = vi.hoisted(() => ({
  trail: vi.fn(async (): Promise<unknown[]> => []),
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
vi.mock('../utils/feEvents', async orig => ({ ...(await orig<typeof import('../utils/feEvents')>()), listPositionTrail: trail }));
vi.mock('../utils/vehicleDay', async orig => ({ ...(await orig<typeof import('../utils/vehicleDay')>()), useVehicleDay: () => null }));

import { DynamicsMapView } from './DynamicsMapView';

const DATE = todayJst();
const staff = [makeStaff({ id: 1, name: '見本 一郎', employee_code: '000001' }), makeStaff({ id: 2, name: '例田 二郎', default_course: '2', employee_code: '000002' })];
const schedules = [
  makeSchedule({ id: 1, date: DATE, staff_id: 1, unit_number: 'U1', property_name: '見本マンション' }),
  makeSchedule({ id: 2, date: DATE, staff_id: 2, unit_number: 'U2', property_name: '例レジデンス' }),
];
const head = () => screen.getAllByRole('button').find(b => b.className === 'board-column-header' && b.textContent?.includes('見本'))!;
const column = () => head().closest('.staff-board-column')!;
const press = () => act(async () => void fireEvent.click(head()));

const show = (rows: Schedule[], people: Staff[], extra: Partial<React.ComponentProps<typeof DynamicsMapView>> = {}) =>
  act(async () => {
    render(<DynamicsMapView schedules={rows} staff={people} feEvents={[]} isSandbox={false} currentUserRole="developer" currentStaffId={null}
      onOpenEditModal={() => {}} onUpdateResult={async () => {}} onReorder={async () => {}} {...extra} />);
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
  await show([...schedules, lrt], [...staff, makeStaff({ id: 3, name: '仮谷 三郎', default_course: '3', employee_code: '000003' })]);
  const row = screen.getAllByRole('button').find(b => b.className === 'board-column-header' && b.textContent?.includes('仮谷'))!;
  const col = row.closest('.staff-board-column')!;
  expect(col.textContent).toContain('草津の現場');
  // 結果は LRT で直すので、ここでは選べない
  expect(col.querySelector('.lrt-badge')).not.toBeNull();
  expect(col.querySelector('.select-result')).toBeNull();
  await act(async () => void fireEvent.click(row));
  expect(fit.mock.lastCall?.[0]).toEqual([POS['滋賀県草津市3']]);
});

it('近くにいるのに到着が押されていない、の案内は、到着を記録できない LRT の工事には出さない', async () => {
  const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const spot = POS['見本市1'];
  trail.mockResolvedValue([{ ...spot, recorded_at: at(25) }, { ...spot, recorded_at: at(12) }]);
  const extra = {
    feEvents: [{ id: 1, staff_id: 1, schedule_id: null, kind: 'shift_start', occurred_at: at(60), work_date: DATE, lat: null, lng: null, accuracy_m: null }],
    fePositions: [{ staff_id: 1, ...spot, accuracy_m: 10, recorded_at: at(1) }],
  } as unknown as Partial<React.ComponentProps<typeof DynamicsMapView>>;
  const settle = () => act(async () => void (await new Promise(r => setTimeout(r, 50))));
  await show([schedules[0]], staff, extra);
  await settle();
  expect(document.body.innerHTML).toContain('到着が押されていない');
  cleanup();
  await show([{ ...schedules[0], id: 'lrt:p1:x:1', source: 'lrt' }], staff, extra);
  await settle();
  expect(document.body.innerHTML).toContain('見本マンション');
  expect(document.body.innerHTML).not.toContain('到着が押されていない');
});

it('委託は、はじめは出さない。「委託」を押すと会社ごとに一覧へ出し、もう一度押すと消す', async () => {
  const consign = makeSchedule({ id: 9, date: DATE, staff_id: null, staff_name: '見本警備大阪', division: '委託', unit_number: 'U2', property_name: '委託の現場' });
  const onOpenEditModal = vi.fn();
  await show([schedules[0], consign], staff, { onOpenEditModal });
  const row = () => screen.queryAllByRole('button').find(b => b.className === 'board-column-header' && b.textContent?.includes('見本警備大阪'));
  const toggle = () => act(async () => void fireEvent.click(screen.getByRole('button', { name: '委託の予定も出す' })));
  expect(row()).toBeUndefined();
  // 最初の広さは社員の予定だけで決まる
  expect(fit.mock.lastCall?.[0]).toEqual([POS['見本市1']]);

  await toggle();
  const col = row()!.closest('.staff-board-column')!;
  expect(col.className).toContain('is-collapsed');
  expect(col.textContent).toContain('委託');
  // 押したら、委託も入る広さにする（画面の外にあって、何も出ないように見えないように）
  expect(fit.mock.lastCall?.[0]).toEqual([POS['見本市1'], POS['例田市2']]);

  // 押すとその会社の訪問先へ寄り、予定が開く
  await act(async () => void fireEvent.click(row()!));
  expect(fit.mock.lastCall?.[0]).toEqual([POS['例田市2']]);
  expect(col.textContent).toContain('委託の現場');
  expect(document.querySelector('.dm-card')?.textContent).toContain('見本警備大阪');
  // 予定を押すと、担当の番号を付け替える前の、元の予定で開く
  await act(async () => void fireEvent.click(col.querySelector('.card-main-info')!));
  expect(onOpenEditModal).toHaveBeenCalledWith(consign);

  await toggle();
  expect(fit.mock.lastCall?.[0]).toEqual([POS['見本市1']]);
  expect(row()).toBeUndefined();
  expect(document.querySelector('.dm-card')).toBeNull();
});

it('社員を選んで見ている間に「委託」を押しても、地図は動かさない', async () => {
  await show([schedules[0], makeSchedule({ id: 9, date: DATE, staff_id: null, staff_name: '見本警備大阪', division: '委託', unit_number: 'U2' })], staff);
  await press();
  const n = fit.mock.calls.length;
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: '委託の予定も出す' })));
  expect(document.body.textContent).toContain('見本警備大阪');
  expect(fit.mock.calls.length).toBe(n);
});

it('名簿の委託の人も、「委託」を押したときだけ、勤務の状態の付いた行で出す', async () => {
  const roster = [staff[0], makeStaff({ id: 90, name: 'FE見本田', default_course: '90', employee_code: '' })];
  const extra = {
    feEvents: [{ id: 1, staff_id: 90, schedule_id: null, kind: 'shift_start', occurred_at: new Date().toISOString(), work_date: DATE, lat: null, lng: null, accuracy_m: null }],
  } as unknown as Partial<React.ComponentProps<typeof DynamicsMapView>>;
  await show([schedules[0], makeSchedule({ id: 9, date: DATE, staff_id: 90, staff_name: 'FE見本田', unit_number: 'U2', property_name: '委託の現場' })], roster, extra);
  const row = () => screen.queryAllByRole('button').find(b => b.className === 'board-column-header' && b.textContent?.includes('見本田'));
  const toggle = () => screen.getByRole('button', { name: '委託の予定も出す' });
  // 出勤などの記録だけがあっても、はじめは出さない。最初の広さにも入れない
  expect(row()).toBeUndefined();
  expect(document.body.textContent).not.toContain('委託の現場');
  expect(fit.mock.lastCall?.[0]).toEqual([POS['見本市1']]);
  expect(toggle().title).toContain('1件');

  await act(async () => void fireEvent.click(toggle()));
  expect(row()!.textContent).toContain('委託');
  expect(row()!.querySelector('.dm-head-dot')).not.toBeNull();
  expect(fit.mock.lastCall?.[0]).toEqual([POS['見本市1'], POS['例田市2']]);
  await act(async () => void fireEvent.click(row()!));
  expect(document.querySelector('.dm-card')).not.toBeNull();

  // 選んだまま隠すと、選択も外れて社員の広さに戻る
  await act(async () => void fireEvent.click(toggle()));
  expect(row()).toBeUndefined();
  expect(document.querySelector('.dm-card')).toBeNull();
  expect(fit.mock.lastCall?.[0]).toEqual([POS['見本市1']]);
});

it('スマホの「…」は地図の枠の外に出し、訪問先のピンをその場で切り替えられる', async () => {
  await show(schedules, staff, { compact: true });
  const open = () => act(async () => void fireEvent.click(screen.getByLabelText('地図の設定')));
  await open();
  // 枠（.dm-map-wrap）の中に置くと、iPhone では枠で切れて下の項目に届かない
  const sheet = document.querySelector('.dm-more')!;
  expect(sheet).not.toBeNull();
  expect(sheet.closest('.dm-map-wrap')).toBeNull();
  const pins = () => [...document.querySelectorAll<HTMLButtonElement>('.dm-more [aria-label="訪問先のピン"] button')];
  expect(pins().map(b => b.textContent)).toEqual(['すべて', '未完了', '完了']);
  await act(async () => void fireEvent.click(pins()[1]));
  expect(document.querySelector('.dm-more')).toBeNull();
  await open();
  expect(pins().map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
  await act(async () => void fireEvent.click(document.querySelector('.m-scrim')!));
  expect(document.querySelector('.dm-more')).toBeNull();
});

it('日を変えたら、その日の訪問先の場所を調べ終わってから、全部入る広さに合わせる', async () => {
  const next = '2030-01-08';
  const rows = [schedules[0], makeSchedule({ ...schedules[0], id: 11, date: next }), makeSchedule({ ...schedules[1], id: 12, date: next })];
  const view = (date: string) => (
    <DynamicsMapView schedules={rows} staff={staff} feEvents={[]} isSandbox={false} currentUserRole="developer" currentStaffId={null} date={date}
      onOpenEditModal={() => {}} onUpdateResult={async () => {}} onReorder={async () => {}} />
  );
  let rerender!: (ui: React.ReactElement) => void;
  await act(async () => void ({ rerender } = render(view(DATE))));
  expect(fit.mock.calls.map(x => x[0])).toEqual([[POS['見本市1']]]);
  fit.mockClear();
  // もう場所を知っている 1 件だけで合わせて、終わりにしない
  await act(async () => rerender(view(next)));
  expect(fit.mock.calls.map(x => x[0])).toEqual([[POS['見本市1'], POS['例田市2']]]);
});

it('訪問先が無い日は、待たずに FE の位置に合わせる', async () => {
  const next = '2030-01-08';
  const at = { lat: 35.5, lng: 139.5 };
  const feEvents = [{ id: 1, staff_id: 1, schedule_id: null, kind: 'shift_start', occurred_at: `${next}T00:00:00Z`, work_date: next, ...at, accuracy_m: null }] as unknown as React.ComponentProps<typeof DynamicsMapView>['feEvents'];
  const view = (date: string) => (
    <DynamicsMapView schedules={[schedules[0]]} staff={staff} feEvents={feEvents} isSandbox={false} currentUserRole="developer" currentStaffId={null} date={date}
      onOpenEditModal={() => {}} onUpdateResult={async () => {}} onReorder={async () => {}} />
  );
  let rerender!: (ui: React.ReactElement) => void;
  await act(async () => void ({ rerender } = render(view(DATE))));
  fit.mockClear();
  await act(async () => rerender(view(next)));
  expect(fit.mock.lastCall?.[0]).toEqual([at]);
});
