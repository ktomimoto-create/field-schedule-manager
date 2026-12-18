/**
 * 担当の欄に出す名前を行に分ける（2026-12-18 上田さん）。
 * - 文字の大きさは全員同じ（人によって大きさを変えない）。7 文字までは 1 行
 * - 外国の方の名前を想定し、「・」（半角の「･」も）があれば、そこで 2 行に折る。「・」は 1 行目の終わりに残す
 * - 「・」が先頭・末尾にしかないときは折らない
 */
export function personNameLines(name: string): string[] {
  const n = (name || '').trim();
  const i = n.search(/[・･]/);
  if (i <= 0 || i >= n.length - 1) return [n];
  return [n.slice(0, i + 1), n.slice(i + 1).trim()];
}
