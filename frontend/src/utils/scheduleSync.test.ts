import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Schedule } from '../types';
import { MAX_DELTA_IDS, applyDelta, createScheduleSync, diffVersions, toSchedule, type ScheduleRow } from './scheduleSync';

const row = (id: number, name: string, xmin = '1'): ScheduleRow => ({ id, property_name: name, staff_id: null, xmin });
const s = (id: number, name: string): Schedule => toSchedule(row(id, name));

/** サーバーの代わり。読んだ回数と、読んだ id を残す */
const setup = (initial: ScheduleRow[]) => {
  const db = new Map(initial.map(r => [Number(r.id), r]));
  let list: Schedule[] = [];
  const reads: number[][] = [];
  const state = { fail: false, reloads: 0, versionReads: 0, hold: null as null | Promise<void> };
  const sync = createScheduleSync({
    readByIds: async ids => {
      reads.push(ids);
      const found = ids.map(id => db.get(id)).filter((r): r is ScheduleRow => !!r).map(r => ({ ...r }));
      if (state.fail) throw new Error('通信エラー');
      if (state.hold) await state.hold;
      return found;
    },
    readVersions: async () => {
      state.versionReads++;
      return [...db.values()].map(r => ({ id: r.id, xmin: r.xmin! }));
    },
    update: updater => { list = updater(list); },
    reloadAll: () => { state.reloads++; },
  });
  const full = () => sync.finishFull(sync.beginFull(), [...db.values()]);
  return { db, reads, state, sync, full, get: () => list, names: () => list.map(x => x.property_name) };
};

describe('applyDelta', () => {
  it('変わった予定だけを差し替え、ほかは同じ物のまま', () => {
    const prev = [s(1, 'a'), s(2, 'b'), s(3, 'c')];
    const next = applyDelta(prev, [2], [s(2, 'B')]);
    expect(next.map(x => x.property_name)).toEqual(['a', 'B', 'c']);
    expect(next[0]).toBe(prev[0]);
    expect(next[2]).toBe(prev[2]);
  });
  it('増えた予定は id の順に入り、読んでも無かった予定は消える', () => {
    const next = applyDelta([s(1, 'a'), s(3, 'c')], [2, 3], [s(2, 'b')]);
    expect(next.map(x => x.id)).toEqual([1, 2]);
  });
  it('中身が同じなら、前の一覧をそのまま返す', () => {
    const prev = [s(1, 'a')];
    expect(applyDelta(prev, [1, 9], [s(1, 'a')])).toBe(prev);
  });
  it('版（xmin）は画面の予定に持たせず、staff_id は数にする', () => {
    const x = toSchedule({ id: '5', staff_id: '7', xmin: '99' });
    expect(x).toEqual({ id: 5, staff_id: 7 });
  });
});

describe('diffVersions', () => {
  it('変わった・増えた・消えた id を返す', () => {
    const local = new Map([[1, '1'], [2, '1'], [3, '1']]);
    expect(diffVersions(local, [{ id: 1, xmin: 1 }, { id: 2, xmin: '2' }, { id: 4, xmin: '1' }])).toEqual([2, 4, 3]);
  });
});

describe('createScheduleSync', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('続けて来た知らせは 1 回にまとめて、その id だけ読む', async () => {
    const t = setup([row(1, 'a'), row(2, 'b'), row(3, 'c')]);
    t.sync.setActive(true);
    t.full();
    t.db.set(2, row(2, 'B', '2'));
    t.db.delete(3);
    t.sync.queue(2);
    t.sync.queue(3);
    t.sync.queue(2);
    await vi.advanceTimersByTimeAsync(800);
    expect(t.reads).toEqual([[2, 3]]);
    expect(t.names()).toEqual(['a', 'B']);
  });

  it('知らせが途切れなくても、0.8 秒ごとに反映する', async () => {
    const t = setup([row(1, 'a')]);
    t.sync.setActive(true);
    t.full();
    for (let i = 0; i < 10; i++) {
      t.sync.queue(1);
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(t.reads.length).toBeGreaterThanOrEqual(2);
  });

  it('取りこぼした変更は、照合で見つけて違う分だけ読む', async () => {
    const t = setup([row(1, 'a'), row(2, 'b'), row(3, 'c')]);
    t.sync.setActive(true);
    t.full();
    t.db.set(1, row(1, 'A', '2'));
    t.db.delete(2);
    t.db.set(4, row(4, 'd'));
    await t.sync.check();
    expect(t.reads).toEqual([[1, 4, 2]]);
    expect(t.names()).toEqual(['A', 'c', 'd']);
    await t.sync.check();
    expect(t.reads.length).toBe(1); // 違いが無ければ中身は読まない
  });

  it('全件を読む前につながったときは、読み終わってから照合する', async () => {
    const t = setup([row(1, 'a')]);
    t.sync.setActive(true);
    const started = t.sync.beginFull();
    const snapshot = [...t.db.values()];
    await t.sync.check();
    expect(t.state.versionReads).toBe(0);
    t.db.set(1, row(1, 'A', '2'));
    t.sync.finishFull(started, snapshot);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.names()).toEqual(['A']);
  });

  it('全件を読んでいる間に変わった予定を、古い中身で上書きしない', async () => {
    const t = setup([row(1, 'a'), row(2, 'b')]);
    t.sync.setActive(true);
    t.full();
    const started = t.sync.beginFull();
    const old = [...t.db.values()];
    t.db.set(1, row(1, 'A', '2'));
    t.db.delete(2);
    await t.sync.syncNow([1, 2]);
    t.sync.finishFull(started, old);
    expect(t.names()).toEqual(['A']);
    await t.sync.check();
    expect(t.reads.length).toBe(1);
  });

  it('遅れて届いた古い返事で、新しい中身を上書きしない', async () => {
    const t = setup([row(1, 'a')]);
    t.sync.setActive(true);
    t.full();
    let release!: () => void;
    t.state.hold = new Promise<void>(r => { release = r; });
    const slow = t.sync.syncNow([1]);
    t.state.hold = null;
    t.db.set(1, row(1, 'A', '2'));
    await t.sync.syncNow([1]);
    release();
    await slow;
    expect(t.names()).toEqual(['A']);
  });

  it('読めなかった分は、あとでもう一度読む', async () => {
    const t = setup([row(1, 'a')]);
    t.sync.setActive(true);
    t.full();
    t.db.set(1, row(1, 'A', '2'));
    t.state.fail = true;
    await t.sync.syncNow([1]);
    expect(t.names()).toEqual(['a']);
    t.state.fail = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.names()).toEqual(['A']);
  });

  it('お試しモードに入ったら読まず、入る前に始めた返事も捨てる', async () => {
    const t = setup([row(1, 'a')]);
    t.sync.setActive(true);
    t.full();
    let release!: () => void;
    t.state.hold = new Promise<void>(r => { release = r; });
    t.db.set(1, row(1, 'A', '2'));
    const slow = t.sync.syncNow([1]);
    t.sync.queue(1);
    t.sync.setActive(false);
    release();
    await slow;
    t.sync.queue(1);
    await t.sync.check();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.names()).toEqual(['a']);
    expect(t.reads.length).toBe(1);
  });

  it('違いが多すぎるときは全件を読み直す', async () => {
    const t = setup([row(1, 'a')]);
    t.sync.setActive(true);
    t.full();
    for (let i = 2; i <= MAX_DELTA_IDS + 2; i++) t.db.set(i, row(i, 'x'));
    await t.sync.check();
    expect(t.state.reloads).toBe(1);
    expect(t.reads).toEqual([]);
  });
});
