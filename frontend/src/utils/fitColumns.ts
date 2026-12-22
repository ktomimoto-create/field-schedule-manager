/** 表の 1 列ぶん。base は広い画面での幅、min はこれより細くしない幅（px） */
export interface FitColumn {
  base: number;
  min: number;
}

/**
 * 表の列幅を、横スクロールが出ないように room（使える幅・px）に収める。
 * - 全部の base が収まるなら base のまま（広い画面では今までどおり。余りは表の幅 100% で各列に配られる）
 * - 収まらないときは、どの列も同じ割合で細くする。min に当たった列は min で止め、残りの列でさらに分け合う
 * - min の合計でも収まらない（とても狭い）ときは min のまま（そのときだけ横スクロールが出る）
 * - 2026-12-22 上田さん「100％でスクロール要らないようにしたい、画面の大きさにかかわらず（スマホは除く）。完了が右にスクロールしないといけなくて、それが嫌です」
 */
export function fitColumnWidths(cols: FitColumn[], room: number): number[] {
  const baseSum = cols.reduce((a, c) => a + c.base, 0);
  if (!(room > 0) || baseSum <= room) return cols.map(c => c.base);
  const frozen = new Array<boolean>(cols.length).fill(false);
  let scale = 1;
  for (let guard = 0; guard <= cols.length; guard++) {
    const frozenSum = cols.reduce((a, c, i) => a + (frozen[i] ? c.min : 0), 0);
    const activeBase = cols.reduce((a, c, i) => a + (frozen[i] ? 0 : c.base), 0);
    scale = activeBase > 0 ? Math.max(0, room - frozenSum) / activeBase : 0;
    let changed = false;
    cols.forEach((c, i) => {
      if (!frozen[i] && c.base * scale < c.min) {
        frozen[i] = true;
        changed = true;
      }
    });
    if (!changed) break;
  }
  return cols.map((c, i) => (frozen[i] ? c.min : Math.max(c.min, Math.floor(c.base * scale))));
}
