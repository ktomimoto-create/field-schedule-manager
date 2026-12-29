// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeSchedule, makeStaff } from '../test/factories';
import type { FeEvent } from '../utils/feEvents';
import { todayJst } from '../utils/timeline/dates';

vi.mock('../supabaseClient', () => ({ supabase: {}, talkScriptSupabase: {} }));
vi.mock('../utils/geocode', () => ({ fetchAddressesByUnit: async () => ({ U1: '見本市1' }), geocodeAddress: async () => null }));
vi.mock('../utils/vehicleDay', async orig => ({ ...(await orig<typeof import('../utils/vehicleDay')>()), useVehicleDay: () => null }));

import { FeActionView } from './FeActionView';

const DATE = todayJst();
const lrt = (over = {}) =>
  makeSchedule({
    id: 'lrt:p1:x:1', source: 'lrt', date: DATE, staff_id: 1, unit_number: 'U3', property_name: '草津の現場', work_type: '工事', sort_order: 9999,
    lrt_detail: { projectId: 'p1', email: 'a@example.com', role: 'assignee', address: '滋賀 〒525-0000 滋賀県草津市3', prefecture: '滋賀県', tasks: [], coWorkers: [] },
    ...over,
  });
const own = makeSchedule({ id: 1, date: DATE, staff_id: 1, unit_number: 'U1', property_name: '見本マンション', sort_order: 0 });
const ev = (kind: FeEvent['kind'], hm: string, schedule_id: number | null = null) =>
  ({ id: hm, staff_id: 1, schedule_id, kind, occurred_at: `${DATE}T${hm}:00+09:00`, work_date: DATE, lat: null, lng: null, accuracy_m: null }) as unknown as FeEvent;
const onOpenLrt = vi.fn();
const onReorder = vi.fn(async () => {});
const show = (schedules: ReturnType<typeof makeSchedule>[], feEvents: FeEvent[] = []) =>
  act(async () => {
    render(<FeActionView schedules={schedules} staff={[makeStaff({ id: 1, name: '見本 一郎' })]} currentStaffId={1} isSandbox={false}
      feEvents={feEvents} feUnavailable={false} onRecorded={() => {}} onUpdateResult={async () => {}} onReorder={onReorder} onOpenLrt={onOpenLrt} />);
  });
const rows = () => [...document.querySelectorAll('.fe-visit')];
const big = () => document.querySelector('.fe-big-btn')!.textContent;

beforeEach(() => { onOpenLrt.mockClear(); onReorder.mockClear(); });
afterEach(cleanup);

it('LRT の工事を今日の一覧に出し、押すと詳細を開く。ナビは LRT の住所で出す', async () => {
  const s = lrt();
  await show([own, s]);
  expect(rows().map(r => r.querySelector('.fe-property')!.textContent)).toEqual(['見本マンション', 'LRT草津の現場']);
  expect(document.querySelector('.fe-progress')!.textContent).toBe('0/2');
  const row = rows()[1];
  // 出発・到着・完了は記録できないので、時刻の欄は出さない
  expect(row.querySelector('.fe-visit-times')).toBeNull();
  expect(decodeURIComponent(row.querySelector<HTMLAnchorElement>('a.fe-nav')!.href)).toContain('滋賀県草津市3');
  fireEvent.click(screen.getByRole('button', { name: /草津の現場/ }));
  expect(onOpenLrt).toHaveBeenCalledWith(s);
});

it('大きいボタンは LRT の工事を飛ばす（出発・到着は記録できないため）', async () => {
  await show([lrt({ sort_order: 0 }), { ...own, sort_order: 1 }], [ev('shift_start', '08:00')]);
  expect(document.querySelector('.fe-next .fe-property')!.textContent).toBe('見本マンション');
  expect(big()).toBe('出発する');
});

it('LRT の工事しか残っていなければ、勤務終了を出す。「すべて終わりました」とは書かない', async () => {
  await show([lrt()], [ev('shift_start', '08:00')]);
  expect(big()).toBe('勤務を終了する');
  expect(document.querySelector('.fe-next')!.textContent).toContain('残りは LRT の工事だけです');
  expect(document.querySelector('.fe-next')!.textContent).not.toContain('すべて終わりました');
});

it('LRT の工事が全部終わっていれば、今までどおり「すべて終わりました」', async () => {
  await show([lrt({ result: '完了' })], [ev('shift_start', '08:00')]);
  expect(document.querySelector('.fe-next')!.textContent).toContain('すべて終わりました');
});

it('LRT の工事も、ほかの訪問と順番を入れ替えられる', async () => {
  await show([own, lrt()]);
  await act(async () => void fireEvent.click(rows()[1].querySelector('button[aria-label="1 つ前にする"]')!));
  expect(onReorder).toHaveBeenCalledWith([{ id: 'lrt:p1:x:1', sort_order: 0 }, { id: 1, sort_order: 1 }]);
});
