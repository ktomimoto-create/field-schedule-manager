import { findStaffByName, resolveStaffBranch, splitCoWorkers, type Schedule, type Staff } from '../types';
import { planPersonDay, planStaffDay, isInOffice, type DayPlan, type DayPlanContext, type PlannedVisit } from './dayPlan';
import type { LatLng } from './geocode';
import { isOutsourceStaff } from './laneOrder';
import { isPersonalLeave } from './leave';
import { isCancelledSchedule } from './result';
import { isSameSite, sameBuilding } from './route';
import { hmToMin, parseTimeSlot } from './scheduleDisplay';
import { orderInDay } from './timeline/groupByStaff';
import { progressOf } from './timeline/progress';

// 予定の追加・編集で「この予定を入れられそうな人」を出す計算（2026-12-28 上田さん
// 「予定的にこの人のここに入れられそうですとか提案もしてくれると尚良し（こちらから聞いたら）」）。仕様: specification.md 54 章
// ガント・時間軸と同じ置き方（utils/dayPlan）で 1 日を組み、1 件足したときに増える移動と終わる時刻を比べる。
// 近さと空き時間だけを見る（技術・同行の要否は見ない）。副作用なし。

/** この時刻を過ぎて終わる人は、後ろに並べて時刻を赤くする */
export const SUGGEST_DAY_END = 18 * 60;

/** 入れると困ること。'late' = 時間指定に間に合わない（足す予定か、もとからの予定）、'over' = SUGGEST_DAY_END を過ぎる */
export type SuggestProblem = 'late' | 'over' | null;

export interface AssignCandidate {
  member: Staff;
  /** その日のその人の予定（同行で回る予定を含む。並び順） */
  items: Schedule[];
}

export interface AssignSuggestion {
  member: Staff;
  /** もとからの件数（社内の予定は数えない） */
  count: number;
  /** 回る順で何件目に入るか（終わった訪問を含めて数える） */
  order: number;
  /** すぐ前の訪問。その日の最初なら null */
  prev: Schedule | null;
  /** 同じ物件・同じ敷地の予定がもうある（まとめて回れる） */
  sameSite: boolean;
  start: number;
  end: number;
  /** 増える移動（分） */
  addMove: number;
  /** 足したあと、その日の最後の訪問が終わる見込み */
  dayEnd: number;
  problem: SuggestProblem;
}

/**
 * 候補にする人と、その日の予定。
 * - 有効のメンバーで、委託ではない人。その日に休みの予定がある人は外す
 * - onDuty（休日出勤表で絞った人）を渡したら、その人たちと、もうその日に予定のある人だけ
 * - 同行者として名前が入っている予定も、その人の予定に数える
 */
export const assignCandidates = (
  staff: Staff[],
  daySchedules: Schedule[],
  onDuty: Staff[] | null = null,
): { candidates: AssignCandidate[]; onLeave: Staff[] } => {
  const live = daySchedules.filter(s => !isCancelledSchedule(s));
  const ownerOf = new Map<Schedule, Staff | undefined>(
    live.map(s => [s, staff.find(st => st.id === s.staff_id) ?? ((s.division || '').trim() === '委託' ? undefined : findStaffByName(staff, s.staff_name))]),
  );
  const companions = new Map<Schedule, Set<number>>(
    live.map(s => [s, new Set(splitCoWorkers(s.co_worker, staff).map(n => findStaffByName(staff, n)?.id).filter((x): x is number => x != null))]),
  );
  const duty = onDuty ? new Set(onDuty.map(st => st.id)) : null;
  const candidates: AssignCandidate[] = [];
  const onLeave: Staff[] = [];
  for (const member of staff) {
    if (member.is_active === 0 || isOutsourceStaff(member)) continue;
    const own = live.filter(s => ownerOf.get(s)?.id === member.id);
    if (own.some(isPersonalLeave)) {
      onLeave.push(member);
      continue;
    }
    // 同行者の予定表にも同じ予定が入っていれば、そちらだけを数える
    const joined = live.filter(s => ownerOf.get(s)?.id !== member.id && companions.get(s)!.has(member.id) && !own.some(o => sameBuilding(o, s)));
    const items = [...own, ...joined].sort(orderInDay);
    if (duty && !duty.has(member.id) && items.length === 0) continue;
    candidates.push({ member, items });
  }
  return { candidates, onLeave };
};

/** その人の予定の場所を全部調べ終わっているか。途中のまま計算すると、どの移動も同じ見込み（25 分）になって比べられない */
export const sitesKnown = (items: Schedule[], sitePos: DayPlanContext['sitePos']): boolean =>
  items.every(s => {
    const unit = (s.unit_number || '').trim();
    return isInOffice(s) || !unit || unit in sitePos;
  });

const endOf = (placed: PlannedVisit[], fallback: number) => placed.reduce((m, p) => Math.max(m, p.end), fallback);
const moveOf = (plan: DayPlan) => plan.placed.reduce((n, p) => n + p.move, 0);
const byStart = (a: PlannedVisit, b: PlannedVisit) => a.start - b.start || a.no - b.no;

/**
 * 1 人に target を足すとしたらどこがよいか。時間指定を崩さず、18:00 までに終わり、増える移動が少ない所を選ぶ。
 * nowMin は今日の予定のときだけ渡す（今より前には入れない。終わった訪問の続きから数える）。
 * 移動は直線距離からの見込みだけを使う（交通込みは今日・明日の車の一部しか分からず、人どうしを公平に比べられない。
 * 人数 × 差し込む場所のぶん Google へ問い合わせることにもなる）
 */
