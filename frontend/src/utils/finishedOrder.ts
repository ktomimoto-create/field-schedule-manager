import type { Schedule } from '../types';

/** キャンセルの予定（予定がキャンセル、または結果がキャンセル）。並べ替えでは動かさない（compareSchedules で最下部に寄せてある） */
const isCancelledRow = (s: Pick<Schedule, 'status'> & { result?: string | null }): boolean =>
  s.status === 'cancelled' || (s.result || '').trim() === 'キャンセル';

/**
 * 表で「同じ人の予定」とみなす鍵。名簿の人は担当者の番号、名簿に無い名前（委託の「ALSOK大阪」「sok福岡」など）は名前
 * （空白の違いはそろえる）。担当者のいない予定とキャンセルは null（まとめない・並べ替えない）。
 * 2026-12-22 上田さん「ALSOK大阪とか、sok福岡ってなんでまとまらないの？」（名簿に無い名前は担当者の番号が空で、まとめていなかった）
 */
type StaffKeyed = Pick<Schedule, 'staff_id' | 'status'> & { result?: string | null; staff_name?: string | null };
const staffKeyOf = (s: StaffKeyed): string | null => {
  if (isCancelledRow(s)) return null;
  if (s.staff_id !== null && s.staff_id !== undefined) return `id:${s.staff_id}`;
  const name = (s.staff_name || '').replace(/[\s\u3000]+/g, '');
  return name ? `name:${name}` : null;
};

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
 * まだの予定を、同じエリアどうしが隣り合うように寄せる（終わった予定は上のまま動かさない）。
 * - もう終わった予定があるエリアの残りを先頭に（あとに終わったエリアから）、そのほかのエリアは先に出てくる順。同じエリアの中は渡された順
 * - エリアが分からない予定は最後
 * - 2026-12-29 上田さん「西宮市とかが離れてるのが嫌だね、同じ対応者内なのに」
 *   （予定のエリアの欄が空で、札は物件の住所から出している予定が、号機の順に並んでいた）
 */
export function gatherUnfinishedByArea<T extends Pick<Schedule, 'result'>>(list: T[], areaOf: (s: T) => string): T[] {
  const finished = list.filter(isFinishedSchedule);
  const groups = new Map<string, T[]>();
  const unknown: T[] = [];
  // 最後に終わったエリアだけを先頭にすると、その前に終わったエリアの残りが一番下に回る（2026-12-29 ALSOK阪神の西宮市）
  for (const s of [...finished].reverse()) {
    const k = areaOf(s);
    if (k && !groups.has(k)) groups.set(k, []);
  }
  for (const s of list) {
    if (isFinishedSchedule(s)) continue;
    const k = areaOf(s);
    if (!k) unknown.push(s);
    else if (groups.has(k)) groups.get(k)!.push(s);
    else groups.set(k, [s]);
  }
  return [...finished, ...[...groups.values()].flat(), ...unknown];
}

/** 表で同じエリアとみなす鍵（画面の札の「県＋エリア」）。エリアが分からなければ空 */
export const placeKeyOf = (place: { prefLabel: string; areaLabel: string } | null): string =>
  place?.areaLabel ? `${place.prefLabel}|${place.areaLabel}` : '';

/**
 * 表（行動予定の表）用: 同じ担当者の予定が続いているまとまりごとに、終わった予定を上に・終わった時刻の早い順に並べる。
 * - areaOf を渡すと、まだの予定を同じエリアどうしに寄せる（gatherUnfinishedByArea）
 * - 担当者どうしの順、まだの予定どうしの順は渡された順（compareSchedules の順）のまま
 * - 名簿に無い名前（委託の「ALSOK大阪」など）は名前ごとに同じように並べる。担当者のいない予定とキャンセルは並べ替えない
 * - 2026-12-18 上田さん「表で上から順に終わった順に並んでない」（カード表示・動態マップと同じ並びにする）
 */
export function orderFinishedFirstByStaff<T extends Pick<Schedule, 'result' | 'completed_at' | 'staff_id' | 'status'> & { staff_name?: string | null }>(list: T[], areaOf?: (s: T) => string): T[] {
  const out: T[] = [];
  let i = 0;
  while (i < list.length) {
    const head = list[i];
    const key = staffKeyOf(head);
    if (key === null) {
      out.push(head);
      i++;
      continue;
    }
    let j = i;
    while (j < list.length && staffKeyOf(list[j]) === key) j++;
    const ordered = orderFinishedFirst(list.slice(i, j));
    out.push(...(areaOf ? gatherUnfinishedByArea(ordered, areaOf) : ordered));
    i = j;
  }
  return out;
}

