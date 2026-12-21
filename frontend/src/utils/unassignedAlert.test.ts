import { describe, expect, it } from 'vitest';
import { formatElapsed, unassignedMinutes } from './unassignedAlert';
import type { Schedule } from '../types';

type Row = Pick<Schedule, 'division' | 'staff_id' | 'staff_name' | 'status' | 'result' | 'created_at' | 'date'>;
const base: Row = {
  division: 'FTS',
  staff_id: null,
  staff_name: undefined,
  status: 'confirmed',
  result: null,
  created_at: '2026-12-21T02:00:00+00:00',
  date: '2026-12-21',
};
const at = (iso: string) => Date.parse(iso);

describe('unassignedMinutes', () => {
  it('FTS で担当が空のまま 10 分たったら分を返す', () => {
    expect(unassignedMinutes(base, at('2026-12-21T02:09:59+00:00'), '2026-12-21')).toBeNull();
    expect(unassignedMinutes(base, at('2026-12-21T02:10:00+00:00'), '2026-12-21')).toBe(10);
    expect(unassignedMinutes(base, at('2026-12-21T03:05:00+00:00'), '2026-12-21')).toBe(65);
  });
  it('委託・担当あり・名前だけあり・キャンセル・結果ありは対象外', () => {
    const now = at('2026-12-21T04:00:00+00:00');
    expect(unassignedMinutes({ ...base, division: '委託' }, now, '2026-12-21')).toBeNull();
    expect(unassignedMinutes({ ...base, staff_id: 3 }, now, '2026-12-21')).toBeNull();
    expect(unassignedMinutes({ ...base, staff_name: 'ALSOK大阪' }, now, '2026-12-21')).toBeNull();
    expect(unassignedMinutes({ ...base, status: 'cancelled' }, now, '2026-12-21')).toBeNull();
    expect(unassignedMinutes({ ...base, result: '完了' }, now, '2026-12-21')).toBeNull();
  });
  it('過ぎた日の予定は対象外、先の日は対象', () => {
    const now = at('2026-12-21T04:00:00+00:00');
    expect(unassignedMinutes({ ...base, date: '2026-12-20' }, now, '2026-12-21')).toBeNull();
    expect(unassignedMinutes({ ...base, date: '2026-12-22' }, now, '2026-12-21')).toBe(120);
  });
});

describe('formatElapsed', () => {
  it('分・時間分・3 時間からは時間だけ', () => {
    expect(formatElapsed(12)).toBe('12分');
    expect(formatElapsed(65)).toBe('1時間5分');
    expect(formatElapsed(120)).toBe('2時間');
    expect(formatElapsed(200)).toBe('3時間');
  });
});
