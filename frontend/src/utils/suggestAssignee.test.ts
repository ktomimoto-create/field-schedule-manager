import { describe, expect, it } from 'vitest';
import { makeSchedule, makeStaff } from '../test/factories';
import type { Schedule } from '../types';
import type { DayPlanContext } from './dayPlan';
import { assignCandidates, suggestAssignees, suggestForPerson } from './suggestAssignee';

const DATE = '2026-12-29';
// 拠点（岩本町）・中野・新宿・三鷹・横浜・大阪あたり
const POS = {
  home: { lat: 35.694, lng: 139.778 },
  nakano: { lat: 35.7074, lng: 139.6638 },
  shinjuku: { lat: 35.6938, lng: 139.7034 },
  mitaka: { lat: 35.6836, lng: 139.5596 },
  yokohama: { lat: 35.4437, lng: 139.638 },
  osaka: { lat: 34.6863, lng: 135.52 },
};
const ctx = (over: Partial<DayPlanContext> = {}): DayPlanContext => ({
  date: DATE,
  feEvents: [],
  sitePos: { N1: POS.nakano, S1: POS.shinjuku, M1: POS.mitaka, Y1: POS.yokohama },
  homeBase: () => POS.home,
  reservations: null,
  knownSurnames: [],
  branchPos: id => (id === 'osaka' ? POS.osaka : POS.home),
  ...over,
});
let seq = 0;
const visit = (unit: string, over: Partial<Schedule> = {}): Schedule =>
  makeSchedule({ id: ++seq, unit_number: unit, property_name: `物件${unit}`, date: DATE, sort_order: seq, ...over });
const target = (over: Partial<Schedule> = {}) => makeSchedule({ id: 'new', unit_number: 'T1', property_name: '足す物件', date: DATE, staff_id: null, ...over });
const A = makeStaff({ id: 1, name: '見本 一郎', employee_code: '000001' });
const B = makeStaff({ id: 2, name: '例田 二郎', employee_code: '000002' });
const C = makeStaff({ id: 3, name: '仮谷 三郎', employee_code: '000003' });

describe('assignCandidates', () => {
  it('休みの人・無効の人・委託の人は候補にしない', () => {
    const off = makeSchedule({ id: 90, staff_id: 2, work_type: '休暇', property_name: '公休' });
    const { candidates, onLeave } = assignCandidates(
      [A, B, { ...C, is_active: 0 }, makeStaff({ id: 4, name: '委託 四郎' }), makeStaff({ id: 5, name: '委託 五郎', employee_code: '9', default_course: '91' })],
      [off],
    );
    expect(candidates.map(c => c.member.id)).toEqual([1]);
    expect(onLeave.map(m => m.id)).toEqual([2]);
  });

  it('同行者として入っている予定も、その人の予定に数える（自分の予定表にもあれば 1 つ）', () => {
    const parent = visit('N1', { staff_id: 1, co_worker: '例田' });
    expect(assignCandidates([A, B], [parent]).candidates[1].items).toEqual([parent]);
    const child = visit('N1', { staff_id: 2 });
    expect(assignCandidates([A, B], [parent, child]).candidates[1].items).toEqual([child]);
  });

  it('休日出勤表で絞ったら、その人たちと、もう予定のある人だけ', () => {
    const { candidates } = assignCandidates([A, B, C], [visit('N1', { staff_id: 3 })], [A]);
    expect(candidates.map(c => c.member.id)).toEqual([1, 3]);
  });

  it('キャンセルの予定は数えない', () => {
    const { candidates } = assignCandidates([A], [visit('N1', { staff_id: 1, result: 'キャンセル' })]);
    expect(candidates[0].items).toEqual([]);
  });
});

