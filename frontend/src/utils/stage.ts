import { progressOf } from './scheduleDisplay';

/** 予定の段階。動態マップ・FE 画面と同じ 4 つ（未着手・移動中・作業中・完了） */
export type Stage = 'todo' | 'moving' | 'working' | 'done';

export const STAGE_TEXT: Record<Stage, string> = { todo: '未着手', moving: '移動中', working: '作業中', done: '完了' };

type StageSchedule = { id: number | string; result?: string | null; started_at?: string | null; completed_at?: string | null };
type StageEvent = { schedule_id: number | null; kind: string; occurred_at?: string };

/**
 * 予定の段階。完了・未着手の決め方は progressOf と同じ。
 * 対応中のうち、出発だけで到着していないものを「移動中」、到着した（または結果が作業中・開始の時刻だけある）ものを「作業中」に分ける。
 */
export const stageOf = (s: StageSchedule, events: StageEvent[]): Stage => {
  const p = progressOf(s, events);
  if (p !== 'working') return p;
  const mine = events.filter(e => e.schedule_id === s.id);
  if (s.result === '作業中' || mine.some(e => e.kind === 'arrive')) return 'working';
  if (mine.some(e => e.kind === 'depart')) return 'moving';
  return 'working';
};

/** ISO の時刻 → 日本時間の HH:MM */
const jstHm = (iso: string): string => {
  const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

/** 移動中は出発の時刻、作業中は到着の時刻（記録が無ければ開始の時刻）。未着手・完了は null */
export const stageSince = (s: StageSchedule, events: StageEvent[]): string | null => {
  const stage = stageOf(s, events);
  if (stage !== 'moving' && stage !== 'working') return null;
  const mine = events
    .filter(e => e.schedule_id === s.id && e.occurred_at)
    .sort((a, b) => (a.occurred_at || '').localeCompare(b.occurred_at || ''));
  const last = [...mine].reverse().find(e => e.kind === (stage === 'moving' ? 'depart' : 'arrive'));
  if (last?.occurred_at) return jstHm(last.occurred_at);
  return stage === 'working' && s.started_at ? s.started_at : null;
};
