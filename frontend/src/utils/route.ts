import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toHalfWidth, type Schedule } from '../types';
import { fetchAddressesByUnit, geocodeAddress, lookupAddress, type LatLng } from './geocode';
import { parseTimeSlot } from './scheduleDisplay';
import { BRANCH_OFFICES, type BranchId } from './branchArea';

// 訪問の順番と移動時間の見積もり。
// 1 件の作業は 60 分（TIME に所要時間が入っていればその時間）。移動は「物件どうしの距離から出した通常の所要時間 ＋ 10 分」。
// 通常の所要時間は直線距離からの見込み（道路・線路の地図は使わない）:
//   車      … 直線 × 1.3 を道のりとし、10km までは時速 25km（都内の一般道）、それを超える分は時速 45km（高速・幹線）
//   電車・徒歩 … 1km 未満は歩き（直線 × 1.3 を時速 4.8km）。それ以上は駅までの歩き 10 分＋待ち 5 分＋電車（直線 × 1.3 を時速 30km）
// 近い物件どうし: 100m 以内（と同じ団地の別の棟）は同じ場所として重ね、200m 以内は隣として歩きの時間だけ（余裕の 10 分は足さない）

export const WORK_MIN = 60;

/** TIME（time_limit）を所要時間（分）として読む。「90」「90分」「1.5h」「1:30」「1時間30分」など。
 *  数だけで 10 以下なら時間（「2」＝ 2 時間）、それより大きければ分。読めなければ null */
export const parseWorkMin = (v: string | null | undefined): number | null => {
  const t = toHalfWidth(v || '').replace(/[．。]/g, '.').trim().toLowerCase().replace(/\s+/g, '');
  if (!t) return null;
  let min: number | null = null;
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^(\d+):(\d{1,2})$/))) min = Number(m[1]) * 60 + Number(m[2]);
  else if ((m = t.match(/^(\d+(?:\.\d+)?)(?:h|hr|時間)(?:(\d+)(?:m|min|分)?)?$/))) min = Number(m[1]) * 60 + Number(m[2] || 0);
  else if ((m = t.match(/^(\d+)(?:m|min|分)$/))) min = Number(m[1]);
  else if ((m = t.match(/^(\d+(?:\.\d+)?)$/))) min = Number(m[1]) <= 10 ? Number(m[1]) * 60 : Number(m[1]);
  if (min == null || !Number.isFinite(min) || min <= 0) return null;
  return Math.min(12 * 60, Math.max(5, Math.round(min)));
};

/** 1 件の作業時間（分）。TIME に所要時間が入っていればそれ、無ければ 60 分 */
export const workMinOf = (s: Pick<Schedule, 'time_limit'>): number => parseWorkMin(s.time_limit) ?? WORK_MIN;
export const MOVE_BUFFER_MIN = 10;
const ROAD_FACTOR = 1.3;
const CAR_KMH = 25;
/** 道のり 10km を超える分は高速・幹線道路を使うとして時速 45km */
const CAR_CITY_KM = 10;
const CAR_FAR_KMH = 45;
const WALK_KMH = 4.8;
const TRAIN_KMH = 30;
const WALK_ONLY_KM = 1;
/** 位置が分からないときの移動（通常 15 分 ＋ 10 分） */
export const MOVE_UNKNOWN_MIN = 15 + MOVE_BUFFER_MIN;

/** 移動の手段: 車両を使う人は車、それ以外は電車・バスと歩き */
export type TravelMode = 'car' | 'transit';
/** 1 区間の移動のしかた（アイコンの出し分けに使う） */
export type LegKind = 'car' | 'train' | 'walk' | 'same' | 'unknown';

