import type { Schedule } from '../types';
import { isFinishedSchedule } from './finishedOrder';

/**
 * 表の「人ごとにまとめる」表示（2026-12-21 上田さん「人は 1 枠一番左で、予定がその枠の中で並ぶ」）。
 * 表の並び（いつもの順）で、続いて並ぶ同じ人の予定を 1 つの枠にまとめる。
 * - 人の決め方: 担当の ID → 担当の名前（委託の会社名など）→ どちらも無ければ「担当なし」
 * - キャンセルの予定は、担当にかかわらず「キャンセル」の枠（いつもの順では一番下に並ぶ）
 * - 進み具合は、キャンセルを除いた予定のうち、結果が完了・NG の件数
 */
export interface PersonBlock {
  /** 枠の最初の行の番号（表の行の並びの番号） */
  start: number;
  /** 枠に入る行の数 */
  size: number;
  kind: 'staff' | 'name' | 'none' | 'cancel';
  staffId: number | null;
  /** 枠に出す名前（担当の ID があるときは予定の担当の名前。無ければ空） */
  name: string;
  /** キャンセルを除いた件数 */
  total: number;
  /** 終わった件数（完了・NG） */
  done: number;
}

type Row = Pick<Schedule, 'staff_id' | 'staff_name' | 'status' | 'result'>;

const isCancelledRow = (s: Row): boolean => s.status === 'cancelled' || (s.result || '').trim() === 'キャンセル';

const keyOf = (s: Row): { key: string; kind: PersonBlock['kind']; staffId: number | null; name: string } => {
  if (isCancelledRow(s)) return { key: 'cancel', kind: 'cancel', staffId: null, name: '' };
  if (s.staff_id !== null && s.staff_id !== undefined) {
    return { key: `id:${s.staff_id}`, kind: 'staff', staffId: Number(s.staff_id), name: (s.staff_name || '').trim() };
  }
  const name = (s.staff_name || '').trim();
  if (name) return { key: `name:${name}`, kind: 'name', staffId: null, name };
  return { key: 'none', kind: 'none', staffId: null, name: '' };
};

/**
 * 枠の名前をまとめて直すときの、直す予定（2026-12-29 上田さん「対応者側で変えたいな、4つ変えるの面倒」）。
 * 名簿に無い名前の枠（委託の「ALSOK大阪」など）だけ。名簿の人の名前は名簿で決まるので、ここでは直さない
 */
export const blockRenameTargets = <T extends { id?: unknown }>(rows: T[], b: Pick<PersonBlock, 'start' | 'size' | 'kind'>): (T & { id: number })[] =>
  b.kind === 'name' ? rows.slice(b.start, b.start + b.size).filter((s): s is T & { id: number } => typeof s.id === 'number') : [];

export function personBlocks(rows: Row[]): PersonBlock[] {
  const out: PersonBlock[] = [];
  let prevKey: string | null = null;
  rows.forEach((s, i) => {
    const k = keyOf(s);
    const cancelled = isCancelledRow(s);
    const finished = !cancelled && isFinishedSchedule(s);
    if (k.key === prevKey && out.length) {
      const b = out[out.length - 1];
      b.size += 1;
      if (!cancelled) b.total += 1;
      if (finished) b.done += 1;
      if (!b.name && k.name) b.name = k.name;
      return;
    }
    prevKey = k.key;
    out.push({ start: i, size: 1, kind: k.kind, staffId: k.staffId, name: k.name, total: cancelled ? 0 : 1, done: finished ? 1 : 0 });
  });
  return out;
}
