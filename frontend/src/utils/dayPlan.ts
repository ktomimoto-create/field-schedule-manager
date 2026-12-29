import { useMemo } from 'react';
import { resolveStaffBranch, type Schedule, type Staff } from '../types';
import { jstHm, type FeEvent } from './feEvents';
import type { LatLng } from './geocode';
import { homeBranchIdOf, isNearSite, isSameSite, MOVE_BUFFER_MIN, sameBuilding, travelLeg, travelModeOf, useBranchBase, useHomeBase, useSitePositions, workMinOf, type LegKind, type TravelMode } from './route';
import { useTrafficMin } from './trafficTravel';
import { branchesOfPref, pickBranch, prefNameOfPlace, type BranchId } from './branchArea';
import { usePlaceLabel } from './usePlaceLabel';
import { hmToMin, parseTimeSlot } from './scheduleDisplay';
import { useFunnaviReservations, usesVehicle, type FunnaviReservation } from './vehicleUsers';
import { transportOf, useVehicleDay, type VehicleUse } from './vehicleDay';
import { isInOffice } from './timeline/workTone';
import { isOutsourceStaff } from './laneOrder';
import { todayJst } from './timeline/dates';

// isInOffice は FE の画面（feEvents）でも使うので workTone に置いた。ここからも今までどおり読める
export { isInOffice };

// 1 人の 1 日の訪問を時間の軸に置く（行動予定のガントと予定表の時間軸で共通）。
// 時間の指定を守る順に枠を押さえ、移動は訪問先の位置（号機 → 物件マスタの住所）からの距離で見積もり、昼休憩を入れる。

export const DAY_START = 9 * 60;
/** 昼休憩 60 分。基本は 12:00〜13:00（その間に時刻指定の訪問があるときだけ、12:00 以降の最初の空きで取る。移動を含めて最大 80 分） */
export const LUNCH_FROM = 12 * 60;
/** 昼の前の訪問が終わったら、そのまま次の訪問先へ移動して、着いたら昼休憩（移動込み）。動き出すのは早くても 11:00 */
export const LUNCH_MOVE_FROM = 11 * 60;
export const LUNCH_MIN = 60;
/** 昼休憩は移動を含めて最大 80 分（移動が 20 分を超える分は休憩の中で動く） */
export const LUNCH_WITH_MOVE_MAX = 80;
/** 昼休憩の始まりから次の訪問を始めるまでの時間（移動 mv 分を含む） */
export const lunchSpan = (mv: number) => Math.max(mv, Math.min(LUNCH_MIN + mv, LUNCH_WITH_MOVE_MAX));
export interface PlannedVisit {
  schedule: Schedule;
  no: number;
  start: number;
  end: number;
  estimated: boolean;
  late: boolean;
  /** 前の場所（出動なら拠点）からの移動（分）と、そのしかた */
  move: number;
  legKind: LegKind;
  /** 移動の分を、Google の交通込み（渋滞込み）の所要時間から出したか（車の区間だけ。無ければ直線距離からの見込み） */
  traffic: boolean;
  /** 移動を始める時刻（ふつうは start - move。昼休憩をはさむときは前の訪問の直後に移動してから昼） */
  moveAt: number;
  /** 待ち（時刻指定の訪問の前など）。waitFrom〜waitTo。無ければ同じ値 */
  waitFrom: number;
  waitTo: number;
  /** 同じ時間帯に重なっている訪問の中での順番（0 が先頭）と、重なりの件数 */
  stackIndex: number;
  stackSize: number;
  /** 重なりの組の目印（先頭の訪問の id） */
  stackKey: string;
  /** 重ねているときに先頭のカードへ出す番号（例「1〜3」） */
  stackLabel: string;
}

export interface DayPlan {
  placed: PlannedVisit[];
  /** 昼休憩（取った位置）。その後に訪問が無ければ null */
  lunch: [number, number] | null;
  /** 置くときに使った出動の時刻（記録が無ければ 9:00 か、早い時刻指定に間に合う時刻） */
  depart: number;
  /** 画面に出す出動の時刻（記録が無ければ 1 件目に着く時刻から逆算） */
  departShown: number;
}

