import { describe, expect, it } from 'vitest';
import { dayCloseState, findDayClose, scheduleDayClose, type DayClose } from './dayClose';

const closes: DayClose[] = [
  { work_date: '2026-12-17', branch: 'tokyo', closed_by: '上田', closed_at: '2026-12-17T09:00:00Z' },
  { work_date: '2026-12-17', branch: 'osaka', closed_by: '黒川', closed_at: '2026-12-17T09:30:00Z' },
  { work_date: '2026-12-16', branch: 'tokyo', closed_by: '上田', closed_at: '2026-12-16T09:00:00Z' },
];

describe('予定完了確定', () => {
  it('日と拠点の両方が合うときだけ確定済み', () => {
    expect(findDayClose(closes, '2026-12-16', 'tokyo')?.closed_by).toBe('上田');
    expect(findDayClose(closes, '2026-12-16', 'osaka')).toBeNull();
    expect(findDayClose(closes, '2026-12-18', 'tokyo')).toBeNull();
    expect(findDayClose(closes, null, 'tokyo')).toBeNull();
  });

  it('予定の拠点は branch 列か備考の印で決める', () => {
    expect(scheduleDayClose(closes, { date: '2026-12-16', branch: undefined, notes: '' })).not.toBeNull();
    expect(scheduleDayClose(closes, { date: '2026-12-16', branch: undefined, notes: 'x [__branch:osaka__]' })).toBeNull();
    expect(scheduleDayClose(closes, { date: '2026-12-17', branch: 'osaka', notes: '' })?.closed_by).toBe('黒川');
  });

  it('月のカレンダーの状態: 確定・未確定・予定なし・先の日', () => {
    const today = '2026-12-18';
    expect(dayCloseState(closes, '2026-12-17', 'tokyo', today, true)).toBe('closed');
    expect(dayCloseState(closes, '2026-12-18', 'tokyo', today, true)).toBe('open');
    expect(dayCloseState(closes, '2026-12-15', 'osaka', today, false)).toBe('none');
    expect(dayCloseState(closes, '2026-12-19', 'tokyo', today, true)).toBe('future');
  });
});
