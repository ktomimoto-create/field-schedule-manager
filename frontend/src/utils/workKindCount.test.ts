import { describe, expect, it } from 'vitest';
import type { Schedule } from '../types';
import { countWorkKinds } from './workKindCount';

const sc = (o: Partial<Record<keyof Schedule, unknown>>) =>
  ({ id: 1, date: '2026-12-28', work_type: '障害', status: 'confirmed', result: null, notes: null, ...o }) as unknown as Schedule;

describe('countWorkKinds', () => {
  it('障害・2次を障害、工事・設置を工事に数え、依頼者承認済は障害に含めず別に数える。ほかの種別は数えない', () => {
    expect(countWorkKinds(['障害', '2次', '依頼者承認済', '工事', '設置', '定期', '引取り', '休暇', null].map(work_type => sc({ work_type }))))
      .toEqual({ trouble: 2, approved: 1, construction: 2 });
  });
  it('キャンセルと同行の行は数えない', () => {
    expect(countWorkKinds([sc({ status: 'cancelled' }), sc({ result: 'キャンセル' }), sc({ notes: '[__parent_id:5]' }), sc({})]))
      .toEqual({ trouble: 1, approved: 0, construction: 0 });
  });
  it('LRT の同じ日の同じ案件は、何人いても 1 件', () => {
    const lrt = (id: string) => sc({ id, work_type: '工事', source: 'lrt' });
    expect(countWorkKinds([lrt('lrt:A:2026-12-28:1'), lrt('lrt:A:2026-12-28:2'), lrt('lrt:A:2026-12-29:1'), lrt('lrt:B:2026-12-28:1')]))
      .toEqual({ trouble: 0, approved: 0, construction: 3 });
  });
});
