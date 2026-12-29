import type { Schedule } from '../types';
import { readAssigneeInput } from './assigneeInput';
import { normalizeForSearch } from './peoplePicker';

/**
 * 名簿に無い委託先の名前（大阪の「ALSOK大阪」「ALSOK福岡」など）。
 * 2026-12-29 上田さん「委託としてALSOK大阪を次も使えるように登録する、はできる？」「大阪はALSOK系を行動予定に出してる」
 * → 登録の手間なしで、最近の予定で使った名前を対応者の候補に出す。ALSOK の書き方は「ALSOK＋地域名」にそろえる
 */

// 「sok大阪」「SOK大阪」「ALSOk大阪」「AALSOK福岡」「ＡＬＳＯＫ 大阪」。後ろに英字が続く名前（Sokolov など）は別のもの
const ALSOK = /^(?:[AＡ]+[LＬ])?[SＳ][OＯ][KＫ](?![A-Za-zＡ-Ｚａ-ｚ])[\s\u3000]*/i;

export const isAlsokName = (name: string | null | undefined): boolean => ALSOK.test((name || '').trim());

/** 入力した対応者の名前の書き方をそろえる。ALSOK 以外は前後の空白を取るだけ */
export const tidyConsignName = (name: string | null | undefined): string => (name || '').trim().replace(ALSOK, 'ALSOK');

type Row = Pick<Schedule, 'staff_id' | 'staff_name' | 'division' | 'date'>;

/**
 * 予定で使った委託先の名前（区分が委託で、名簿に無い名前）。よく使う順。
 * 大文字・小文字、全角・半角だけが違う名前は 1 つにまとめ、いちばん使った書き方で出す。「12/25へ」のような事由は出さない
 */
export function usedConsignNames(schedules: Row[]): string[] {
  const groups = new Map<string, { total: number; last: string; spell: Map<string, number> }>();
  for (const s of schedules) {
    if ((s.staff_id !== null && s.staff_id !== undefined) || (s.division || '').trim() !== '委託') continue;
    if (readAssigneeInput(s.staff_name).kind !== 'name') continue;
    const name = tidyConsignName(s.staff_name);
    const key = normalizeForSearch(name);
    const g = groups.get(key) ?? { total: 0, last: '', spell: new Map<string, number>() };
    g.total += 1;
    if ((s.date || '') > g.last) g.last = s.date;
    g.spell.set(name, (g.spell.get(name) ?? 0) + 1);
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => b.total - a.total || b.last.localeCompare(a.last))
    .map(g => [...g.spell.entries()].sort((a, b) => b[1] - a[1])[0][0]);
}
