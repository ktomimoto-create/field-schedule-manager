import { describe, expect, it } from 'vitest';
import { dayCloseDateLabel, isDayClosePastDue, nextBusinessDay, overdueDayCloses } from './dayCloseReminder';
import type { DayClose } from './dayClose';

const s = (date: string, osaka = false, status: string | null = null) => ({
  date,
  status,
  branch: null,
  notes: osaka ? '[__branch:osaka__]' : null,
}) as never;

describe('nextBusinessDay', () => {
  it('平日の次の日', () => expect(nextBusinessDay('2026-12-22')).toBe('2026-12-23'));
  it('金・土・日は月曜', () => {
    expect(nextBusinessDay('2026-12-18')).toBe('2026-12-21');
    expect(nextBusinessDay('2026-12-19')).toBe('2026-12-21');
    expect(nextBusinessDay('2026-12-20')).toBe('2026-12-21');
  });
  it('祝日を飛ばす（2027-01-11 成人の日）', () => expect(nextBusinessDay('2027-01-08')).toBe('2027-01-12'));
});

describe('isDayClosePastDue', () => {
  it('翌営業日の 10:00 から', () => {
    expect(isDayClosePastDue('2026-12-21', '2026-12-22', '09:59')).toBe(false);
    expect(isDayClosePastDue('2026-12-21', '2026-12-22', '10:00')).toBe(true);
  });
  it('金曜の分は月曜の 10:00 まで待つ', () => {
    expect(isDayClosePastDue('2026-12-18', '2026-12-20', '23:00')).toBe(false);
    expect(isDayClosePastDue('2026-12-18', '2026-12-21', '10:00')).toBe(true);
  });
});

describe('overdueDayCloses', () => {
  const schedules = [
    s('2026-12-17'), // 完了確定を入れる前の日は数えない
    s('2026-12-18'), s('2026-12-18'),
    s('2026-12-19', false, 'cancelled'), // キャンセルだけの日は数えない
    s('2026-12-20', true),
    s('2026-12-21'),
    s('2026-12-22'), // 今日
  ];
  const closes: DayClose[] = [{ work_date: '2026-12-20', branch: 'osaka', closed_by: 'x', closed_at: '' }];

  it('締め切りを過ぎた未確定の日を古い順に', () => {
    expect(overdueDayCloses(closes, schedules, '2026-12-22', '10:30')).toEqual([
      { date: '2026-12-18', branch: 'tokyo', count: 2 },
      { date: '2026-12-21', branch: 'tokyo', count: 1 },
    ]);
  });
  it('10:00 前は前の営業日の分はまだ出さない', () => {
    expect(overdueDayCloses([], schedules, '2026-12-22', '09:00').map(d => `${d.date}|${d.branch}`))
      .toEqual(['2026-12-18|tokyo', '2026-12-20|osaka']);
  });
  it('拠点で絞る', () => {
    expect(overdueDayCloses([], schedules, '2026-12-22', '10:30', 'osaka')).toEqual([
      { date: '2026-12-20', branch: 'osaka', count: 1 },
    ]);
  });
});

it('dayCloseDateLabel', () => expect(dayCloseDateLabel('2026-12-19')).toBe('12/19（土）'));

it('完了確定の知らせの文', async () => {
  const { noticeText } = await import('./timeline/notification');
  const base = { id: 'x', scheduleId: 0, kind: 'dayclose' as const, staffName: '', propertyName: '', workType: null, at: '', receivedAt: 0 };
  expect(noticeText({ ...base, count: 1, date: '2026-12-21' })).toBe('完了確定していない日があります: 12/21（月）');
  expect(noticeText({ ...base, count: 3, date: '2026-12-18' })).toBe('完了確定していない日があります: 12/18（金）（ほか 2 日）');
});
