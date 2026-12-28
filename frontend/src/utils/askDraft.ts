import { getShortName, normalizeRole, normalizeTargetTime, type Schedule, type Staff } from '../types';

// 「AIに頼む」で作りかけの予定。何が足りないかを決め、読み取った項目を当て、保存する形に直す。副作用なし。
// 仕様: specification.md 59 章

/** 中継（sql/shared/functions/fsm-ask/reading.ts の AskReading）が返す形。空文字 = 書かれていない、'-' = 消す */
export interface AskReading {
  intent: 'add' | 'who' | 'list' | 'yes' | 'stop' | 'other';
  refno: string;
  unit: string;
  date: string;
  person: string;
  time: string;
  workType: string;
  description: string;
  area: string;
}

export interface AskDuplicate {
  id: number | string;
  date: string;
  staffName: string;
}

export interface AskDraft {
  refno: string;
  unit: string;
  propertyName: string;
  area: string;
  prefecture: string;
  box: string;
  type: string;
  /** 同じ依頼番号でもう入っている予定 */
  duplicates: AskDuplicate[];
  date: string;
  /** 名簿の人の id。まだ決まっていなければ null */
  staffId: number | null;
  time: string;
  workType: string;
  description: string;
}

export const EMPTY_DRAFT: AskDraft = {
  refno: '', unit: '', propertyName: '', area: '', prefecture: '', box: '', type: '', duplicates: [],
  date: '', staffId: null, time: '', workType: '', description: '',
};

export type AskStep = 'refno' | 'date' | 'person' | 'workType' | 'confirm';

/** 次に聞くこと（足りないものを上から 1 つずつ）。時間と作業内容は無くても進む */
export const nextStep = (d: AskDraft): AskStep =>
  !d.refno ? 'refno' : !d.date ? 'date' : d.staffId == null ? 'person' : !d.workType ? 'workType' : 'confirm';

const cleared = (now: string, said: string): string => (said === '-' ? '' : said || now);

/** 読み取った日付・時間・種別・作業内容を当てる（人は名簿と照らすので matchPeople で別に決める） */
export const applyReading = (d: AskDraft, r: Pick<AskReading, 'date' | 'time' | 'workType' | 'description'>): AskDraft => ({
  ...d,
  date: r.date || d.date,
  time: r.time === '-' ? '' : normalizeTargetTime(r.time) || d.time,
  workType: r.workType || d.workType,
  description: cleared(d.description, r.description),
});

const plain = (s: string) => s.replace(/\s+/g, '');

/**
 * 書かれた名前に当たる人。1 人に決まらないときは全員返し、画面で選んでもらう（勝手に 1 人に決めない）。
 * 姓名がそのまま合う人 → 苗字・呼び名が合う人の順に見る。無効の人は入れない。
 * 苗字だけで現地対応者と予定管理者が当たったときは、現地に行く現地対応者を先に見る（例: 原）
 */
export const matchPeople = (staff: Staff[], name: string): Staff[] => {
  const said = plain(name);
  if (!said) return [];
  const active = staff.filter(st => st.is_active !== 0);
  const exact = active.filter(st => plain(st.name) === said);
  if (exact.length) return exact;
  const near = active.filter(st => getShortName(st.name) === said || plain(st.name).startsWith(said));
  const field = near.filter(st => normalizeRole(st.role) === 'staff');
  return field.length ? field : near;
};

/** 担当者マスタのコース番号から区分を決める（予定の画面と同じ: 1〜26 と番号なしは FTS、ほかは委託） */
const divisionOf = (member: Staff | undefined): string => {
  const c = String(member?.default_course ?? '').trim();
  const n = Number(c);
  return c === '' || (n >= 1 && n <= 26) ? 'FTS' : '委託';
};

/** 予定表に出す「ここに入る」の仮の予定の id（保存も並べ替えもしない） */
export const GHOST_ID = 'ask-ghost';
export const isGhost = (s: Pick<Schedule, 'id'>): boolean => String(s.id) === GHOST_ID;

/** 候補の計算と、予定表の「ここに入る」に使う仮の予定 */
export const draftSchedule = (d: AskDraft, staff: Staff[]): Schedule => {
  const member = staff.find(st => st.id === d.staffId);
  return {
    id: GHOST_ID, status: 'free', division: divisionOf(member), type: d.type || null, box: d.box || null, unit_number: d.unit || null,
    property_name: d.propertyName, work_type: d.workType || null, description: d.description || null, target_time: d.time || null,
    date: d.date, staff_id: member?.id ?? null, staff_name: member?.name, area: d.area || null, prefecture: d.prefecture || null,
    transport: null, co_worker: null, request_number: d.refno || null, time_limit: null, course: member?.default_course || null,
    result: null, notes: null, disorder_type: null, level: null, level_3: null, created_at: '', updated_at: '',
  } as Schedule;
};

/** 保存する中身（予定の画面で新しく足すときと同じ項目） */
export const draftPayload = (d: AskDraft, member: Staff, isTransferred: 0 | 1): Partial<Schedule> => ({
  status: 'free',
  division: divisionOf(member),
  type: d.type || null,
  box: d.box || null,
  unit_number: d.unit || null,
  property_name: d.propertyName,
  work_type: d.workType || null,
  description: d.description || null,
  target_time: d.time || null,
  date: d.date,
  staff_id: member.id,
  staff_name: member.name,
  area: d.area || null,
  prefecture: d.prefecture || null,
  transport: null,
  co_worker: null,
  request_number: d.refno || null,
  time_limit: null,
  course: member.default_course || null,
  result: null,
  notes: null,
  disorder_type: null,
  level: null,
  level_3: null,
  is_transferred: isTransferred,
});

/** 「12/29(火)」 */
export const dayLabel = (date: string): string => {
  const [y, m, d] = date.split('-').map(Number);
  return `${m}/${d}(${'日月火水木金土'[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
};

/** 文が依頼番号だけなら、その番号（AI に聞くまでもない） */
export const onlyRefno = (text: string): string => {
  const s = plain(text).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  return /^\d{11}$/.test(s) ? s : '';
};

/** 確認カードが出ているときの「はい」。文がまるごとその言葉のときだけ（読み違えて追加しないように AI には決めさせない） */
export const isPlainYes = (text: string): boolean => /^(はい|ok|おk|オーケー|追加して|追加する|追加|それで|それでいい|お願い|お願いします)[。!！]?$/i.test(text.trim());
export const isPlainStop = (text: string): boolean => /^(やめる|やめて|やめ|中止|いいえ)[。!！]?$/.test(text.trim());
