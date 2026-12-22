import type { Schedule } from '../types';

/** キャンセルの予定（予定がキャンセル、または結果がキャンセル）。並べ替えでは動かさない（compareSchedules で最下部に寄せてある） */
const isCancelledRow = (s: Pick<Schedule, 'status'> & { result?: string | null }): boolean =>
  s.status === 'cancelled' || (s.result || '').trim() === 'キャンセル';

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

/**
 * 表（行動予定の表）用: 同じ担当者の予定が続いているまとまりごとに、終わった予定を上に・終わった時刻の早い順に並べる。
 * - 担当者どうしの順、まだの予定どうしの順は渡された順（compareSchedules の順）のまま
 * - 担当者のいない予定（委託など）とキャンセルは並べ替えない
 * - 2026-12-18 上田さん「表で上から順に終わった順に並んでない」（カード表示・動態マップと同じ並びにする）
 */
export function orderFinishedFirstByStaff<T extends Pick<Schedule, 'result' | 'completed_at' | 'staff_id' | 'status'>>(list: T[]): T[] {
  const out: T[] = [];
  let i = 0;
  while (i < list.length) {
    const head = list[i];
    const sid = head.staff_id;
    if (sid === null || sid === undefined || isCancelledRow(head)) {
      out.push(head);
      i++;
      continue;
    }
    let j = i;
    while (j < list.length && list[j].staff_id === sid && !isCancelledRow(list[j])) j++;
    out.push(...orderFinishedFirst(list.slice(i, j)));
    i = j;
  }
  return out;
}

/**
 * 表（行動予定の表）用: 同じ担当者の予定を、その担当者がいちばん初めに出てくる位置にまとめる（それ以外の順はそのまま）。
 * - コースは予定ごとに入るので、同じ人でもコースが違う予定や LRT の行（名簿のコース）が離れて並んでいた
 *   （2026-12-18 上田さん「米田君がまとまっていない」）
 * - 担当者のいない予定（委託の会社名だけの行など）とキャンセルは動かさない
 */
export function gatherByStaff<T extends Pick<Schedule, 'staff_id' | 'status'> & { result?: string | null }>(list: T[]): T[] {
  const keyOf = (s: T): string | null =>
    s.staff_id === null || s.staff_id === undefined || isCancelledRow(s) ? null : String(s.staff_id);
  const groups = new Map<string, T[]>();
  for (const s of list) {
    const k = keyOf(s);
    if (k === null) continue;
    const g = groups.get(k);
    if (g) g.push(s);
    else groups.set(k, [s]);
  }
  const out: T[] = [];
  const done = new Set<string>();
  for (const s of list) {
    const k = keyOf(s);
    if (k === null) {
      out.push(s);
      continue;
    }
    if (done.has(k)) continue;
    done.add(k);
    out.push(...(groups.get(k) ?? []));
  }
  return out;
}

/** 社員番号を並べるための数。数字でない・空なら null */
const codeRank = (code: string | null | undefined): number | null => {
  const t = (code || '').trim();
  return /^\d+$/.test(t) ? Number(t) : null;
};

/**
 * 表（行動予定の表）用: 担当者のいる予定を、担当者の社員番号の小さい順に並べ直す（東京も大阪も同じ）。
 * - 大きな並び（FTS の担当者のいる予定 → FTS の担当者のいない予定 → 委託 → キャンセル）は変えない
 * - 社員番号の無い人（委託の FR 宮本など）は、社員番号のある人のあとに、渡された順（コース順）のまま
 * - 同じ社員番号どうし・担当者のいない予定どうしは渡された順のまま
 * - 2026-12-22 上田さん「並びって社員番号順だよね？」→「全員を社員番号順」
 *   （それまではコース番号順で、コース番号の無い大阪の人は名簿に登録した順になっていた）
 */
export function orderStaffByEmployeeCode<
  T extends Pick<Schedule, 'staff_id' | 'status'> & { result?: string | null; division?: string | null },
>(list: T[], codeOf: (staffId: number) => string | null | undefined): T[] {
  const hasStaff = (s: T) => s.staff_id !== null && s.staff_id !== undefined;
  const tier = (s: T): number => {
    if (isCancelledRow(s)) return 3;
    if ((s.division || '').trim() === '委託') return 2;
    return hasStaff(s) ? 0 : 1;
  };
  const code = (s: T): number | null => (hasStaff(s) ? codeRank(codeOf(Number(s.staff_id))) : null);
  return list
    .map((s, i) => ({ s, i, t: tier(s), c: code(s) }))
    .sort((a, b) => {
      if (a.t !== b.t) return a.t - b.t;
      if (a.t !== 3) {
        if (a.c !== null && b.c !== null && a.c !== b.c) return a.c - b.c;
        if (a.c !== null && b.c === null) return -1;
        if (a.c === null && b.c !== null) return 1;
      }
      return a.i - b.i;
    })
    .map(x => x.s);
}
