import { cleanMetadata, type Schedule } from '../types';

// 行動予定の表のセルの変更（貼り付け・セルの中での書き換え）と、戻す・進むの履歴。
// 画面（GridView）からは「何を・どう変えたか」だけを受け取り、保存は onSave に任せる。

/** 1 つの予定に対する変更。before は変える前の値（戻すときに書く）、after は変えたあとの値 */
export interface CellChange {
  id: number;
  /** 確認のポップに出す名前（物件名） */
  name: string;
  before: Partial<Schedule>;
  after: Partial<Schedule>;
}

export interface HistoryEntry {
  /** 「貼り付け」「セルの書き換え」など */
  label: string;
  changes: CellChange[];
}

export interface CellHistory {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

const HISTORY_LIMIT = 50;

// 値の見比べ。null・undefined・空文字は同じとみなす。
// 備考の裏の目印（拠点・同行のつながり・シートに送らない印）と前後の空白は見ない（保存で拠点の目印が付くため）
const norm = (v: unknown) => (v === null || v === undefined ? '' : cleanMetadata(String(v)));
const same = (a: unknown, b: unknown) => norm(a) === norm(b);

// 確認のポップには出さない（名前と一緒に変わる裏の値）
const HIDDEN_FIELDS = new Set<string>(['id', 'staff_id']);

/** payload で変える項目の、今の値（id は含めない） */
export function beforeOf(sched: Schedule, payload: Partial<Schedule>): Partial<Schedule> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(payload)) {
    if (k === 'id') continue;
    out[k] = (sched as unknown as Record<string, unknown>)[k] ?? null;
  }
  return out as Partial<Schedule>;
}

/** 変わったセルだけ（確認のポップの一覧用） */
export function cellDiffs(before: Partial<Schedule>, after: Partial<Schedule>): { field: keyof Schedule; from: string; to: string }[] {
  const out: { field: keyof Schedule; from: string; to: string }[] = [];
  for (const k of Object.keys(after) as (keyof Schedule)[]) {
    if (HIDDEN_FIELDS.has(k as string)) continue;
    const from = (before as Record<string, unknown>)[k];
    const to = (after as Record<string, unknown>)[k];
    if (!same(from, to)) out.push({ field: k, from: norm(from), to: norm(to) });
  }
  return out;
}

/** 何も変わらない変更を落とす */
export const effectiveChanges = (changes: CellChange[]) =>
  changes.filter(c => cellDiffs(c.before, c.after).length > 0);

/** まだ保存していない分（貼り付け）に重ねる。同じ予定なら、最初の before を残して after を上書き */
export function mergeDraft(draft: CellChange[], add: CellChange[]): CellChange[] {
  const out = draft.map(c => ({ ...c, before: { ...c.before }, after: { ...c.after } }));
  for (const c of add) {
    const hit = out.find(o => o.id === c.id);
    if (!hit) {
      out.push({ ...c, before: { ...c.before }, after: { ...c.after } });
      continue;
    }
    for (const k of Object.keys(c.after) as (keyof Schedule)[]) {
      if (!(k in hit.before)) (hit.before as Record<string, unknown>)[k] = (c.before as Record<string, unknown>)[k];
      (hit.after as Record<string, unknown>)[k] = (c.after as Record<string, unknown>)[k];
    }
  }
  return out;
}

/** その予定のその項目が、まだ保存していない変更か */
export const draftHas = (draft: CellChange[], id: unknown, field: keyof Schedule) =>
  draft.some(c => c.id === id && field in c.after);

/** 画面に出す値（まだ保存していない分を重ねる）。変更が無ければ同じものを返す */
export function applyDraft(sched: Schedule, draft: CellChange[]): Schedule {
  const hit = draft.find(c => c.id === sched.id);
  return hit ? { ...sched, ...hit.after } : sched;
}

export const emptyHistory = (): CellHistory => ({ past: [], future: [] });

