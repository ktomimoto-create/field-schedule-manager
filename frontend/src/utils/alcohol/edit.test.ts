import { describe, expect, it } from 'vitest';
import { applyAcEdit, type AcEdit } from './edit';
import { demoAcDay } from './demo';
import { judgeDay } from './judge';
import type { AcDayData } from './fetchDay';

const DATE = '2026-12-23';
const now = new Date('2026-12-23T15:00:00+09:00');
const day = () => demoAcDay(DATE) as AcDayData;
const after = (...edits: AcEdit[]) => edits.reduce(applyAcEdit, day());
const rowOf = (d: AcDayData, id: string) => judgeDay(d, now).rows.find(r => r.driver.id === id);

describe('applyAcEdit', () => {
  it('区分を直すと、その人の区分が変わり、履歴が残る', () => {
    const d = after({ action: 'set_override', date: DATE, driver_id: 'd1', category: 'novehicle', reason: '電車で移動' });
    expect(rowOf(d, 'd1')).toMatchObject({ category: 'novehicle', overridden: true });
    expect(d.overrideLogs).toMatchObject([{ action: 'set', category: 'novehicle', prev_category: null, reason: '電車で移動' }]);
  });
  it('2 回直しても修正は 1 つで、履歴に前の区分が残る', () => {
    const set = { action: 'set_override', date: DATE, driver_id: 'd1', reason: '理由' } as const;
    const d = after({ ...set, category: 'novehicle' }, { ...set, category: 'half' });
    expect(d.overrides).toHaveLength(1);
    expect(d.overrideLogs?.[1]).toMatchObject({ category: 'half', prev_category: 'novehicle' });
  });
  it('取り消すと自動の判定に戻る。修正が無ければ何もしない', () => {
    const set: AcEdit = { action: 'set_override', date: DATE, driver_id: 'd1', category: 'novehicle', reason: '理由' };
    const clear: AcEdit = { action: 'clear_override', date: DATE, driver_id: 'd1' };
    const d = after(set, clear);
    expect(rowOf(d, 'd1')).toMatchObject({ category: rowOf(day(), 'd1')?.category, overridden: false });
    expect(d.overrideLogs).toHaveLength(2);
    expect(after(clear).overrideLogs ?? []).toHaveLength(0);
  });
  it('別の日には当てない', () => {
    expect(after({ action: 'set_override', date: '2026-12-22', driver_id: 'd1', category: 'leave', reason: '理由' }).overrides).toHaveLength(0);
  });
  it('名前を紐付けると、誰か決められない名前から消える', () => {
    const before = judgeDay(day(), now).unresolved;
    expect(before.length).toBeGreaterThan(0);
    const u = before[0]!;
    const d = after({ action: 'link_name', source: u.source, raw_name: u.raw, driver_id: 'd6' });
    expect(judgeDay(d, now).unresolved.some(x => x.source === u.source && x.raw === u.raw)).toBe(false);
  });
  it('予約をまとめて紐付けると、運転者に当たらない予約から消え、その人が対象になる', () => {
    expect(judgeDay(day(), now).orphans?.map(o => o.rsv_no)).toEqual(['r6', 'r7']);
    const d = after({ action: 'link_reservations', rsv_nos: ['r6', 'r7'], driver_id: 'd7' });
    expect(judgeDay(d, now).orphans ?? []).toHaveLength(0);
    expect(rowOf(d, 'd7')?.category).toBe('target');
  });
  it('名簿の変更は、見た分だけ確認済みにする', () => {
    expect(after({ action: 'ack_changes', ids: [1] }).changes).toHaveLength(0);
    expect(after({ action: 'ack_changes', ids: [99] }).changes).toHaveLength(1);
  });
});