/**
 * 表（行動予定の表）用: 同じ担当者の予定を、その担当者がいちばん初めに出てくる位置にまとめる（それ以外の順はそのまま）。
 * - コースは予定ごとに入るので、同じ人でもコースが違う予定や LRT の行（名簿のコース）が離れて並んでいた
 *   （2026-12-18 上田さん「米田君がまとまっていない」）
 * - 名簿に無い名前（委託の「ALSOK大阪」「sok福岡」など）も名前ごとにまとめる（2026-12-22 上田さん）
 * - 担当者のいない予定とキャンセルは動かさない
 */
export function gatherByStaff<T extends Pick<Schedule, 'staff_id' | 'status'> & { result?: string | null; staff_name?: string | null }>(list: T[]): T[] {
  const keyOf = staffKeyOf;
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

type DivisionTiered = Pick<Schedule, 'staff_id' | 'status'> & { result?: string | null; division?: string | null; staff_name?: string | null };

/**
 * 表（行動予定の表）の大きな並び: FTS（担当者のいる予定 → いない予定）→ 未定 → 委託 → キャンセル。
 * - 区分が空で、担当者も名前も無い予定は未定として扱う（表でも「未定」と出す）
 * - 委託でも名前がまだ無い予定は、委託の先頭（未定のすぐ下）に集める。登録順のままだと「担当なし」の枠があちこちに出る
 *   （2026-12-29 上田さん「担当なしがなんで違うところにあるの？」）
 * - 2026-12-22 上田さん「並びは、FTS→未定→委託→キャンセルとして」（それまでは未定の行が FTS の担当者のいない予定と混ざっていた）
 */
export const divisionTier = (s: DivisionTiered): number => {
  if (isCancelledRow(s)) return 4;
  const div = (s.division || '').trim();
  const hasStaff = s.staff_id !== null && s.staff_id !== undefined;
  const nobody = !hasStaff && !(s.staff_name || '').trim();
  if (div === '委託') return nobody ? 2.5 : 3;
  if (div === '未定' || (!div && nobody)) return 2;
  return hasStaff ? 0 : 1;
};

/** 大きな並び（divisionTier）だけをそろえる。同じまとまりの中は渡された順のまま（コース順の表で使う） */
export function orderByDivisionTier<T extends DivisionTiered>(list: T[]): T[] {
  return list
    .map((s, i) => ({ s, i, t: divisionTier(s) }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map(x => x.s);
}

/** 社員番号を並べるための数。数字でない・空なら null */
const codeRank = (code: string | null | undefined): number | null => {
  const t = (code || '').trim();
  return /^\d+$/.test(t) ? Number(t) : null;
};

/**
 * 表（行動予定の表）用: 担当者のいる予定を、担当者の社員番号の小さい順に並べ直す（東京も大阪も同じ）。
 * - 大きな並び（FTS の担当者のいる予定 → FTS の担当者のいない予定 → 未定 → 委託 → キャンセル。divisionTier）でそろえる
 * - 社員番号の無い人（委託の FR 宮本など）は、社員番号のある人のあとに、渡された順（コース順）のまま
 * - 同じ社員番号どうし・担当者のいない予定どうしは渡された順のまま
 * - 2026-12-22 上田さん「並びって社員番号順だよね？」→「全員を社員番号順」
 *   （それまではコース番号順で、コース番号の無い大阪の人は名簿に登録した順になっていた）
 */
export function orderStaffByEmployeeCode<T extends DivisionTiered>(list: T[], codeOf: (staffId: number) => string | null | undefined): T[] {
  const hasStaff = (s: T) => s.staff_id !== null && s.staff_id !== undefined;
  const tier = divisionTier;
  const code = (s: T): number | null => (hasStaff(s) ? codeRank(codeOf(Number(s.staff_id))) : null);
  return list
    .map((s, i) => ({ s, i, t: tier(s), c: code(s) }))
    .sort((a, b) => {
      if (a.t !== b.t) return a.t - b.t;
      if (a.t !== 4) {
        if (a.c !== null && b.c !== null && a.c !== b.c) return a.c - b.c;
        if (a.c !== null && b.c === null) return -1;
        if (a.c === null && b.c !== null) return 1;
      }
      return a.i - b.i;
    })
    .map(x => x.s);
}
