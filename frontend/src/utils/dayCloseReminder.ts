// 予定完了確定の押し忘れを知らせる（2026-12-22 上田さん「完了確定が押されていない日を気づかせたい」
// 「管理者が必ず翌営業日には完了確定としているのが望ましい」→ 表の上の帯と通知の両方）。
// 締め切りは、予定の日の次の営業日（土日・祝日を飛ばす）の 10:00。過ぎても確定していない日を出す。
import { resolveScheduleBranch, type Branch, type Schedule } from '../types';
import { getHolidaySet } from './holidays';
import { findDayClose, type DayClose } from './dayClose';

/** 締め切りの時刻（翌営業日のこの時刻を過ぎたら知らせる） */
export const DAY_CLOSE_DEADLINE_HM = '10:00';
/** 完了確定を入れた日（2026-12-18）。これより前の日は確定の仕組みが無かったので数えない */
export const DAY_CLOSE_SINCE = '2026-12-18';

const pad2 = (n: number) => String(n).padStart(2, '0');
const addDays = (date: string, n: number): string => {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
};
const weekday = (date: string): number => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** 営業日か（土日・祝日でない） */
export const isBusinessDay = (date: string): boolean => {
  const w = weekday(date);
  if (w === 0 || w === 6) return false;
  return !getHolidaySet(date, date).has(date);
};

/** その日の次の営業日（金・土・日 → 月。祝日も飛ばす） */
export const nextBusinessDay = (date: string): string => {
  let d = addDays(date, 1);
  for (let i = 0; i < 30 && !isBusinessDay(d); i++) d = addDays(d, 1);
  return d;
};

/** 締め切りを過ぎたか（today・nowHm は JST） */
export const isDayClosePastDue = (date: string, today: string, nowHm: string): boolean => {
  const due = nextBusinessDay(date);
  if (today > due) return true;
  return today === due && nowHm >= DAY_CLOSE_DEADLINE_HM;
};

export interface OverdueDay {
  date: string;
  branch: Branch;
  /** その日の予定の件数（キャンセルを除く） */
  count: number;
}

/**
 * 締め切りを過ぎても完了確定していない日（古い順）。予定（キャンセル以外）がある日だけ。
 * branch を渡せばその拠点だけ。
 */
export const overdueDayCloses = (
  closes: DayClose[],
  schedules: Pick<Schedule, 'date' | 'status' | 'branch' | 'notes'>[],
  today: string,
  nowHm: string,
  branch?: Branch,
): OverdueDay[] => {
  const counts = new Map<string, number>();
  for (const s of schedules) {
    if (!s.date || s.status === 'cancelled') continue;
    if (s.date < DAY_CLOSE_SINCE || s.date >= today) continue;
    const b = resolveScheduleBranch(s as Schedule);
    if (branch && b !== branch) continue;
    const key = `${s.date}|${b}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const out: OverdueDay[] = [];
  for (const [key, count] of counts) {
    const [date, b] = key.split('|') as [string, Branch];
    if (findDayClose(closes, date, b)) continue;
    if (!isDayClosePastDue(date, today, nowHm)) continue;
    out.push({ date, branch: b, count });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.branch.localeCompare(b.branch));
};

/** 「12/19（金）」 */
export const dayCloseDateLabel = (date: string): string => {
  const [, m, d] = date.split('-').map(Number);
  return `${m}/${d}（${'日月火水木金土'[weekday(date)]}）`;
};
