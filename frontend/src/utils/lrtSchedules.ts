import { supabase } from '../supabaseClient';
import { resolveStaffBranch, type Schedule, type Staff } from '../types';
import { resolvePlace } from './addressResolver';
import { PREF47, prefFullName } from './placeTone';
import { jstHm } from './feEvents';

/**
 * LRT（宅配ロッカー工事進行管理）の予定を読み込み、予定表の Schedule の形にする。
 *
 * - LRT の API に、予定表にログインしている人のアクセストークンを付けて問い合わせる
 *   （LRT 側がこのトークンを予定表の Supabase に確かめる。予定表側に秘密の鍵は要らない）
 * - 担当者はメールアドレスで予定表のスタッフにひも付ける。予定表にいない人の予定は出さない
 * - 予定表の DB には保存しない（表示用。id は "lrt:..." の文字列）
 */

const LRT_BASE_URL = (import.meta.env.VITE_LRT_URL || 'https://locker-pm-admin-omega.vercel.app').replace(/\/$/, '');

type LrtTaskStatus = 'pending' | 'scheduling' | 'confirmed' | 'done';

/** LRT の画面と同じ呼び方 */
export const LRT_TASK_STATUS_LABEL: Record<LrtTaskStatus, string> = {
  pending: '未定',
  scheduling: '予定調整中',
  confirmed: '確定',
  done: '完了',
};

export interface LrtExternalSchedule {
  date: string;
  email: string;
  name: string;
  role: 'assignee' | 'companion';
  projectId: string;
  unitNumber: string;
  propertyName: string;
  prefecture: string | null;
  address: string | null;
  tasks: { label: string; status: LrtTaskStatus }[];
  coWorkers: string[];
  /** 予定表で並び替えた順番（並び替えていなければ null） */
  sortOrder?: number | null;
}

/** 並び替えたときに置く番号が無い LRT の予定は、その人の予定の最後に出す */
export const LRT_DEFAULT_SORT_ORDER = 9999;

/** 予定表のスタッフにひも付けて Schedule の形にする（ひも付かないものは捨てる） */
/** LRT の完了時刻のキー（sql/lrt_done_times.sql の key と同じ）: 'projectId|日付|メール（小文字）' */
export const lrtDoneKeyOf = (item: Pick<LrtExternalSchedule, 'projectId' | 'date' | 'email'>): string =>
  `${item.projectId}|${item.date}|${(item.email || '').toLowerCase().trim()}`;

const isLrtAllDone = (item: LrtExternalSchedule) => item.tasks.length > 0 && item.tasks.every(t => t.status === 'done');

const prevYmd = (ymd: string) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

/** 完了時刻を見張る LRT の予定（昨日と今日）を「まだ」と「完了」に分ける */
export const lrtDoneProbe = (items: LrtExternalSchedule[], today: string): { open: string[]; done: string[] } => {
  const days = new Set([today, prevYmd(today)]);
  const open: string[] = [];
  const done: string[] = [];
  for (const item of items) {
    if (!days.has(item.date)) continue;
    (isLrtAllDone(item) ? done : open).push(lrtDoneKeyOf(item));
  }
  return { open: [...new Set(open)], done: [...new Set(done)] };
};

/**
 * LRT の完了時刻を DB（sql/lrt_done_times.sql）に知らせて、分かっている完了時刻を受け取る。
 * LRT の API は完了した時刻を返さないので、Waypoint が「まだ」→「完了」を見た時刻を完了時刻にする（5 分ごとの読み直しで見る）。
 * SQL を流す前・読めないときは空（完了時刻を出さないだけ）。
 */
export const syncLrtDoneTimes = async (items: LrtExternalSchedule[], today: string): Promise<Record<string, string>> => {
  const { open, done } = lrtDoneProbe(items, today);
  if (open.length === 0 && done.length === 0) return {};
  const { data, error } = await supabase.rpc('fsm_lrt_done_times', { p_open: open, p_done: done });
  if (error) throw error;
  const out: Record<string, string> = {};
  for (const r of (data || []) as { key: string; done_at: string | null }[]) if (r.done_at) out[r.key] = r.done_at;
  return out;
};

