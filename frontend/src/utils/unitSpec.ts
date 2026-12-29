import { isAddedBox } from './addedSchedule';
import { isSamePropertyName } from './propertyName';
import type { Schedule } from '../types';

// 予定のタイプ・BOX が空のとき、号機から物件マスタの値を出す（読むだけ。予定には書き込まない）。
// 予定のタイプ・BOX は、画面で依頼番号・号機を入れたときだけ補われ、行動予定表から取り込んだ予定はシートの値のままで
// 空が多い（2026-12-28 上田さん「BOXとかタイプって自動で引っ張らなかったっけ？」）。
// 号機のタイプ・BOX はほとんど変わらないので、読んだ値は端末に覚えて、同じ号機を何度も読まない（通信量のため）。

/** 物件マスタの 1 号機分（t: タイプ、b: BOX 数、n: 物件名） */
export interface UnitSpec {
  t: string;
  b: string;
  n: string;
}

export interface MasterRow {
  unit_number: string;
  model_type: string | null;
  box_count: number | null;
  property_name: string | null;
}

export const toUnitSpec = (r: MasterRow): UnitSpec => ({
  t: (r.model_type || '').trim(),
  b: r.box_count ? String(r.box_count) : '', // 0 は「分からない」なので出さない（依頼番号からの補完と同じ）
  n: (r.property_name || '').trim(),
});

type SpecSource = Pick<Schedule, 'type' | 'box' | 'unit_number' | 'property_name'>;

const unitOf = (s: SpecSource): string => (s.unit_number || '').trim();
/** 号機として引ける形か（列がずれて物件名が入った行などは引かない） */
const isUnitNumber = (u: string): boolean => /^[0-9A-Za-z-]{1,12}$/.test(u);

/** 物件マスタを見に行く号機（タイプか BOX が空の予定だけ） */
export const unitsNeedingSpec = (schedules: SpecSource[]): string[] => {
  const units = new Set<string>();
  for (const s of schedules) {
    const u = unitOf(s);
    if (!isUnitNumber(u)) continue;
    if ((s.type || '').trim() && (s.box || '').trim() && !isAddedBox(s.box)) continue;
    units.add(u);
  }
  return [...units].sort();
};

export interface TypeBox {
  type: string;
  /** 画面に出す BOX 数（「追加」の印は出さない） */
  box: string;
  typeFromMaster: boolean;
  boxFromMaster: boolean;
}

/** 物件名が決まっていない予定（「（物件名なし）」など）は、号機だけで引く */
const realName = (n: string | null | undefined): string => (/^（物件名/.test((n || '').trim()) ? '' : n || '');

/** 予定のタイプ・BOX。予定に入っている値が先で、空のところだけ物件マスタの値。
 *  物件名が食い違う号機（打ち間違い）は、別の物件の値を出さない */
export const typeBoxOf = (s: SpecSource, spec: UnitSpec | undefined): TypeBox => {
  const type = (s.type || '').trim();
  const box = isAddedBox(s.box) ? '' : (s.box || '').trim();
  const m = spec && isSamePropertyName(realName(s.property_name), spec.n) ? spec : undefined;
  return {
    type: type || m?.t || '',
    box: box || m?.b || '',
    typeFromMaster: !type && !!m?.t,
    boxFromMaster: !box && !!m?.b,
  };
};

/** コピー・Excel・印刷に出す値。BOX の「追加」は、行動予定表へ貼り戻すときの印なのでそのまま残す */
export const typeBoxForExport = (s: SpecSource, tb: TypeBox): { type: string; box: string } => ({
  type: tb.type,
  box: isAddedBox(s.box) ? (s.box || '').trim() : tb.box,
});

const KEEP_MS = 30 * 24 * 60 * 60_000; // 端末に覚えておく日数（物件マスタを入れ替えたら、長くてもこの日数で新しくなる）
const UNKNOWN_MS = 10 * 60_000; // マスタに無い号機・値が空の号機・読めなかった号機を、もう一度見に行くまで
const CHUNK = 100;

interface StoreDeps {
  read: (units: string[]) => Promise<MasterRow[]>;
  load: () => string | null;
  save: (v: string) => void;
  now?: () => number;
}

/** 号機ごとの物件マスタの値の置き場。同じときに頼まれた号機は 1 回にまとめて読む */
export const createUnitSpecStore = ({ read, load, save, now = Date.now }: StoreDeps) => {
  const known = new Map<string, UnitSpec & { at: number }>();
  const retryAt = new Map<string, number>();
  const waiting = new Set<string>();
  const listeners = new Set<() => void>();
  let version = 0;
  let running: Promise<void> | null = null;

  try {
    const saved = JSON.parse(load() || '{}') as Record<string, [string, string, string, number]>;
    for (const [u, [t, b, n, at]] of Object.entries(saved)) if (now() - at < KEEP_MS) known.set(u, { t, b, n, at });
  } catch { /* 壊れていたら読み直す */ }

  // マスタに足されたばかりの物件は BOX が空で、あとの同期で入る。空のまま覚え込まない
  const complete = (u: string) => {
    const s = known.get(u);
    return !!s && !!s.t && !!s.b;
  };

  const persist = () => {
    try {
      save(JSON.stringify(Object.fromEntries([...known].map(([u, s]) => [u, [s.t, s.b, s.n, s.at]]))));
    } catch { /* 保存できなくても動く */ }
  };

  const run = async () => {
    await Promise.resolve(); // 同じ描画のなかで頼まれた分をまとめる
    while (waiting.size > 0) {
      const units = [...waiting].slice(0, CHUNK);
      let found = false;
      try {
        for (const r of await read(units)) {
          known.set(r.unit_number, { ...toUnitSpec(r), at: now() });
          found = true;
        }
      } catch { /* 読めなければ空のまま。しばらくしてから見に行く */ }
      for (const u of units) {
        waiting.delete(u);
        if (!complete(u)) retryAt.set(u, now() + UNKNOWN_MS);
      }
      if (found) {
        persist();
        version++;
        listeners.forEach(f => f());
      }
    }
  };

  return {
    get: (unit: string | null | undefined): UnitSpec | undefined => known.get((unit || '').trim()),
    /** まだ知らない号機を読む。読み終わると解決する（失敗しても投げない） */
    request: (units: string[]): Promise<void> => {
      for (const u of units) if (!complete(u) && (retryAt.get(u) ?? 0) <= now()) waiting.add(u);
      if (waiting.size === 0) return running ?? Promise.resolve();
      running ??= run().finally(() => { running = null; });
      return running;
    },
    subscribe: (f: () => void) => {
      listeners.add(f);
      return () => { listeners.delete(f); };
    },
    version: () => version,
  };
};
