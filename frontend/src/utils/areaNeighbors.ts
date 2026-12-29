import type { PlaceTone } from './placeTone';

// エリアの札を押したときに、そのエリアと隣の区・市を目立たせる（specification.md 55 章）。
// 隣の一覧は data/areaNeighborData.ts（国土数値情報の行政区域から作る。scripts/build_area_neighbors.py）

/**
 * エリアのキー（「23区|中野区」）。同じエリアの札は書き方が違っても同じキーにする。エリアが無ければ空
 * - ヶ と ケ をそろえる（保土ヶ谷区・保土ケ谷区）
 * - 「大阪市北区」「北足立郡伊奈町」のように市・郡が付いていれば外す
 */
export const placeKeyOf = (p: Pick<PlaceTone, 'prefLabel' | 'areaLabel'> | null | undefined): string => {
  const area = (p?.areaLabel || '').trim().replace(/ヶ/g, 'ケ')
    .replace(/^.+市(?=.+区$)/, '')
    .replace(/^.+郡(?=.+[町村]$)/, '');
  return p && area ? `${p.prefLabel}|${area}` : '';
};

export const areaNameOfKey = (key: string) => key.slice(key.indexOf('|') + 1);

export type AreaNeighborIndex = {
  /** 隣のエリアのキー（近い県から順ではなく、役所の一覧の順） */
  adjacent: Map<string, string[]>;
  /** 政令市・郡 → 中の区・町村 */
  members: Map<string, string[]>;
  /** 区・町村 → 市・郡 */
  parent: Map<string, string>;
};

export const parseNeighborData = (d: { NAMES: string; EDGES: string; GROUPS: string }): AreaNeighborIndex => {
  const keys = d.NAMES.split('\n').flatMap(line => {
    const i = line.indexOf(':');
    return line.slice(i + 1).split(',').map(n => `${line.slice(0, i)}|${n}`);
  });
  const lists: number[][] = keys.map(() => []);
  d.EDGES.split(' ').forEach((part, i) => {
    if (!part) return;
    for (const t of part.split(',')) {
      lists[i].push(Number(t));
      lists[Number(t)].push(i);
    }
  });
  const adjacent = new Map(keys.map((k, i) => [k, lists[i].sort((a, b) => a - b).map(j => keys[j])]));
  const members = new Map<string, string[]>();
  const parent = new Map<string, string>();
  for (const line of d.GROUPS.split('\n')) {
    const i = line.indexOf(':');
    const group = line.slice(0, i);
    const pref = group.slice(0, group.indexOf('|'));
    const list = line.slice(i + 1).split(',').filter(Boolean).map(n => `${pref}|${n}`);
    members.set(group, list);
    for (const m of list) parent.set(m, group);
  }
  return { adjacent, members, parent };
};

export type AreaNeighbors = {
  /** 目立たせる札のキー（隣のほか、市とその中の区どうしも入れる。予定のエリアは「横浜市」「港北区」の両方の書き方があるため） */
  keys: string[];
  /** 画面に書く隣の名前。中の区・町村を書くときは、その市・郡は書かない */
  names: string[];
};

export const neighborsOf = (key: string, index: AreaNeighborIndex): AreaNeighbors => {
  const adjacent = index.adjacent.get(key) ?? [];
  const own = [...(index.members.get(key) ?? []), index.parent.get(key) ?? ''].filter(Boolean);
  const set = new Set(adjacent);
  const names = adjacent.filter(k => !(index.members.get(k) ?? []).some(m => set.has(m))).map(areaNameOfKey);
  return { keys: [...new Set([...adjacent, ...own])], names };
};

let loading: Promise<AreaNeighborIndex> | null = null;
/** 隣の一覧を読む（押すまで読まない。約 30KB）。失敗したら次に押したときに読み直す */
export const loadAreaNeighbors = (): Promise<AreaNeighborIndex> => {
  loading ??= import('../data/areaNeighborData').then(parseNeighborData).catch(e => {
    loading = null;
    throw e;
  });
  return loading;
};

const sel = (key: string) => `[data-place="${key.replace(/["\\]/g, '\\$&')}"]`;

/** 札の見た目を切り替える CSS。月間予定は 1 か月で約 3,700 行あるので、行は描き直さず、札の data-place で当てる */
export const areaFocusCss = (key: string, neighborKeys: string[]): string => {
  const near = neighborKeys.filter(k => k !== key).map(sel);
  return [
    `[data-place]:not(${[sel(key), ...near].join(',')}){opacity:.3}`,
    `${sel(key)}{background:color-mix(in srgb,var(--place-color) 38%,var(--bg-secondary));border-color:var(--place-color);box-shadow:var(--focus-ring,0 0 0 2px) var(--place-color)}`,
    near.length ? `${near.join(',')}{background:color-mix(in srgb,var(--place-color) 24%,var(--bg-secondary));border-color:var(--place-color);box-shadow:var(--focus-ring,0 0 0 2px) color-mix(in srgb,var(--place-color) 35%,transparent)}` : '',
  ].join('\n');
};
