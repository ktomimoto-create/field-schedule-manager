import type { Schedule } from '../types';

/** 終わった予定（結果が完了・NG） */
export const isFinishedSchedule = (s: Pick<Schedule, 'result'>): boolean => s.result === '完了' || s.result === 'NG';

/** 'HH:MM' を分に。読めなければ null */
const toMinutes = (t: string | null | undefined): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec((t || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/**
 * 終わった予定を上にまとめ、終わった順（完了時刻の早い順）に並べる。まだの予定はその下に、渡された順のまま。
 * - 完了時刻が無い終わった予定は、時刻のある分のあと（渡された順）
 * - 動態マップの一覧と地図のピン・ルートで同じ順にする（2026-12-18 上田さん「作業カードは終わった順に、自動で」）
 */
export function orderFinishedFirst<T extends Pick<Schedule, 'result' | 'completed_at'>>(list: T[]): T[] {
  const indexed = list.map((s, i) => ({ s, i }));
  const finished = indexed
    .filter(x => isFinishedSchedule(x.s))
    .sort((a, b) => {
      const ma = toMinutes(a.s.completed_at);
      const mb = toMinutes(b.s.completed_at);
      if (ma != null && mb != null && ma !== mb) return ma - mb;
      if (ma == null && mb != null) return 1;
      if (ma != null && mb == null) return -1;
      return a.i - b.i;
    });
  const rest = indexed.filter(x => !isFinishedSchedule(x.s));
  return [...finished, ...rest].map(x => x.s);
}
