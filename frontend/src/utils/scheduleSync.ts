import type { Schedule } from '../types';

// 予定（schedules）を、変わった分だけ読んで手元の一覧に差し替える（2026-12-25）。
// 前は 1 件変わるたびに全員の画面が全件（約 2,700 件・圧縮後 0.45 MB）を読み直していて、Supabase の通信量（Egress）の上限を超えた。
//
// 読む場面は 3 つ:
//   1. Realtime の知らせ・自分の操作 → その id だけ読む
//   2. つながり直した・画面に戻った・一定の時間がたった → 全件の id と版（xmin）だけを読み（約 11 KB）、違う id だけ読む
//   3. 開いたとき・「データを更新」 → 全件（App の fetchData）
//
// 版に xmin（Postgres が行を書くたびに変える番号）を使うのは、updated_at が変わらない更新があるため
// （管理者確認・並び順など。2026-12-25 に本番で確かめた）。

/** DB から読んだ予定の行。xmin は版。画面の予定には持たせない */
export type ScheduleRow = Record<string, unknown> & { id: number | string; xmin?: string | number };
export type VersionRow = { id: number | string; xmin: string | number };

/** 差し替えに使う列。`*` に版を足したもの */
export const SCHEDULE_SELECT = '*, xmin';

const QUEUE_MS = 800;
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;
/** 違う予定がこれより多いときは、id で読むより全件のほうが早い */
export const MAX_DELTA_IDS = 800;

export const toSchedule = (row: ScheduleRow): Schedule => {
  const rest: Record<string, unknown> = { ...row };
  delete rest.xmin;
  return { ...rest, id: Number(row.id), staff_id: row.staff_id ? Number(row.staff_id) : null } as unknown as Schedule;
};

const byId = (a: Schedule, b: Schedule) => Number(a.id) - Number(b.id);

/** 読んだ予定を差し替える。読もうとして無かった id は消えたもの。触らない予定は同じ物のまま（描き直しを増やさない） */
export const applyDelta = (prev: Schedule[], requested: Iterable<number>, rows: Schedule[]): Schedule[] => {
  const asked = new Set(requested);
  const fresh = new Map(rows.map(r => [Number(r.id), r]));
  let touched = false;
  const next: Schedule[] = [];
  for (const s of prev) {
    const id = Number(s.id);
    if (!asked.has(id)) {
      next.push(s);
      continue;
    }
    const row = fresh.get(id);
    fresh.delete(id);
    if (row && JSON.stringify(row) === JSON.stringify(s)) {
      next.push(s);
      continue;
    }
    touched = true;
    if (row) next.push(row);
  }
  const added = [...fresh.values()].filter(r => asked.has(Number(r.id)));
  if (added.length > 0) return [...next, ...added].sort(byId);
  return touched ? next : prev;
};

/** 手元と版が違う id（増えた・変わった・消えた） */
export const diffVersions = (local: ReadonlyMap<number, string>, remote: VersionRow[]): number[] => {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const r of remote) {
    const id = Number(r.id);
    seen.add(id);
    if (local.get(id) !== String(r.xmin)) out.push(id);
  }
  for (const id of local.keys()) if (!seen.has(id)) out.push(id);
  return out;
};

export interface ScheduleSyncDeps {
  readByIds: (ids: number[]) => Promise<ScheduleRow[]>;
  readVersions: () => Promise<VersionRow[]>;
  /** 手元の一覧を書き換える。rows は今回入れた予定 */
  update: (updater: (prev: Schedule[]) => Schedule[], rows: Schedule[]) => void;
  /** 全件を読み直す（違う予定が多すぎるとき） */
  reloadAll: () => void;
}

