import { describe, expect, it } from 'vitest';
import { applyAcEdit, type AcEdit } from './edit';
import { demoAcDay } from './demo';
import { judgeDay } from './judge';
import { canRequestNotice, isNoticeSendable, pendingNoticesOf } from './notice';
import type { AcDayData } from './fetchDay';

const DATE = '2026-12-28';
const now = new Date('2026-12-28T15:00:00+09:00');
const day = () => demoAcDay(DATE) as AcDayData;
const rowOf = (d: AcDayData, id: string) => judgeDay(d, now).rows.find(r => r.driver.id === id)!;
const base = { date: DATE, today: DATE, outage: false };

describe('未測定メール', () => {
  it('送れるのは今日と前の日だけ（月・年をまたいでも）', () => {
    expect(isNoticeSendable('2026-12-28', DATE)).toBe(true);
    expect(isNoticeSendable('2026-12-27', DATE)).toBe(true);
    expect(isNoticeSendable('2026-12-26', DATE)).toBe(false);
    expect(isNoticeSendable('2026-12-29', DATE)).toBe(false);
    expect(isNoticeSendable('2026-12-31', '2027-01-01')).toBe(true);
  });
  it('対象でまだ測っていない人だけに、送るボタンを出す', () => {
    const d = day();
    expect(canRequestNotice(rowOf(d, 'd3'), 'after', base)).toBe(true);
    expect(canRequestNotice(rowOf(d, 'd3'), 'before', base)).toBe(false); // 測った
    expect(canRequestNotice(rowOf(d, 'd5'), 'before', base)).toBe(false); // 休暇
  });
  it('記録がある・スリーゼロ停止日・古い日・メールの無い人には出さない', () => {
    const d = day();
    const r = rowOf(d, 'd3');
    const notice = { work_date: DATE, driver_id: 'd3', timing: 'after', recipient: '', status: 'sent', sent_at: '', decided_by_name: '' } as const;
    expect(canRequestNotice(r, 'after', { ...base, notice })).toBe(false);
    expect(canRequestNotice(r, 'after', { ...base, outage: true })).toBe(false);
    expect(canRequestNotice(r, 'after', { ...base, today: '2026-12-30' })).toBe(false);
    expect(canRequestNotice({ ...r, driver: { ...r.driver, email: '' } }, 'after', base)).toBe(false);
  });
  it('送信待ちは、あとから測った人と対象外にした人を外す', () => {
    const d = day();
    const ids = (x: AcDayData) => pendingNoticesOf(x.notices ?? [], judgeDay(x, now).rows).map(p => p.n.driver_id);
    expect(ids(d)).toEqual(['d1']);
    expect(ids(applyAcEdit(d, { action: 'set_override', date: DATE, driver_id: 'd1', category: 'novehicle', reason: '電車' }))).toEqual([]);
    expect(ids({ ...d, checks: [...d.checks, { ...d.checks[0]!, id: 'x', driver_id: 'd1' }] })).toEqual([]);
  });
  it('お試し: 送ると「送る予定」、送らないと「送らない」。決まったものは変わらない', () => {
    const send: AcEdit = { action: 'notice_send', date: DATE, driver_id: 'd1', timing: 'before' };
    const skip: AcEdit = { ...send, action: 'notice_skip' };
    const status = (x: AcDayData) => (x.notices ?? []).filter(n => n.driver_id === 'd1').map(n => n.status);
    expect(status(applyAcEdit(day(), send))).toEqual(['approved']);
    expect(status(applyAcEdit(day(), skip))).toEqual(['skipped']);
    expect(status([skip, send].reduce(applyAcEdit, day()))).toEqual(['skipped']);
    const early = applyAcEdit(day(), { ...send, driver_id: 'd3', timing: 'after' });
    expect(early.notices?.find(n => n.driver_id === 'd3')?.status).toBe('approved');
    expect(applyAcEdit(day(), { ...skip, driver_id: 'd3' }).notices).toHaveLength(1);
    expect(status(applyAcEdit(day(), { ...send, date: '2026-12-27' }))).toEqual(['pending']);
  });
});