export const suggestForPerson = (
  { member, items }: AssignCandidate,
  target: Schedule,
  targetPos: LatLng,
  ctx: DayPlanContext,
  nowMin: number | null = null,
): AssignSuggestion | null => {
  const day = planPersonDay(member.name, member, items, { ...ctx, trafficMin: undefined });
  // 出る場所は、足す前の予定で決める（足す予定の県で決めると、東京の人が大阪支店から出ることになる）
  const home = resolveStaffBranch(member) === 'osaka' ? ctx.branchPos?.('osaka') ?? null : ctx.homeBase(member.name);
  const base = day.baseName ? day.base : home ?? day.base;
  const posOf = (s: Schedule): LatLng | null => (s === target ? targetPos : isInOffice(s) ? base : ctx.sitePos[(s.unit_number || '').trim()] ?? null);

  const finished = items.filter(s => progressOf(s) === 'done');
  let todo = items.filter(s => progressOf(s) !== 'done');
  let from = base;
  let depart = day.departRec;
  let last: Schedule | null = null;
  if (finished.length) {
    last = [...finished].sort((a, b) => (hmToMin(a.completed_at) ?? -1) - (hmToMin(b.completed_at) ?? -1))[finished.length - 1];
    from = posOf(last) ?? base;
    depart = hmToMin(last.completed_at) ?? endOf(day.placed.filter(p => finished.includes(p.schedule)), day.departShown);
  }
  let subject = target;
  if (nowMin != null) {
    // 指定の時刻をもう過ぎている予定は、指定なしとして先に回す。作業中の予定はいちばん先
    const passed = (s: Schedule) => {
      const sl = parseTimeSlot(s.target_time);
      return !!sl && (sl.kind === 'at' ? sl.from : sl.to) <= nowMin;
    };
    const rank = (s: Schedule) => (progressOf(s) === 'active' ? 0 : passed(s) ? 1 : 2);
    todo = [...todo].sort((a, b) => rank(a) - rank(b)).map(s => (rank(s) < 2 ? { ...s, target_time: null } : s));
    if (passed(target)) subject = { ...target, target_time: null };
  }
  const at = (s: Schedule): LatLng | null => (s === subject ? targetPos : posOf(s));
  const run = (list: Schedule[]) =>
    planStaffDay({ items: list, posOf: at, base: from, mode: day.mode, departRec: depart, atBase: s => s !== subject && isInOffice(s), skipLunch: (depart ?? 0) >= 13 * 60 });

  let before = run(todo);
  let first = [...before.placed].sort(byStart)[0] as PlannedVisit | undefined;
  let heading = false;
  if (nowMin != null) {
    // まだ終わっていない最初の訪問は、早くても今終わる（予定より遅れている人の空きを、多く見積もらない）
    for (let i = 0; i < 3 && first && first.end < nowMin; i++) {
      depart = Math.max(before.departShown, depart ?? 0) + (nowMin - first.end);
      before = run(todo);
      first = [...before.placed].sort(byStart)[0];
    }
    // もう向かっている（作業している）なら、その訪問へ動き出した時刻から。まだなら、早くても今から動く
    heading = !!first && nowMin >= first.moveAt;
    depart = heading && first ? first.moveAt : Math.max(nowMin, depart ?? before.depart);
    before = run(todo);
    first = [...before.placed].sort(byStart)[0];
  }
  const lateBefore = new Set(before.placed.filter(p => p.late).map(p => p.schedule));
  const moveBefore = moveOf(before);

  let best: AssignSuggestion | null = null;
  // もう向かっている（作業している）最初の訪問の前には入れない
  const lo = heading ? 1 : 0;
  for (let i = lo; i <= todo.length; i++) {
    const plan = run([...todo.slice(0, i), subject, ...todo.slice(i)]);
    const placed = [...plan.placed].sort(byStart);
    const k = placed.findIndex(p => p.schedule === subject);
    const me = placed[k];
    const sameSite = items.some(s => progressOf(s) !== 'done' && (sameBuilding(s, target) || isSameSite(posOf(s), targetPos)));
    if (nowMin != null && me.start < nowMin && !sameSite) continue;
    if (heading && first && me.start < first.start) continue;
    const late = me.late || plan.placed.some(p => p.late && p.schedule !== subject && !lateBefore.has(p.schedule));
    const dayEnd = endOf(plan.placed, 0);
    const s: AssignSuggestion = {
      member,
      count: items.filter(x => !isInOffice(x)).length,
      order: finished.length + k + 1,
      prev: k > 0 ? placed[k - 1].schedule : last,
      sameSite,
      start: me.start,
      end: me.end,
      addMove: Math.max(0, moveOf(plan) - moveBefore),
      dayEnd,
      problem: late ? 'late' : dayEnd > SUGGEST_DAY_END ? 'over' : null,
    };
    if (!best || compareSuggestions(s, best) < 0) best = s;
  }
  return best;
};

const PROBLEM_RANK = (p: SuggestProblem) => (p === 'late' ? 2 : p === 'over' ? 1 : 0);

/** 困りごとの無い人 → 増える移動の少ない人 → 早く終わる人 */
export const compareSuggestions = (a: AssignSuggestion, b: AssignSuggestion): number =>
  PROBLEM_RANK(a.problem) - PROBLEM_RANK(b.problem) || a.addMove - b.addMove || a.dayEnd - b.dayEnd || a.start - b.start;

export const suggestAssignees = (
  candidates: AssignCandidate[],
  target: Schedule,
  targetPos: LatLng,
  ctx: DayPlanContext,
  nowMin: number | null = null,
): AssignSuggestion[] =>
  candidates
    .map(c => suggestForPerson(c, target, targetPos, ctx, nowMin))
    .filter((s): s is AssignSuggestion => !!s)
    .sort(compareSuggestions);
