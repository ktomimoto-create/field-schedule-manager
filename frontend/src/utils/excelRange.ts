// 予定表の Excel を期間でまとめて出すときの日付の計算（2026-12-22 上田さん「Excelダウンロードって、期間指定で一括で取れるようになりません？」）

const toUtc = (ymd: string): number => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

const fromUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

const DAY_MS = 86_400_000;

/** from〜to の日付（YYYY-MM-DD）を古い順に。from > to なら入れ替える。上限 maxDays 日 */
export const datesBetween = (from: string, to: string, maxDays = 366): string[] => {
  let a = toUtc(from);
  let b = toUtc(to);
  if (Number.isNaN(a) || Number.isNaN(b)) return [];
  if (a > b) [a, b] = [b, a];
  const out: string[] = [];
  for (let t = a; t <= b && out.length < maxDays; t += DAY_MS) out.push(fromUtc(t));
  return out;
};

/** Excel の日付の通し番号（1900 年方式。1899-12-30 が 0） */
export const excelDateSerial = (ymd: string): number => Math.round((toUtc(ymd) - Date.UTC(1899, 11, 30)) / DAY_MS);

export type RangePreset = 'day' | 'week' | 'month';

/** よく使う期間: その日・その週（月曜〜日曜）・その月（1 日〜末日） */
export const presetRange = (preset: RangePreset, base: string): { from: string; to: string } => {
  const t = toUtc(base);
  if (preset === 'day') return { from: base, to: base };
  if (preset === 'week') {
    const dow = new Date(t).getUTCDay(); // 0=日
    const mon = t - ((dow + 6) % 7) * DAY_MS;
    return { from: fromUtc(mon), to: fromUtc(mon + 6 * DAY_MS) };
  }
  const d = new Date(t);
  const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const last = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0);
  return { from: fromUtc(first), to: fromUtc(last) };
};

/** ファイル名の期間の部分（1 日ならその日、複数日なら「from〜to」） */
export const rangeFileLabel = (from: string, to: string): string => {
  const ds = datesBetween(from, to);
  if (ds.length <= 1) return ds[0] ?? from;
  return `${ds[0]}〜${ds[ds.length - 1]}`;
};
