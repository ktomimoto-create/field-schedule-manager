import type { FeEvent, FePosition } from './feEvents';

// FE のボタン記録と今の位置を、20 秒ごとに「変わったときだけ」読む（2026-12-25。通信量を減らすため）。
// 前は 20 秒ごとに 8 日分の記録と全員の位置を読み直していた。
//   - 今日の記録: いちばん新しい id と件数だけを聞き、変わっていたら今日の分を読む（取り消しは件数が減るので分かる）
//   - 前の日の記録: ボタンでは変わらないので、開いたとき・日が変わったとき・30 分ごと
//   - 今の位置: 前に読んだ時刻より新しいものだけ

export const FE_FULL_MS = 30 * 60_000;

export interface FeEventsApi {
  /** 記録を読む。読めないときは null */
  readEvents: (from: string, to: string) => Promise<FeEvent[] | null>;
  /** その日以降の、いちばん新しい id と件数。読めないときは null */
  probe: (from: string, to: string) => Promise<{ maxId: number; count: number } | null>;
  /** 今の位置。since より新しいものだけ（null なら全部） */
  readPositions: (since: string | null) => Promise<FePosition[]>;
}

export interface FeSnapshot {
  events: FeEvent[];
  positions: FePosition[];
  unavailable: boolean;
}

const markOf = (events: FeEvent[]) => ({ maxId: events.reduce((m, e) => Math.max(m, Number(e.id) || 0), 0), count: events.length });

export const createFeEventsReader = (api: FeEventsApi, now: () => number = Date.now) => {
  let snap: FeSnapshot = { events: [], positions: [], unavailable: false };
  let fullAt = 0;
  let windowKey = '';
  let running: Promise<FeSnapshot> | null = null;

  const run = async (from: string, today: string, to: string): Promise<FeSnapshot> => {
    const key = `${from}|${today}|${to}`;
    const full = key !== windowKey || now() - fullAt >= FE_FULL_MS || snap.unavailable;
    let { events, unavailable } = snap;
    if (full) {
      const all = await api.readEvents(from, to);
      unavailable = all === null;
      events = all ?? [];
      if (all) {
        windowKey = key;
        fullAt = now();
      }
    } else {
      const mark = await api.probe(today, to);
      const held = markOf(events.filter(e => e.work_date >= today));
      if (mark && (mark.maxId !== held.maxId || mark.count !== held.count)) {
        const fresh = await api.readEvents(today, to);
        if (fresh) events = [...events.filter(e => e.work_date < today), ...fresh];
      }
    }
    const since = full ? null : snap.positions.reduce<string | null>((m, p) => (!m || p.recorded_at > m ? p.recorded_at : m), null);
    const moved = await api.readPositions(since);
    let positions = snap.positions;
    if (full) positions = moved;
    else if (moved.length > 0) {
      const ids = new Set(moved.map(p => p.staff_id));
      positions = [...positions.filter(p => !ids.has(p.staff_id)), ...moved];
    }
    // 変わっていなければ同じ物を返す（描き直しを起こさない）
    if (events !== snap.events || positions !== snap.positions || unavailable !== snap.unavailable) snap = { events, positions, unavailable };
    return snap;
  };

  return {
    /** 重なって呼ばれたら、前の分が終わってから読む（ボタンを押した直後の分を取りこぼさない） */
    refresh: (from: string, today: string, to: string): Promise<FeSnapshot> => {
      const next = (running ?? Promise.resolve(snap)).catch(() => snap).then(() => run(from, today, to));
      running = next;
      void next.catch(() => undefined).then(() => { if (running === next) running = null; });
      return next;
    },
  };
};