describe('suggestAssignees', () => {
  it('近くを回っている人を、遠い人・予定の無い人より先に出す', () => {
    const near = { member: A, items: [visit('S1')] };
    const far = { member: B, items: [visit('Y1')] };
    const free = { member: C, items: [] };
    const out = suggestAssignees([far, free, near], target(), POS.nakano, ctx());
    expect(out[0].member.id).toBe(1);
    expect(out[0].addMove).toBeLessThan(out[1].addMove);
    expect(out.map(s => s.problem)).toEqual([null, null, null]);
  });

  it('途中に入れたほうが移動が短ければ、途中に入れる', () => {
    // 岩本町 → 新宿 → 三鷹 の間にある中野は 2 件目
    const s = suggestForPerson({ member: A, items: [visit('S1'), visit('M1')] }, target(), POS.nakano, ctx())!;
    expect(s.order).toBe(2);
    expect(s.prev?.unit_number).toBe('S1');
  });

  it('同じ物件の予定がある人は、移動が増えない', () => {
    const s = suggestForPerson({ member: A, items: [visit('N1'), visit('M1')] }, target(), POS.nakano, ctx())!;
    expect(s.sameSite).toBe(true);
    expect(s.addMove).toBe(0);
  });

  it('時間指定に間に合わない人は後ろにする', () => {
    const busy = { member: A, items: [visit('N1', { target_time: '10:00', time_limit: '120' })] };
    const free = { member: B, items: [] };
    const out = suggestAssignees([busy, free], target({ target_time: '11:00' }), POS.shinjuku, ctx());
    expect(out.map(s => [s.member.id, s.problem])).toEqual([[2, null], [1, 'late']]);
  });

  it('18:00 を過ぎる人は、移動が短くても、収まる人の後ろにする', () => {
    const full = { member: A, items: ['N1', 'S1', 'M1', 'Y1'].map(u => visit(u, { time_limit: '120' })) };
    const free = { member: B, items: [] };
    const out = suggestAssignees([full, free], target(), POS.nakano, ctx());
    expect(out.map(s => [s.member.id, s.problem])).toEqual([[2, null], [1, 'over']]);
  });

  it('予定の無い東京の人は、大阪の予定でも東京から出る', () => {
    const s = suggestForPerson({ member: A, items: [] }, target({ prefecture: '大阪府', area: '大阪市' }), POS.osaka, ctx({ prefOf: () => '大阪府' }))!;
    expect(s.addMove).toBeGreaterThan(300);
  });
});

describe('今日の予定（今より前には入れない）', () => {
  const now = 14 * 60;
  it('予定の無い人は、今から動く', () => {
    const s = suggestForPerson({ member: A, items: [] }, target(), POS.nakano, ctx(), now)!;
    expect(s.start).toBe(now + s.addMove);
  });

  it('終わった訪問の続きに入れ、昼休憩をもう一度は入れない', () => {
    const items = [visit('S1', { result: '完了', completed_at: '13:30' }), visit('M1')];
    const s = suggestForPerson({ member: A, items }, target(), POS.nakano, ctx(), now)!;
    expect(s.start).toBeGreaterThanOrEqual(now);
    expect(s.dayEnd).toBeLessThan(17 * 60 + 30);
    expect(s.order).toBeGreaterThan(1);
  });

  it('遅れている人は、残りの訪問を今からに直して数える', () => {
    const items = [visit('S1'), visit('M1')];
    const s = suggestForPerson({ member: A, items }, target(), POS.nakano, ctx(), now)!;
    expect(s.start).toBeGreaterThanOrEqual(now);
    expect(s.dayEnd).toBeGreaterThan(now + 120);
  });

  it('午後の時刻指定しか無い人は、その前の空きに入れられる', () => {
    const items = [visit('M1', { target_time: '16:00' })];
    const s = suggestForPerson({ member: A, items }, target(), POS.nakano, ctx(), 10 * 60)!;
    expect(s.order).toBe(1);
    expect(s.start).toBeGreaterThanOrEqual(10 * 60);
    expect(s.end).toBeLessThan(16 * 60);
  });
});
