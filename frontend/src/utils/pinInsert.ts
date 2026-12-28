// 動態マップで、立てたピンを「3 のあと」に回したらどうなるか（specification.md 58 章）。副作用なし。
// 2026-12-28 上田さん「3を押したら、3の後だとこうなるルートみたいな表現はできる？」
import type { LatLng } from './geocode';
import { isSameSite, travelLeg, type TravelMode } from './route';

export interface PinStop<T> {
  /** 地図のピンの番号（1 始まり） */
  no: number;
  /** 位置が分からない訪問は null（順路の線と同じく飛ばす） */
  ll: LatLng | null;
  /** もう終わった・作業中（この訪問より前には入れられない） */
  begun: boolean;
  item: T;
}

export interface PinInsert<T> {
  prev: PinStop<T> & { ll: LatLng };
  /** ピンのあとに行く訪問。最後に回るなら null */
  next: (PinStop<T> & { ll: LatLng }) | null;
  /** 変わらない順路（はじめ → prev、next → 終わり） */
  before: LatLng[];
  after: LatLng[];
  /** 移動の見込み（分） */
  toPin: number;
  fromPin: number | null;
  /** 増える移動（分）。作業の時間は含まない */
  addMove: number;
}

const pathOf = (stops: { ll: LatLng }[]): LatLng[] => {
  const out: LatLng[] = [];
  for (const s of stops) if (!isSameSite(out[out.length - 1], s.ll)) out.push(s.ll);
  return out;
};

/** afterNo 番のあとにピンを入れる。'begun' = あとの訪問をもう始めているので入れられない。null = その番号が無い・位置が分からない */
export const insertPinAfter = <T>(stops: PinStop<T>[], afterNo: number, pin: LatLng, mode: TravelMode): PinInsert<T> | 'begun' | null => {
  const known = stops.filter((s): s is PinStop<T> & { ll: LatLng } => !!s.ll);
  const i = known.findIndex(s => s.no === afterNo);
  if (i < 0) return null;
  if (stops.some(s => s.no > afterNo && s.begun)) return 'begun';
  const prev = known[i];
  const next = known[i + 1] ?? null;
  const toPin = travelLeg(prev.ll, pin, mode).min;
  const fromPin = next ? travelLeg(pin, next.ll, mode).min : null;
  const now = next ? travelLeg(prev.ll, next.ll, mode).min : 0;
  return {
    prev,
    next,
    before: pathOf(known.slice(0, i + 1)),
    after: pathOf(known.slice(i + 1)),
    toPin,
    fromPin,
    addMove: Math.max(0, toPin + (fromPin ?? 0) - now),
  };
};
