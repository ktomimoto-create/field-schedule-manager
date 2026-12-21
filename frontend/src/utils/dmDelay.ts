import type { Schedule } from '../types';
import { workMinOf } from './route';
import { hmToMin, parseTimeSlot } from './scheduleDisplay';

// 動態マップの「いまの遅れ」（FE動態 fe-dotai の lib/dotai/status.ts の delayMin を移したもの）。
// 副作用なし・引数だけで決まる。今日の画面でだけ使う。
//
// 時間の指定（target_time）から、訪問ごとに
//   間に合う一番遅い到着: 時刻の指定（10:00）はその時刻、時間帯（AM・13-15時・〜迄）は終わりから作業時間を引いた時刻（始めより前にはしない）
//   終わりの時刻: 時刻の指定は その時刻＋作業時間、時間帯は 終わり
// を決め、
//   作業中の訪問があれば  max(到着の遅れ, いま − 終わりの時刻)
//   向かっている／次の訪問があれば  いま − 間に合う一番遅い到着（まだ時刻前なら、直前に終えた訪問の遅れ）
//   今日の訪問が全部済んでいれば  最後に終えた訪問の遅れ
// 時間の指定が無い訪問は比べようがないので、直前に終えた訪問の遅れに倒す（それも無ければ null）。

export type DelayStage = 'todo' | 'moving' | 'working' | 'done';

export interface DelayVisit {
  schedule: Pick<Schedule, 'target_time' | 'time_limit' | 'started_at' | 'completed_at'>;
  stage: DelayStage;
  /** FE画面で押した到着・完了（ISO）。無ければ結果報告の開始・完了時刻（HH:MM）を使う */
  arriveAt: string | null;
  finishAt: string | null;
}

interface Window {
  from: number;
  latestArrive: number;
  plannedFinish: number;
}

const windowOf = (s: DelayVisit['schedule']): Window | null => {
  const slot = parseTimeSlot(s.target_time);
  if (!slot) return null;
  const work = workMinOf(s);
  if (slot.kind === 'at') return { from: slot.from, latestArrive: slot.from, plannedFinish: slot.from + work };
  return { from: slot.from, latestArrive: Math.max(slot.from, slot.to - work), plannedFinish: slot.to };
};

/** ISO → その日の 0:00 JST からの分 */
const isoToMin = (iso: string, dayStartMs: number) => Math.round((Date.parse(iso) - dayStartMs) / 60_000);

/** 到着の遅れ（分）。時間帯の中なら 0、始めより前は負、間に合う一番遅い到着より後は正 */
const arriveDiff = (w: Window, arriveMin: number) =>
  arriveMin > w.latestArrive ? arriveMin - w.latestArrive : arriveMin < w.from ? arriveMin - w.from : 0;

export interface DelayInput {
  /** 今日の訪問（行く順） */
  visits: DelayVisit[];
  /** 勤務終了を押した */
  ended: boolean;
  /** 見ている日（YYYY-MM-DD・JST） */
  date: string;
  nowMs: number;
}

/** いまの遅れ（分）。正なら遅れ、0 なら定刻、負なら早い。比べる予定が無ければ null */
export const currentDelayMin = ({ visits, ended, date, nowMs }: DelayInput): number | null => {
  const dayStartMs = Date.parse(`${date}T00:00:00+09:00`);
  const nowMin = Math.round((nowMs - dayStartMs) / 60_000);
  const arriveMinOf = (v: DelayVisit) => (v.arriveAt ? isoToMin(v.arriveAt, dayStartMs) : hmToMin(v.schedule.started_at));
  const finishMinOf = (v: DelayVisit) => (v.finishAt ? isoToMin(v.finishAt, dayStartMs) : hmToMin(v.schedule.completed_at));
  // 結果報告で開始時刻だけ入っている訪問は、ボタンを押していなくても作業中とみなす
  const stageOf = (v: DelayVisit): DelayStage => (v.stage === 'todo' && v.schedule.started_at ? 'working' : v.stage);

  const finishDiff = (v: DelayVisit): number | null => {
    const w = windowOf(v.schedule);
    const f = finishMinOf(v);
    return w && f != null ? Math.max(0, f - w.plannedFinish) : null;
  };
  const done = visits.filter(v => stageOf(v) === 'done');
  const lastDone = done.length ? done[done.length - 1] : null;
  const fallback = lastDone ? finishDiff(lastDone) : null;

  const current =
    visits.find(v => stageOf(v) === 'working') ??
    visits.find(v => stageOf(v) === 'moving') ??
    (ended ? null : visits.find(v => stageOf(v) === 'todo')) ??
    null;
  if (!current) return fallback;
  const w = windowOf(current.schedule);
  if (!w) return fallback;
  if (stageOf(current) === 'working') {
    const a = arriveMinOf(current);
    return Math.max(a != null ? arriveDiff(w, a) : 0, nowMin - w.plannedFinish);
  }
  const overdue = nowMin - w.latestArrive;
  // 次の予定の時刻前なら、直前に終えた訪問の遅れを出す（「開始まであと◯分」を遅れの欄に出さない）
  return overdue > 0 ? overdue : fallback;
};

/** 遅れの色: 10 分以上は赤、1〜9 分は黄、それ以外は色なし */
export const delayTone = (min: number | null): 'danger' | 'warning' | 'none' =>
  min == null ? 'none' : min >= 10 ? 'danger' : min >= 1 ? 'warning' : 'none';

/** 「+15分」「定刻」「5分早い」「—」 */
export const formatDelay = (min: number | null): string => {
  if (min == null) return '—';
  if (min === 0) return '定刻';
  return min > 0 ? `+${min}分` : `${-min}分早い`;
};