/**
 * LRT の住所から県別・エリアを決める（表・カードのエリアに県ではなく市区町村を出すため。2026-12-21 上田さん「県、府じゃないでしょ（市区町村でしょ）」）。
 * 政令市は区だけ（大阪市城東区 → 城東区）、関東は手入力の予定と同じ値（23・中央区T など）。県が抜けた住所は県を前に足して読む。
 * 読めないときは今までどおり県だけ。
 */
/**
 * LRT の住所を「県名から始まる住所」にそろえる。LRT の住所は「大阪 〒545-0001 大阪府大阪市阿倍野区…」のように
 * 頭に県の略と郵便番号が付くことがあるので、郵便番号と空白を外し、本当の県名（大阪府・滋賀県…）が出てくればそこから読む。
 * 県名が無ければ、頭の県の略を外して県別の正式名を前に付ける
 */
export const normalizeLrtAddress = (rawAddress: string | null | undefined, rawPref: string | null | undefined): string => {
  const pref = (rawPref || '').trim();
  let a = (rawAddress || '').replace(/〒?\s*\d{3}[-－‐ー]?\d{4}/g, ' ').replace(/[\s\u3000]+/g, ' ').trim();
  if (!a) return '';
  const hits = PREF47.map(p => ({ p, i: a.indexOf(p) })).filter(h => h.i >= 0).sort((x, y) => x.i - y.i);
  if (hits.length) return a.slice(hits[0].i).replace(/ /g, '');
  const short = pref.replace(/[都道府県]$/, '');
  if (short && (a.startsWith(`${short} `) || a.startsWith(`${pref} `))) a = a.slice(a.indexOf(' ') + 1);
  a = a.replace(/ /g, '');
  const full = pref ? prefFullName(pref) : '';
  return full && !a.startsWith(full) ? `${full}${a}` : a;
};

const lrtPlaceOf = (item: Pick<LrtExternalSchedule, 'prefecture' | 'address'>): { prefecture: string | null; area: string | null } => {
  const full = normalizeLrtAddress(item.address, item.prefecture);
  if (!full) return { prefecture: item.prefecture, area: null };
  const r = resolvePlace(full);
  if (!r.area) return { prefecture: item.prefecture, area: null };
  return { prefecture: r.prefecture || item.prefecture, area: r.area };
};

export const toLrtSchedules = (items: LrtExternalSchedule[], staff: Staff[], doneTimes: Record<string, string> = {}): Schedule[] => {
  const staffByEmail = new Map<string, Staff>();
  for (const st of staff) {
    const email = (st.email || '').toLowerCase().trim();
    if (email) staffByEmail.set(email, st);
  }

  const result: Schedule[] = [];
  for (const item of items) {
    const member = staffByEmail.get((item.email || '').toLowerCase().trim());
    if (!member) continue;

    const statuses = item.tasks.map(t => t.status);
    const allDone = statuses.length > 0 && statuses.every(s => s === 'done');
    const allFixed = statuses.length > 0 && statuses.every(s => s === 'confirmed' || s === 'done');
    const taskLabel = item.tasks.map(t => t.label).join('・');
    const place = lrtPlaceOf(item);

    result.push({
      id: `lrt:${item.projectId}:${item.date}:${member.id}`,
      source: 'lrt',
      lrt_url: `${LRT_BASE_URL}/projects/${item.projectId}`,
      lrt_detail: {
        projectId: item.projectId,
        email: (item.email || '').toLowerCase().trim(),
        role: item.role,
        address: item.address,
        prefecture: item.prefecture,
        tasks: item.tasks,
        coWorkers: item.coWorkers,
      },
      status: allFixed ? 'confirmed' : 'draft',
      // 区分は予定表で手入力したときと同じ決め方（コース90番台は委託、それ以外は FTS）
      division: Number(member.default_course) >= 90 ? '委託' : 'FTS',
      type: null,
      box: null,
      unit_number: item.unitNumber,
      property_name: item.propertyName,
      work_type: '工事',
      description: item.role === 'companion' ? `${taskLabel}（同行）` : taskLabel,
      target_time: null,
      date: item.date,
      staff_id: member.id,
      area: place.area,
      prefecture: place.prefecture,
      transport: null,
      co_worker: item.coWorkers.length > 0 ? item.coWorkers.join('、') : null,
      request_number: null,
      time_limit: null,
      course: member.default_course ?? null,
      result: allDone ? '完了' : null,
      // 完了時刻は Waypoint が「まだ」→「完了」を見た時刻（分からなければ空）
      completed_at: allDone && doneTimes[lrtDoneKeyOf(item)] ? jstHm(doneTimes[lrtDoneKeyOf(item)]) : null,
      notes: null,
      disorder_type: null,
      is_transferred: 1,
      level: null,
      level_3: null,
      sort_order: item.sortOrder ?? LRT_DEFAULT_SORT_ORDER,
      created_at: '',
      updated_at: '',
      branch: resolveStaffBranch(member),
      staff_name: member.name,
      staff_email: member.email,
      staff_course: member.default_course,
    });
  }
  return result;
};