export interface PlanInput {
  /** その人のその日の予定（行動予定表の並び順に並べてから渡す） */
  items: Schedule[];
  posOf: (s: Schedule) => LatLng | null;
  /** 出発地（出動を押した場所、無ければその人の拠点） */
  base: LatLng | null;
  mode: TravelMode;
  /** 出動（勤務開始）の記録の時刻 */
  departRec?: number;
  /** 拠点で行う予定（社内）。出動からそのまま始めるので 1 件目でも移動なし */
  atBase?: (s: Schedule) => boolean;
  /** 交通込み（渋滞込み）の車の所要時間（分。余裕を含まない）。分からなければ null（直線距離からの見込みを使う） */
  trafficMin?: (a: LatLng, b: LatLng) => number | null;
  /** 昼休憩を入れない（もう昼を過ぎてから続きを組むとき） */
  skipLunch?: boolean;
}

type Leg = { min: number; kind: LegKind; traffic?: boolean };


/** 完了した訪問（行動予定表・FE 画面で「完了」） */
const isDone = (s: Schedule) => s.result === '完了';

export const planStaffDay = ({ items, posOf, base, mode, departRec, atBase, trafficMin, skipLunch }: PlanInput): DayPlan => {
  // 車の区間は、交通込みの所要時間が分かればそれに余裕の 10 分を足す（直線距離からの見込みと同じく最低 5 分）
  const legOf = (a: LatLng | null | undefined, b: LatLng | null | undefined): Leg => {
    const est = travelLeg(a, b, mode);
    if (est.kind !== 'car' || !a || !b || !trafficMin) return est;
    const m = trafficMin(a, b);
    return m == null ? est : { min: Math.max(5, m) + MOVE_BUFFER_MIN, kind: 'car', traffic: true };
  };
  const fromBase = (x: Schedule): Leg => (atBase?.(x) ? { min: 0, kind: 'same' as LegKind } : legOf(base, posOf(x)));
  const g = { items };
  // 出動の記録が無ければ 9:00 の見込み（会社を 9:00 過ぎに出る）。ただし 8:00 指定・「8〜10時」など 9:00 に出ては間に合わない訪問があれば、間に合うように早めに出たとみなす
  //   時刻指定はその時刻に着く、時間帯は終わりまでに作業を終える（AM なら 11:00 までに始めればよいので早出しない）
  const firstNeed = Math.min(
    Infinity,
    ...g.items.map(x => {
      const sl = parseTimeSlot(x.target_time);
      if (!sl || sl.kind === 'until' || sl.from >= LUNCH_FROM) return Infinity;
      return (sl.kind === 'at' ? sl.from : sl.to - workMinOf(x)) - fromBase(x).min;
    })
  );
  const depart = departRec ?? Math.min(DAY_START, firstNeed);
  // 時刻の割り当て: 行の順番ではなく、時間の指定を守る順に枠を押さえる
  //   ① 時刻指定（10:00 など）はその時刻 ② AM 指定は午前の空き ③ PM 指定は午後の空き
  //   ④ 時間指定なし・「〜迄」は行の順に空いた所へ。最後に昼休憩（移動込みで最大 80 分）を 12:00 以降の最初の空きに入れる
  //   同じ建物・同じ敷地（物件名の括弧書き・①② を除いて同じ）の訪問は同じ時刻に重ねる
  // どの訪問も、前の訪問（または出動）から移動して着ける時刻より前には置かない。入らなければ赤い枠
  type Blk = { s: Schedule | null; from: number; to: number; pos: LatLng | null; lunch?: boolean };
  const blocks: Blk[] = [{ s: null, from: depart, to: depart, pos: base }];
  const leg = (a: Blk, b: Schedule, bPos: LatLng | null) =>
    a.s && (sameBuilding(a.s, b) || isSameSite(a.pos, bPos)) ? 0 : !a.s ? fromBase(b).min : legOf(a.pos ?? base, bPos).min;
  // t より前に終わっている最後の訪問（なければ出動）と、その間の昼休憩
  const prevOf = (t: number) => {
    const done = blocks.filter(b => b.to <= t);
    const visit = done.filter(b => !b.lunch).sort((a, b) => b.to - a.to)[0] ?? blocks[0];
    const lunchAfter = done.find(b => b.lunch && b.from >= visit.to);
    return { visit, lunchAfter };
  };
  const findSlot = (x: Schedule, pos: LatLng | null, earliest: number) => {
    // 同じ建物・同じ敷地の訪問が先に置いてあれば、同じ時刻に重ねる（まとめて対応）
    const sameSite = blocks.find(b => b.s && b.from >= earliest - workMinOf(x) && (sameBuilding(b.s, x) || isSameSite(b.pos, pos)));
    if (sameSite) return sameSite.from;
    let t = earliest;
    const wm = workMinOf(x);
    for (let guard = 0; guard < 60; guard++) {
      const { visit, lunchAfter } = prevOf(t);
      const mv = leg(visit, x, pos);
      // 昼休憩をはさむとき: 昼の前に移動し終えられれば昼のあとすぐ、間に合わなければ昼のあとに移動してから
      const afterLunch = !lunchAfter ? -Infinity : visit.to + mv <= lunchAfter.from ? lunchAfter.to : lunchAfter.to + mv;
      const need = Math.max(visit.to + mv, afterLunch);
      if (t < need) {
        t = need;
        continue;
      }
      const hit = blocks.find(b => t < b.to && t + wm > b.from && b.to > b.from);
      if (hit) {
        t = hit.to;
        continue;
      }
      // 次に押さえてある訪問へ間に合うか
      const next = blocks.filter(b => !b.lunch && b.s && b.from >= t + wm).sort((a, b) => a.from - b.from)[0];
      if (next && next.s && t + wm + leg({ s: x, from: t, to: t + wm, pos }, next.s, next.pos) > next.from) {
        t = next.to;
        continue;
      }
      return t;
    }
    return t;
  };
  const startOf = new Map<Schedule, number>();
  // カードの長さ（分）。完了の時刻が入っている訪問は、置いた所から完了の時刻まで（2026-12-21 上田さん）
  const durMin = new Map<Schedule, number>();
  const durOf = (x: Schedule) => durMin.get(x) ?? workMinOf(x);
  const put = (x: Schedule, t: number) => {
    startOf.set(x, t);
    blocks.push({ s: x, from: t, to: t + durOf(x), pos: posOf(x) });
  };
  const withSlot = g.items.map((x, idx) => ({ x, idx, slot: parseTimeSlot(x.target_time) }));
  const isAm = (sl: ReturnType<typeof parseTimeSlot>) => sl?.kind === 'band' && sl.from < LUNCH_FROM;
  // ① 時刻指定
  withSlot.filter(w => w.slot?.kind === 'at').sort((a, b) => a.slot!.from - b.slot!.from).forEach(w => {
    const doneAt = isDone(w.x) ? hmToMin(w.x.completed_at) : null;
    if (doneAt != null && doneAt > w.slot!.from) durMin.set(w.x, doneAt - w.slot!.from);
    put(w.x, w.slot!.from);
  });
  // 昼休憩は 12:00〜13:00 を先に押さえる（その間に時刻指定の訪問が無いとき）。ほかの訪問は 12:00 をまたがず、昼の前か後に置く
  const fixedLunch: [number, number] | null =
    !skipLunch && depart < LUNCH_FROM && !blocks.some(b => b.s && b.from < LUNCH_FROM + LUNCH_MIN && b.to > LUNCH_FROM) ? [LUNCH_FROM, LUNCH_FROM + LUNCH_MIN] : null;
  if (fixedLunch) blocks.push({ s: null, from: fixedLunch[0], to: fixedLunch[1], pos: null, lunch: true });
  // ①' 完了した訪問（時刻指定のものは ① のまま）: もう終わっているので、まだの訪問より前に寄せる。
  //   終わった順（完了の時刻の早い順。時刻の無いものは先に、行の順）に出動から空いた所へ置く。時間帯（AM・PM など）の指定は守る
  const doneVisits = withSlot
    .filter(w => isDone(w.x) && w.slot?.kind !== 'at')
    .sort((a, b) => (hmToMin(a.x.completed_at) ?? -1) - (hmToMin(b.x.completed_at) ?? -1) || a.idx - b.idx);
  for (const w of doneVisits) {
    const t = findSlot(w.x, posOf(w.x), Math.max(depart, w.slot?.kind === 'band' ? w.slot.from : -Infinity));
    const doneAt = hmToMin(w.x.completed_at);
    // 置いた所より前の完了（記録の食い違い）は、今までどおり見込みの長さ
    if (doneAt != null && doneAt > t) durMin.set(w.x, doneAt - t);
    put(w.x, t);
  }
  const notDone = (w: (typeof withSlot)[number]) => !isDone(w.x);
  // ② AM
  withSlot.filter(w => notDone(w) && isAm(w.slot)).forEach(w => put(w.x, findSlot(w.x, posOf(w.x), w.slot!.from)));
  // ③ PM
  withSlot.filter(w => notDone(w) && w.slot?.kind === 'band' && !isAm(w.slot)).forEach(w => put(w.x, findSlot(w.x, posOf(w.x), w.slot!.from)));
  // ④ 時間指定なし・「〜迄」（行の順に空いた所へ）
  //   同じ敷地・歩いて回れる近さの訪問（同じ団地の別の棟など）は続けて回す（同じ所へあとで戻ってくることはまず無い）。
  //   続けて入らなければ、間に挟まった訪問の後ろの空きへまとめて回す
  const rest = withSlot.filter(w => notDone(w) && (!w.slot || w.slot.kind === 'until'));
  const done = new Set<Schedule>();
  for (const w of rest) {
    if (done.has(w.x)) continue;
    const group = [w.x, ...rest.filter(o => o.x !== w.x && !done.has(o.x) && (sameBuilding(w.x, o.x) || isNearSite(posOf(w.x), posOf(o.x)))).map(o => o.x)];
    let earliest = depart;
    for (let guard = 0; guard < 20; guard++) {
      const mark = blocks.length;
      let together = true;
      let firstStart = Infinity;
      let prev: Blk | null = null;
      for (const x of group) {
        const t = findSlot(x, posOf(x), prev ? prev.to : earliest);
        // 前の棟から歩いて着く時刻より 15 分以上あく（間にほかの訪問が挟まる）なら続けて回れていない。
        // 間に昼休憩が入るだけなら続けて回れている（昼の前に着ければ昼のあとすぐ、着けなければ昼のあとに移動して）
        if (prev) {
          const mv = leg(prev, x, posOf(x));
          const lb = blocks.find(b => b.lunch && b.from >= prev!.to && b.from < t);
          const expect = !lb ? prev.to + mv : prev.to + mv <= lb.from ? lb.to : lb.to + mv;
          if (t > expect + 15) together = false;
        }
        put(x, t);
        firstStart = Math.min(firstStart, t);
        prev = blocks[blocks.length - 1];
      }
      if (together || group.length === 1 || guard === 19) break;
      // やり直し: 挟まった訪問の後ろから
      blocks.splice(mark);
      group.forEach(x => startOf.delete(x));
      const between = blocks.filter(b => b.s && b.from >= firstStart).sort((a, b) => a.from - b.from)[0];
      earliest = between ? between.to : firstStart + 15;
    }
    group.forEach(x => done.add(x));
  }

  // 時刻の早い順に並べ、昼休憩を入れる（12:00〜13:00 を押さえられなかった日だけ。12:00 以降、最初に 60 分空いたところ。空きが無ければその後の訪問を後ろへずらす）
  const chrono = withSlot.map(w => ({ ...w, start: startOf.get(w.x)! })).sort((a, b) => a.start - b.start || a.idx - b.idx);
  const legBetween = (prev: { x: Schedule } | null, x: Schedule): Leg => {
    if (!prev) return fromBase(x);
    if (sameBuilding(prev.x, x) || isSameSite(posOf(prev.x), posOf(x))) return { min: 0, kind: 'same' as LegKind };
    return legOf(posOf(prev.x) ?? base, posOf(x));
  };
  let lunch: [number, number] | null = fixedLunch;
  // 昼休憩のあとの訪問を、時刻指定の訪問を避けながら前へ詰める（昼が移動込み 80 分を超えないように）
  const compactFrom = (i: number, pvStart: (typeof chrono)[number] | null, cursorStart: number) => {
    const fixedAt = chrono.filter(c => c.slot?.kind === 'at');
    let cursor = cursorStart;
    let pv = pvStart;
    for (let j = i; j < chrono.length; j++) {
      const c = chrono[j];
      if (c.slot?.kind === 'at') {
        cursor = Math.max(cursor, c.start + durOf(c.x));
        pv = c;
        continue;
      }
      const lg = legBetween(pv, c.x);
      let cand = lg.kind === 'same' && pv ? pv.start : Math.max(cursor + lg.min, c.slot?.kind === 'band' ? c.slot.from : -Infinity);
      for (let guard = 0; guard < 10; guard++) {
        const hit = fixedAt.find(f => f !== c && legBetween(f, c.x).kind !== 'same' && cand < f.start + durOf(f.x) && cand + durOf(c.x) + legBetween(c, f.x).min > f.start);
        if (!hit) break;
        cand = hit.start + durOf(hit.x) + legBetween(hit, c.x).min;
      }
      c.start = cand;
      cursor = Math.max(cursor, cand + durOf(c.x));
      pv = c;
    }
    chrono.sort((x1, x2) => x1.start - x2.start || x1.idx - x2.idx);
  };
  {
    let prev: (typeof chrono)[number] | null = null;
    let prevEnd = depart;
    for (let i = 0; i < chrono.length && !lunch && !skipLunch; i++) {
      const w = chrono[i];
      const mv = legBetween(prev, w.x).min;
      const moveFrom = w.start - mv;
      if (prev && w.start >= prevEnd) {
        const span = lunchSpan(mv);
        // 前の訪問が終わったら（早くても 11:00 から）そのまま移動し、着いたら昼休憩（移動込みで span 分）
        if (w.start - prevEnd >= span && moveFrom > LUNCH_FROM) {
          // この訪問の前の空きで取る。余った時間は昼のあとの待ち
          const blockStart = Math.min(Math.max(prevEnd, LUNCH_MOVE_FROM), w.start - span);
          lunch = [blockStart + mv, blockStart + span];
          compactFrom(i, prev, lunch[1] - mv);
        } else if ((w.start >= LUNCH_FROM || prevEnd >= LUNCH_FROM) && w.slot?.kind !== 'at') {
          // 空きが足りない: 移動して昼休憩をとってから始める（時刻指定の訪問の前なら、その後の空きで取る）
          const blockStart = Math.max(prevEnd, LUNCH_MOVE_FROM);
          lunch = [blockStart + mv, blockStart + span];
          compactFrom(i, prev, lunch[1] - mv);
        }
      }
      if (w.start + durOf(w.x) > prevEnd) {
        prevEnd = w.start + durOf(w.x);
        prev = w;
      }
    }
  }

  // 出動の記録が無ければ、1 件目に着く時刻から逆算して出る（最初に待ちを作らない）
  const firstLeg = chrono[0] ? legBetween(null, chrono[0].x).min : 0;
  const departShown = departRec ?? (chrono[0] ? chrono[0].start - firstLeg : depart);
  // 移動・待ちを前の訪問から出し直す
  let prevW: (typeof chrono)[number] | null = null;
  let prevEnd = departShown;
  const placed: PlannedVisit[] = [];
  for (const w of chrono) {
    const lg = legBetween(prevW, w.x);
    const sameAsPrev = lg.kind === 'same' && !!prevW;
    const start = w.start;
    // 完了の時刻が入っている訪問は、昼休憩のあとへ寄せ直した場合も完了の時刻で終える
    const doneAt = isDone(w.x) ? hmToMin(w.x.completed_at) : null;
    const end = doneAt != null && doneAt > start ? doneAt : start + durOf(w.x);
    // 昼休憩をはさむ訪問: 前の訪問のあと移動 → 昼 → （余れば）待ち
    const lunchBetween = !!lunch && lunch[0] - lg.min >= prevEnd && lunch[1] <= start;
    // 12:00〜13:00 の昼の前に移動し終えられないとき: 昼のあとに移動（時刻指定の訪問へは昼の中で動いて間に合わせる）
    const lunchThenMove = !lunchBetween && !!fixedLunch && !!lunch && lunch[0] >= prevEnd && lunch[1] <= start;
    const moveAt = lunchBetween && lunch ? lunch[0] - lg.min : start - lg.min;
    const waitFrom = lunchBetween && lunch ? lunch[1] : lunchThenMove && lunch ? Math.min(lunch[1], moveAt) : prevEnd;
    const waitTo = lunchBetween ? start : moveAt;
    const arrive = lunchBetween && lunch ? lunch[0] : lunchThenMove ? start : waitFrom + lg.min;
    const sl = w.slot;
    // 完了した訪問は、置いた位置が指定より遅く見えても遅れの赤にしない（実際は終わっている）
    const late = !isDone(w.x) && !!sl && ((sl.kind === 'at' && arrive > sl.from && !sameAsPrev) || (sl.kind !== 'at' && end > sl.to));
    if (end > prevEnd) {
      prevEnd = end;
      prevW = w;
    }
    placed.push({ schedule: w.x, no: w.idx + 1, start, end, estimated: !sl, late, move: lg.min, legKind: lg.kind, traffic: !!lg.traffic, moveAt, waitFrom, waitTo, stackIndex: 0, stackSize: 1, stackKey: String(w.x.id), stackLabel: String(w.idx + 1) });
  }
  // 昼休憩は、その後に訪問があるときだけ出す
  if (lunch && !placed.some(p => p.start >= lunch![1])) lunch = null;
  // 番号は実際に回る順（時刻の早い順）。行動予定表の行の順と違っても、時間軸では回る順で数える
  [...placed].sort((a, b) => a.start - b.start || a.no - b.no).forEach((p, k) => {
    p.no = k + 1;
  });

  return { placed, lunch, depart, departShown };
};