/** 新しく変えた。進む分は捨て、古いものから 50 件まで残す */
export function pushHistory(h: CellHistory, entry: HistoryEntry): CellHistory {
  const past = [...h.past, entry];
  return { past: past.slice(Math.max(0, past.length - HISTORY_LIMIT)), future: [] };
}

/** 戻す（いちばん新しいもの）。無ければ null */
export function undoStep(h: CellHistory): { entry: HistoryEntry; history: CellHistory } | null {
  if (h.past.length === 0) return null;
  const entry = h.past[h.past.length - 1];
  return { entry, history: { past: h.past.slice(0, -1), future: [entry, ...h.future] } };
}

/** 進む（いちばん最近戻したもの）。無ければ null */
export function redoStep(h: CellHistory): { entry: HistoryEntry; history: CellHistory } | null {
  if (h.future.length === 0) return null;
  const entry = h.future[0];
  return { entry, history: { past: [...h.past, entry], future: h.future.slice(1) } };
}

/**
 * 戻す・進むの前に、その後ほかで変わっていないか見る。
 * 戻すときは今の値が after のままか、進むときは before のままか。違う予定（消えた予定も）を返す
 */
export function conflictsOf(entry: HistoryEntry, current: Schedule[], dir: 'undo' | 'redo'): CellChange[] {
  return entry.changes.filter(c => {
    const now = current.find(s => s.id === c.id) as unknown as Record<string, unknown> | undefined;
    if (!now) return true;
    const expected = dir === 'undo' ? c.after : c.before;
    return Object.keys(expected).some(k => !HIDDEN_FIELDS.has(k) && !same(now[k], (expected as Record<string, unknown>)[k]));
  });
}

// セルの中で書き換えられる列（文字の列）。区分・種別・結果は選ぶ値なので、今までどおり選択肢・編集画面で変える
const INLINE_EDITABLE = new Set<keyof Schedule>([
  'request_number', 'type', 'box', 'unit_number', 'property_name', 'description',
  'target_time', 'staff_name', 'area', 'transport', 'co_worker', 'notes',
]);
export const isInlineEditableField = (f: keyof Schedule) => INLINE_EDITABLE.has(f);

/** 確認のポップに出す列の名前 */
export const FIELD_LABELS: Partial<Record<keyof Schedule, string>> = {
  division: '区分', request_number: '依頼番号', type: 'タイプ', box: 'BOX', unit_number: '号機',
  property_name: '物件名', work_type: '種別', description: '作業内容', target_time: '時間',
  staff_name: '対応者', area: 'エリア', transport: '移動', co_worker: '同行者', result: '結果', notes: '備考',
  // 月間予定表の列（対応者を変えるとコースと区分も一緒に変わる）
  prefecture: '県別', time_limit: 'TIME', course: 'コース',
  // 対応者の欄で「キャンセル」を選んだ・事由を入れたとき（utils/assigneeInput.ts）
  status: '状況',
};

/** 確認のポップに出す状況の値 */
export const STATUS_LABELS: Record<string, string> = { free: '通常', draft: '仮予定', confirmed: '確定', cancelled: 'キャンセル' };

// 備考の裏の目印のうち、書き換えても残すもの（同行のつながり・シートに送らない印）。拠点の目印は保存（App.tsx）で付く
const KEEP_NOTE_MARKERS = /\[__(?:parent_id:\d+|no_sync)__\]/g;

/** 書き換えた備考（目印なし）に、もとの備考にあった同行のつながり・シートに送らない印を付け直す */
export function keepNoteMarkers(newText: string, rawOld: string | null | undefined): string {
  const body = cleanMetadata(newText);
  const markers = String(rawOld || '').match(KEEP_NOTE_MARKERS) || [];
  return [body, ...markers].filter(Boolean).join(' ');
}

/** セルの中で書き換えるときに欄へ出す値（備考は裏の目印を外す） */
export const editableText = (field: keyof Schedule, v: unknown): string =>
  v === null || v === undefined ? '' : field === 'notes' ? cleanMetadata(String(v)) : String(v);
