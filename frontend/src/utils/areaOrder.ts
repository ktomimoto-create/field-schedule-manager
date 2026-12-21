/**
 * 人の枠（人ごとにまとめる表示）の「回るエリア」の札の並び。拠点から近い順にする
 * （2026-12-21 上田さん「エリアの並び方は、東京本社を中心に近い区から順にして。県別は23区、都下、神奈川、千葉、埼玉としてそのあとは近い県順で。西も大阪支社から近いところ順で」）。
 *
 * - 東: 23区 → 東京都下 → 神奈川県 → 千葉県 → 埼玉県。そのあとの県は、本社にいちばん近い物件のある県から順
 * - 西: 大阪支店にいちばん近い物件のある県から順
 * - 同じ県の中は、物件が拠点に近いエリアから順
 * - 場所（物件の位置）が分からないエリアは県の最後に今の順のまま。県の中が全部分からなければ、その県は最後
 */
export const EAST_PREF_FIRST = ['23区', '東京都下', '神奈川県', '千葉県', '埼玉県'] as const;

export type PlaceOrderItem = {
  /** 県の名前（placeTone の prefLabel: 23区・東京都下・神奈川県・大阪府…） */
  prefLabel: string;
  /** 拠点からいちばん近い物件までの距離（m）。分からなければ null */
  dist: number | null;
};

const orNone = (d: number | null | undefined) => (d === null || d === undefined || !Number.isFinite(d) ? Infinity : d);

export const orderPlaces = <T extends PlaceOrderItem>(items: T[], branch: 'tokyo' | 'osaka'): T[] => {
  const prefMin = new Map<string, number>();
  for (const it of items) prefMin.set(it.prefLabel, Math.min(prefMin.get(it.prefLabel) ?? Infinity, orNone(it.dist)));
  const firstRank = (pref: string) => {
    if (branch !== 'tokyo') return EAST_PREF_FIRST.length;
    const i = (EAST_PREF_FIRST as readonly string[]).indexOf(pref);
    return i >= 0 ? i : EAST_PREF_FIRST.length;
  };
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => {
      const ra = firstRank(a.it.prefLabel);
      const rb = firstRank(b.it.prefLabel);
      if (ra !== rb) return ra - rb;
      if (a.it.prefLabel !== b.it.prefLabel) {
        const da = prefMin.get(a.it.prefLabel) ?? Infinity;
        const db = prefMin.get(b.it.prefLabel) ?? Infinity;
        if (da !== db) return da - db;
        // 距離が同じ（どちらも分からない）県は、先に出てきた県から
        const fa = items.findIndex(x => x.prefLabel === a.it.prefLabel);
        const fb = items.findIndex(x => x.prefLabel === b.it.prefLabel);
        return fa - fb;
      }
      const da = orNone(a.it.dist);
      const db = orNone(b.it.dist);
      if (da !== db) return da - db;
      return a.i - b.i;
    })
    .map(x => x.it);
};
