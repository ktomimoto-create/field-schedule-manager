import { describe, expect, it } from 'vitest';
import type { FeEvent, FePosition } from './feEvents';
import { FE_FULL_MS, createFeEventsReader } from './feEventsReader';

const ev = (id: number, work_date: string): FeEvent => ({ id, staff_id: 1, schedule_id: null, kind: 'depart', occurred_at: `${work_date}T00:00:00Z`, work_date, lat: null, lng: null, accuracy_m: null });
const pos = (staff_id: number, recorded_at: string): FePosition => ({ staff_id, lat: 0, lng: 0, accuracy_m: null, recorded_at });
const DAY = ['2026-12-18', '2026-12-25', '2026-12-26'] as const;

const setup = () => {
  const db = { events: [ev(1, '2026-12-24'), ev(2, '2026-12-25')], positions: [pos(1, '2026-12-25T01:00:00Z')], ok: true };
  const calls: string[] = [];
  let t = 1_000_000;
  const reader = createFeEventsReader({
    readEvents: async (from, to) => { calls.push(`read ${from}`); return db.ok ? db.events.filter(e => e.work_date >= from && e.work_date <= to) : null; },
    probe: async from => { calls.push('probe'); const x = db.events.filter(e => e.work_date >= from); return { maxId: Math.max(0, ...x.map(e => Number(e.id))), count: x.length }; },
    readPositions: async since => { calls.push(`pos ${since ?? 'all'}`); return db.positions.filter(p => !since || p.recorded_at > since); },
  }, () => t);
  return { db, calls, go: () => reader.refresh(...DAY), tick: (ms: number) => { t += ms; }, reader };
};

describe('createFeEventsReader', () => {
  it('最初は 8 日分、次からは変わっていなければ中身を読まない', async () => {
    const x = setup();
    const a = await x.go();
    const b = await x.go();
    expect(a.events.map(e => e.id)).toEqual([1, 2]);
    expect(b).toBe(a);
    expect(x.calls).toEqual(['read 2026-12-18', 'pos all', 'probe', 'pos 2026-12-25T01:00:00Z']);
  });
  it('増えたら今日の分だけ読む', async () => {
    const x = setup();
    await x.go();
    x.db.events.push(ev(3, '2026-12-25'));
    expect((await x.go()).events.map(e => e.id)).toEqual([1, 2, 3]);
    expect(x.calls).toContain('read 2026-12-25');
  });
  it('取り消し（いちばん新しい記録が消える）も分かる', async () => {
    const x = setup();
    await x.go();
    x.db.events.pop();
    expect((await x.go()).events.map(e => e.id)).toEqual([1]);
  });
  it('位置は動いた人だけ差し替える', async () => {
    const x = setup();
    x.db.positions.push(pos(2, '2026-12-25T01:05:00Z'));
    await x.go();
    x.db.positions[0] = pos(1, '2026-12-25T01:10:00Z');
    const { positions } = await x.go();
    expect(positions.map(p => [p.staff_id, p.recorded_at])).toEqual([[2, '2026-12-25T01:05:00Z'], [1, '2026-12-25T01:10:00Z']]);
  });
  it('30 分たつか日が変わったら、8 日分を読み直す', async () => {
    const x = setup();
    await x.go();
    x.tick(FE_FULL_MS);
    await x.go();
    await x.reader.refresh('2026-12-19', '2026-12-26', '2026-12-27');
    expect(x.calls.filter(c => c.startsWith('read'))).toEqual(['read 2026-12-18', 'read 2026-12-18', 'read 2026-12-19']);
  });
  it('読めなかったら unavailable にして、次にもう一度読む', async () => {
    const x = setup();
    x.db.ok = false;
    expect((await x.go()).unavailable).toBe(true);
    x.db.ok = true;
    const s = await x.go();
    expect([s.unavailable, s.events.length]).toEqual([false, 2]);
  });
  it('読んでいる途中に呼ばれた分も、終わってからもう一度読む', async () => {
    const x = setup();
    await x.go();
    const first = x.go();
    x.db.events.push(ev(3, '2026-12-25'));
    const [, second] = await Promise.all([first, x.go()]);
    expect(second.events.length).toBe(3);
  });
});