export interface ScheduleSync {
  /** Realtime の知らせ。続けて来た分は 0.8 秒でまとめて読む */
  queue: (id: number) => void;
  /** 今すぐ読む。失敗しても投げない（あとで読み直す） */
  syncNow: (ids: number[]) => Promise<void>;
  /** 版を照らし合わせて、違うものだけ読む */
  check: () => Promise<void>;
  /** 全件を読み始める前に呼ぶ。返り値を finishFull に渡す */
  beginFull: () => number;
  finishFull: (started: number, rows: ScheduleRow[]) => void;
  setActive: (active: boolean) => void;
}

export const createScheduleSync = (deps: ScheduleSyncDeps): ScheduleSync => {
  const versions = new Map<number, string>();
  /** 読み始めた順番。遅れて届いた古い返事で、新しい中身を上書きしないため */
  let seq = 0;
  const appliedSeq = new Map<number, number>();
  const pending = new Set<number>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let retryMs = RETRY_MIN_MS;
  let active = false;
  /** お試しモードの出入りで変わる。切り替え前に始めた読み込みの返事を捨てる */
  let generation = 0;
  let loaded = false;
  let checkWhenLoaded = false;

  const schedule = (ms: number) => {
    if (timer || !active) return;
    timer = setTimeout(() => {
      timer = null;
      const ids = [...pending];
      pending.clear();
      void syncNow(ids);
    }, ms);
  };

  const syncNow = async (requested: number[]): Promise<void> => {
    const ids = [...new Set(requested.filter(id => Number.isFinite(id)))];
    if (!active || ids.length === 0) return;
    const mine = ++seq;
    const gen = generation;
    let rows: ScheduleRow[];
    try {
      rows = await deps.readByIds(ids);
    } catch {
      if (gen !== generation) return;
      ids.forEach(id => pending.add(id));
      schedule(retryMs);
      retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
      return;
    }
    if (gen !== generation) return;
    retryMs = RETRY_MIN_MS;
    const target = new Set(ids.filter(id => (appliedSeq.get(id) ?? 0) < mine));
    if (target.size === 0) return;
    const fresh = rows.filter(r => target.has(Number(r.id)));
    target.forEach(id => {
      appliedSeq.set(id, mine);
      versions.delete(id);
    });
    fresh.forEach(r => versions.set(Number(r.id), String(r.xmin)));
    const schedules = fresh.map(toSchedule);
    deps.update(prev => applyDelta(prev, target, schedules), schedules);
  };

  const check = async (): Promise<void> => {
    if (!active) return;
    if (!loaded) {
      checkWhenLoaded = true;
      return;
    }
    const gen = generation;
    let remote: VersionRow[];
    try {
      remote = await deps.readVersions();
    } catch {
      return; // 次の照合で拾う
    }
    if (gen !== generation) return;
    const ids = diffVersions(versions, remote);
    if (ids.length > MAX_DELTA_IDS) deps.reloadAll();
    else await syncNow(ids);
  };

  return {
    queue: id => {
      if (!active || !Number.isFinite(id)) return;
      pending.add(id);
      schedule(QUEUE_MS);
    },
    syncNow,
    check,
    beginFull: () => ++seq,
    finishFull: (started, rows) => {
      // 全件を読んでいる間に差し替えた予定は、そちらのほうが新しい
      const newer = new Set([...appliedSeq].filter(([, s]) => s > started).map(([id]) => id));
      const kept = new Map([...versions].filter(([id]) => newer.has(id)));
      versions.clear();
      rows.forEach(r => { if (!newer.has(Number(r.id))) versions.set(Number(r.id), String(r.xmin)); });
      kept.forEach((v, id) => versions.set(id, v));
      const schedules = rows.map(toSchedule);
      deps.update(
        prev => (newer.size === 0
          ? schedules
          : [...schedules.filter(s => !newer.has(Number(s.id))), ...prev.filter(s => newer.has(Number(s.id)))].sort(byId)),
        schedules,
      );
      loaded = true;
      if (checkWhenLoaded && active) {
        checkWhenLoaded = false;
        void check();
      }
    },
    setActive: next => {
      if (active === next) return;
      active = next;
      generation++;
      pending.clear();
      checkWhenLoaded = false;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
};