/** 置くのに要る、その日の材料（訪問先の位置・拠点・Fun-navi の予約・出動の記録） */
export interface DayPlanContext {
  date: string;
  feEvents: FeEvent[];
  sitePos: Record<string, LatLng | null>;
  homeBase: (staffName: string) => LatLng | null;
  /** Fun-navi の予約（読めなければ null。そのときは専用車の人だけ車） */
  reservations: FunnaviReservation[] | null;
  /** 名簿の苗字（予約の名前から人を当てるのに使う） */
  knownSurnames: string[];
  /** 訪問先の県の正式名（場所のバッジと同じく、県別が空なら物件マスタの住所から）。分からなければ空 */
  prefOf?: (s: Schedule) => string;
  /** 拠点（支店）の位置 */
  branchPos?: (id: BranchId) => LatLng | null;
  /** 共有 Supabase の fsm_vehicle_day（その日の車・バイクの使い方）。読めなければ null・無し（今までどおり reservations で決める） */
  vehicleUses?: VehicleUse[] | null;
  /** 交通込み（渋滞込み）の車の所要時間（utils/trafficTravel）。分からない区間は null */
  trafficMin?: (a: LatLng, b: LatLng) => number | null;
}

export const useDayPlanContext = (schedules: Schedule[], staff: Staff[], date: string, feEvents: FeEvent[]): DayPlanContext => {
  const sitePos = useSitePositions(schedules);
  const homeBase = useHomeBase();
  const reservations = useFunnaviReservations(date);
  const vehicleUses = useVehicleDay(date, staff);
  const knownSurnames = useMemo(() => staff.map(st => st.name.trim().split(/\s+/)[0]).filter(n => n.length >= 1), [staff]);
  const placeOf = usePlaceLabel(schedules);
  const branchPos = useBranchBase();
  const trafficMin = useTrafficMin(date);
  // 場所のバッジは物件マスタの住所が届くたびに変わるので、そのときだけ作り直す
  const prefKey = schedules.map(s => `${s.id}:${prefNameOfPlace(placeOf(s))}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const prefOf = useMemo(() => (s: Schedule) => prefNameOfPlace(placeOf(s)), [prefKey]);
  return useMemo(
    () => ({ date, feEvents, sitePos, homeBase, reservations, knownSurnames, vehicleUses, prefOf, branchPos, trafficMin }),
    [date, feEvents, sitePos, homeBase, reservations, knownSurnames, vehicleUses, prefOf, branchPos, trafficMin]
  );
};

export interface PersonDayPlan extends DayPlan {
  base: LatLng | null;
  /** 出る場所の名前（「仙台支店」など。出動の記録の場所・拠点が分からないときは空） */
  baseName: string;
  posOf: (s: Schedule) => LatLng | null;
  mode: TravelMode;
  departRec: number | undefined;
}

/** 1 人分: 出動の記録（無ければ拠点・9:00 の見込み）と移動の手段を決めてから置く。items は並び順に並べて渡す */
export const planPersonDay = (name: string, member: Staff | undefined, items: Schedule[], ctx: DayPlanContext): PersonDayPlan => {
  // 出動（勤務開始）して拠点を出たところから移動が始まる。1 件目は出動＋移動の後ろ
  const shiftEv = member
    ? ctx.feEvents
        .filter(e => e.staff_id === member.id && e.work_date === ctx.date && e.kind === 'shift_start')
        .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))[0]
    : undefined;
  const departRec = shiftEv ? hmToMin(jstHm(shiftEv.occurred_at)) ?? undefined : undefined;
  // 出発地: 出動を押した場所。記録が無ければ、1 件目の訪問先の県を受け持つ拠点（仙台支店・大阪支店など。utils/branchArea）から。
  //   県が分からなければ、今までどおりその人の拠点（既定は岩本町、北新横浜の人もいる）から
  //   2 つ以上の拠点が受け持つ県（静岡）は、その人の拠点が入っていればその人の拠点、入っていなければ訪問先に近い拠点
  const firstVisit = items.find(x => !isInOffice(x) && !!ctx.prefOf?.(x));
  const firstPref = firstVisit ? ctx.prefOf?.(firstVisit) ?? '' : '';
  const ownBranch: BranchId = member && resolveStaffBranch(member) === 'osaka' ? 'osaka' : homeBranchIdOf(name);
  const firstPos = firstVisit ? ctx.sitePos[(firstVisit.unit_number || '').trim()] ?? null : null;
  const areaBranch = pickBranch(branchesOfPref(firstPref), ownBranch, b => {
    const p = ctx.branchPos?.(b.id) ?? null;
    return p && firstPos ? travelLeg(p, firstPos, 'car').min : null;
  });
  const areaPos = areaBranch ? ctx.branchPos?.(areaBranch.id) ?? null : null;
  const shiftPos = shiftEv?.lat != null && shiftEv?.lng != null ? { lat: shiftEv.lat, lng: shiftEv.lng } : null;
  const base: LatLng | null = shiftPos ?? areaPos ?? ctx.homeBase(name);
  const baseName = shiftPos ? '出動を押した場所' : areaPos && areaBranch ? areaBranch.name : '';
  // 物件名・号機の無い予定は社内（拠点にいる）。1 件目なら移動なし、現場からなら拠点まで移動する
  const posOf = (x: Schedule) => (isInOffice(x) ? base : ctx.sitePos[(x.unit_number || '').trim()] ?? null);
  // 移動の手段: 車両の基本利用者（または交通手段が車）なら車、それ以外は電車・徒歩
  // Fun-navi の車・専用車・専用バイクが分かれば（東京の人）それで決め、分からなければ今までどおり
  //   委託の人は Fun-navi では分からないので使わない（同じ苗字の社員の車を取り違えるため）
  const fromFunnavi = member && resolveStaffBranch(member) === 'tokyo' && !isOutsourceStaff(member) ? transportOf(name, ctx.vehicleUses ?? null, ctx.date, todayJst()) : null;
  const mode = travelModeOf(items, fromFunnavi ? fromFunnavi.kind !== 'train' : usesVehicle(name, ctx.reservations, ctx.knownSurnames));
  return { ...planStaffDay({ items, posOf, base, mode, departRec, atBase: isInOffice, trafficMin: ctx.trafficMin }), base, baseName, posOf, mode, departRec };
};