const distanceKm = (a: LatLng, b: LatLng) => {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** 同じ場所とみなして重ねる距離 */
const SAME_SITE_KM = 0.1;
/** 隣とみなし、移動に余裕の 10 分を足さない距離（車の人もこの距離は歩く） */
const NEXT_DOOR_KM = 0.2;
/** 同じ場所とみなす（100m 以内） */
export const isSameSite = (a: LatLng | null | undefined, b: LatLng | null | undefined) => !!a && !!b && distanceKm(a, b) < SAME_SITE_KM;
/** 歩いて回れる近さ（同じ団地の別の棟など） */
export const isNearSite = (a: LatLng | null | undefined, b: LatLng | null | undefined) => !!a && !!b && distanceKm(a, b) < WALK_ONLY_KM;

/** a → b の移動（分は余裕の 10 分を含む）。どちらかの位置が分からなければ 25 分 */
export const travelLeg = (a: LatLng | null | undefined, b: LatLng | null | undefined, mode: TravelMode): { min: number; kind: LegKind } => {
  if (!a || !b) return { min: MOVE_UNKNOWN_MIN, kind: 'unknown' };
  if (isSameSite(a, b)) return { min: 0, kind: 'same' }; // 同じ建物（A/B/C 制御など）は移動なし
  const road = distanceKm(a, b) * ROAD_FACTOR;
  // 隣（200m 以内）は歩きの時間だけ。余裕の 10 分は足さない
  if (road / ROAD_FACTOR < NEXT_DOOR_KM) return { min: Math.max(1, Math.round((road / WALK_KMH) * 60)), kind: 'walk' };
  if (mode === 'car') {
    const drive = (Math.min(road, CAR_CITY_KM) / CAR_KMH + Math.max(0, road - CAR_CITY_KM) / CAR_FAR_KMH) * 60;
    return { min: Math.max(5, Math.round(drive)) + MOVE_BUFFER_MIN, kind: 'car' };
  }
  if (road / ROAD_FACTOR < WALK_ONLY_KM) return { min: Math.max(3, Math.round((road / WALK_KMH) * 60)) + MOVE_BUFFER_MIN, kind: 'walk' };
  return { min: 10 + 5 + Math.round((road / TRAIN_KMH) * 60) + MOVE_BUFFER_MIN, kind: 'train' };
};
export const travelMin = (a: LatLng | null | undefined, b: LatLng | null | undefined, mode: TravelMode) => travelLeg(a, b, mode).min;

/** その人のその日の移動手段。予定の「交通手段」に車とあれば車、電車・徒歩・バスとあれば電車、無ければ車両の基本利用者かどうか */
export const travelModeOf = (items: Schedule[], usesVehicle: boolean): TravelMode => {
  const t = items.map(s => s.transport || '').join(' ');
  if (/電車|徒歩|バス|公共/.test(t)) return 'transit';
  if (/車|社用|カー/.test(t)) return 'car';
  return usesVehicle ? 'car' : 'transit';
};

const unitOf = (s: Schedule) => (s.unit_number || '').trim();

/** 出動する拠点。出動の記録に位置が無いとき、1 件目はここから移動する（既定は東京・岩本町） */
export const HOME_BASE_ADDRESS = '東京都千代田区岩本町2丁目10-1';
/** 既定と違う拠点から出る人（苗字 → 住所） */
const HOME_BASE_BY_SURNAME: Record<string, string> = {
  畦崎: '神奈川県横浜市港北区北新横浜1丁目4-7',
  小山: '神奈川県横浜市港北区北新横浜1丁目4-7',
  高橋: '神奈川県横浜市港北区北新横浜1丁目4-7',
};
/** 担当の名前 → 出動する拠点の位置（分かるまで null） */
/** その人の拠点（北新横浜の人は横浜支店、それ以外は東京本社）。大阪の人は呼ぶ側で大阪支店にする */
export const homeBranchIdOf = (staffName: string): BranchId => {
  const surname = staffName.trim().split(/\s+/)[0];
  return HOME_BASE_BY_SURNAME[surname] ? 'yokohama' : 'honsha';
};

export const useHomeBase = (): ((staffName: string) => LatLng | null) => {
  const [pos, setPos] = useState<Record<string, LatLng | null>>({});
  useEffect(() => {
    let cancelled = false;
    const addrs = [...new Set([HOME_BASE_ADDRESS, ...Object.values(HOME_BASE_BY_SURNAME)])];
    void Promise.all(addrs.map(async a => [a, await geocodeAddress(a)] as const)).then(list => {
      if (!cancelled) setPos(Object.fromEntries(list));
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return useCallback(
    (staffName: string) => {
      const surname = staffName.trim().split(/\s+/)[0];
      return pos[HOME_BASE_BY_SURNAME[surname] ?? HOME_BASE_ADDRESS] ?? null;
    },
    [pos]
  );
};

/** 拠点（支店）の位置。BRANCH_OFFICES の住所から引く（分かったものから返す） */
export const useBranchBase = (): ((id: BranchId) => LatLng | null) => {
  const [pos, setPos] = useState<Partial<Record<BranchId, LatLng | null>>>({});
  useEffect(() => {
    let cancelled = false;
    void Promise.all(BRANCH_OFFICES.map(async b => [b.id, await geocodeAddress(b.geocode)] as const)).then(list => {
      if (!cancelled) setPos(Object.fromEntries(list));
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return useCallback((id: BranchId) => pos[id] ?? null, [pos]);
};

/** 物件名から（A制御）などの括弧書き・末尾の①②／A制御／B棟／５号棟・１３号棟・空白を外したもの。
 *  同じなら同じ敷地とみなす（同じ団地の別の棟も重ねて、移動なしにする。住所が無い新築でも移動なしにする） */
export const siteKey = (s: Schedule) =>
  (s.property_name || '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[①-⑳]+$/u, '')
    .replace(/\s*[A-ZＡ-Ｚa-z0-9０-９]*(制御|号棟|棟)$/u, '')
    .replace(/\s/g, '');
export const sameBuilding = (a: Schedule | null | undefined, b: Schedule) => !!a && !!siteKey(b) && siteKey(a) === siteKey(b);

/** 住所を同時に調べる数（1 件 1〜10 秒かかるので、1 件ずつだと 20 件で数分になることがある） */
const GEOCODE_PARALLEL = 4;

/** 号機 → 位置（物件マスタの住所 → 国土地理院）。分かったものから少しずつ返す。
 *  住所が無い・見つからない号機は null、つながらず調べられなかった号機は入れない */
export const useSitePositions = (schedules: Schedule[]) => {
  const [pos, setPos] = useState<Record<string, LatLng | null>>({});
  const unitsKey = useMemo(() => [...new Set(schedules.map(unitOf).filter(Boolean))].sort().join(','), [schedules]);
  // 号機 → 予定の物件名（物件マスタと食い違う号機の住所は使わない）
  const namesRef = useRef<Record<string, string>>({});
  namesRef.current = Object.fromEntries(schedules.filter(x => unitOf(x)).map(x => [unitOf(x), x.property_name || '']));
  useEffect(() => {
    if (!unitsKey) return;
    let cancelled = false;
    (async () => {
      const units = unitsKey.split(',');
      const addr = await fetchAddressesByUnit(units, namesRef.current).catch(() => ({} as Record<string, string>));
      let batch: Record<string, LatLng | null> = {};
      let next = 0;
      let done = 0;
      const work = async () => {
        while (next < units.length && !cancelled) {
          const u = units[next++];
          const p = addr[u] ? await lookupAddress(addr[u]) : null;
          if (cancelled) return;
          if (p !== undefined) batch[u] = p;
          done++;
          if (Object.keys(batch).length >= 10 || done === units.length) {
            const b = batch;
            batch = {};
            setPos(prev => ({ ...prev, ...b }));
          }
        }
      };
      await Promise.all(Array.from({ length: GEOCODE_PARALLEL }, work));
    })();
    return () => {
      cancelled = true;
    };
  }, [unitsKey]);
  return pos;
};

/** 今の順番で回ったときの移動時間の合計（分。出動の位置が分からなければ 1 件目は 25 分） */
export const totalTravel = (items: Schedule[], posOf: (s: Schedule) => LatLng | null, base: LatLng | null, mode: TravelMode) => {
  let sum = 0;
  let prev = base;
  let prevS: Schedule | null = null;
  items.forEach(s => {
    const p = posOf(s);
    sum += sameBuilding(prevS, s) ? 0 : travelMin(prev, p, mode);
    prev = p ?? prev;
    prevS = s;
  });
  return sum;
};

/** 距離の近い順に並べ替える（時間指定は守る）。
 *  出動の位置（分かれば）から始めて、次に行ける訪問のうち作業を始められる時刻がいちばん早いもの（＝近いもの）を選ぶ。
 *  午前の時刻指定・AM 指定があればそれを 1 件目にし、締切（〜迄・時刻指定・AM/PM の終わり）が迫っている訪問は先に回す。時刻指定の無い、位置が分からない訪問は最後に今の順番のまま */
export const planRoute = (items: Schedule[], posOf: (s: Schedule) => LatLng | null, base: LatLng | null, departMin: number, mode: TravelMode): Schedule[] => {
  // 位置が分からない訪問も、時刻指定があれば時刻どおりに入れる（指定の無いものは最後に今の順番のまま）
  const known = items.filter(s => posOf(s) || parseTimeSlot(s.target_time));
  const unknown = items.filter(s => !posOf(s) && !parseTimeSlot(s.target_time));
  const out: Schedule[] = [];
  let t = departMin;
  let here: LatLng | null = base;
  const rest = [...known];
  let lunch = false;
  while (rest.length) {
    // 昼休憩 60 分（12:00 を過ぎて手が空いたところで取る）
    if (!lunch && t >= 12 * 60) {
      t += 60;
      lunch = true;
    }
    const cand = rest.map((s, idx) => {
      const slot = parseTimeSlot(s.target_time);
      const move = here ? travelMin(here, posOf(s), mode) : MOVE_UNKNOWN_MIN;
      const arrive = t + move;
      const earliest = slot && slot.kind !== 'until' ? slot.from : 0;
      const start = Math.max(arrive, earliest);
      const deadline = !slot ? Infinity : slot.kind === 'at' ? slot.from : slot.to;
      const slack = deadline - (slot?.kind === 'until' || slot?.kind === 'band' ? start + workMinOf(s) : start);
      return { s, idx, move, start, deadline, slack };
    });
    // 1 件目: 午前の時刻指定（10:00 など）や AM 指定があれば、いちばん早い指定のものから（その前に入れる予定が無い限り 1 件目）
    if (out.length === 0) {
      const morning = cand
        .map(c => ({ c, slot: parseTimeSlot(c.s.target_time) }))
        .filter(x => x.slot && x.slot.kind !== 'until' && x.slot.from <= 12 * 60)
        .sort((a, b) => a.slot!.from - b.slot!.from || a.c.move - b.c.move || a.c.idx - b.c.idx);
      if (morning.length) {
        const first = morning[0].c;
        out.push(first.s);
        rest.splice(first.idx, 1);
        t = first.start + workMinOf(first.s);
        here = posOf(first.s) ?? here;
        continue;
      }
    }
    const urgent = cand.filter(c => c.deadline < Infinity && c.slack < workMinOf(c.s) + MOVE_UNKNOWN_MIN).sort((a, b) => a.deadline - b.deadline);
    // 出動の位置が分からない 1 件目は、締切の早いもの → 今の順番の先頭
    const pick = urgent[0]
      ?? (here ? [...cand].sort((a, b) => a.start - b.start || a.move - b.move || a.idx - b.idx)[0]
        : [...cand].sort((a, b) => a.deadline - b.deadline || a.idx - b.idx)[0]);
    out.push(pick.s);
    rest.splice(pick.idx, 1);
    t = pick.start + workMinOf(pick.s);
    here = posOf(pick.s) ?? here;
  }
  return [...out, ...unknown];
};