/** LRT の予定を読めなかったときの理由（status は HTTP の番号。401 はログインが切れている） */
export class LrtLoadError extends Error {
  readonly status: number;
  constructor(status: number, reason: string | null) {
    super(`LRT の予定を読み込めませんでした (${status}${reason ? `: ${reason}` : ''})`);
    this.name = 'LrtLoadError';
    this.status = status;
  }
}

/** 期間（YYYY-MM-DD）の LRT の予定を読み込む。読めないときは理由つきで投げる */
export const fetchLrtSchedules = async (from: string, to: string): Promise<LrtExternalSchedule[]> => {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return [];

  const url = `${LRT_BASE_URL}/api/external/schedules?from=${from}&to=${to}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new LrtLoadError(res.status, typeof body?.error === 'string' ? body.error : null);
  }
  const body = await res.json();
  return Array.isArray(body?.schedules) ? body.schedules : [];
};

const toYmd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 読み込む期間: 前月の1日 〜 4か月後の月末（LRT 側の上限 200 日以内） */
export const lrtFetchRange = (today = new Date()): { from: string; to: string } => {
  const from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const to = new Date(today.getFullYear(), today.getMonth() + 5, 0);
  return { from: toYmd(from), to: toYmd(to) };
};

export interface LrtOrder {
  projectId: string;
  date: string;
  email: string;
  sortOrder: number;
}

const orderKeyOf = (projectId: string, date: string, email: string) =>
  `${projectId}|${date}|${email.toLowerCase().trim()}`;

/**
 * 並び替えの結果（id と番号）のうち LRT の予定のぶんを、LRT に保存する形にする。
 * 見つからない id（読み直しで消えた予定など）は捨てる。
 */
export const toLrtOrders = (
  orders: { id: number | string; sort_order: number }[],
  lrtSchedules: Schedule[],
): LrtOrder[] => {
  const byId = new Map(lrtSchedules.map(s => [String(s.id), s]));
  const result: LrtOrder[] = [];
  for (const o of orders) {
    const s = byId.get(String(o.id));
    const d = s?.lrt_detail;
    if (!s || !d) continue;
    result.push({ projectId: d.projectId, date: s.date, email: d.email, sortOrder: o.sort_order });
  }
  return result;
};

/** 保存した順番を、読み込んだ LRT の予定に反映する（読み直しを待たずに画面を変える） */
export const applyLrtOrders = (items: LrtExternalSchedule[], orders: LrtOrder[]): LrtExternalSchedule[] => {
  if (orders.length === 0) return items;
  const byKey = new Map(orders.map(o => [orderKeyOf(o.projectId, o.date, o.email), o.sortOrder]));
  return items.map(item => {
    const next = byKey.get(orderKeyOf(item.projectId, item.date, item.email || ''));
    return next === undefined ? item : { ...item, sortOrder: next };
  });
};

/** 予定表で並び替えた LRT の予定の順番を LRT に保存する。保存できないときは理由つきで投げる */
export const saveLrtOrders = async (orders: LrtOrder[]): Promise<void> => {
  if (orders.length === 0) return;
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('ログインし直してから並び替えてください。');
  const res = await fetch(`${LRT_BASE_URL}/api/external/schedules`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ orders }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(`LRT の予定の並び順を保存できませんでした (${res.status}${body?.error ? `: ${body.error}` : ''})`);
  }
};
