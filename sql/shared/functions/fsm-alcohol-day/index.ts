// Waypoint のアルコールチェックの画面に、FE動態（fe-dotai）が取り込んでいるアルコールチェックの元データを渡す中継。
// 共有 Supabase（bvhfmwrjrrqrpqvlzkyd）の Edge Function として置く。Waypoint の DB ではない。
//
// なぜ中継か: 元データ（fd_ac_*）は共有 Supabase にあり、FE動態の管理者しか読めない。Waypoint のログインは
//   Waypoint の Supabase（llbefroolkndlyziiqgi）のもので、共有 Supabase では「ログインしていない人」になる。
//   アルコールの記録は個人の情報なので anon に読ませる関数にはせず、ここで Waypoint のログインと役割を確かめてから返す。
//
// 確かめ方:
//   1. x-waypoint-token（Waypoint のログインの access token）を Waypoint の Supabase の /auth/v1/user に渡し、メールを得る
//      （x-waypoint-apikey は Waypoint の公開キー。sb_publishable_… か、ref が Waypoint の anon の JWT だけを受ける）
//   2. そのメールが開発者の一覧にあるか、Waypoint の staff の role が manager / developer / admin なら通す（Waypoint の App.tsx と同じ決め方）
// 返すもの:
//   { date } → 指定の日（cur）と前の日（prev）を、FE動態の repo.ts の fetchAcDay と同じ材料・同じ範囲で 1 日ずつ。
//     （FE動態の画面も前の日をもう 1 回 fetchAcDay して「前日に測っていない人」を出す。判定は画面で行う＝FE動態の judgeDay を移したもの）
//   { month: 'YYYY-MM' } → その月全体の材料を、FE動態の fetchAcMonth と同じ範囲で（月・年の表。2026-12-22 第 2 段）
// 読むだけ。書き込み（区分の修正・名前の紐付けなど）はしない。
//
// 置き方: verify_jwt は false（Waypoint のトークンは共有 Supabase では検証できないため、上の 1・2 で確かめる）。

import { createClient } from 'jsr:@supabase/supabase-js@2';

const WAYPOINT_URL = 'https://llbefroolkndlyziiqgi.supabase.co';
const WAYPOINT_REF = 'llbefroolkndlyziiqgi';
/** Waypoint の App.tsx の開発者の一覧と同じ */
const DEVELOPER_EMAILS = ['k_tomimoto@fts.co.jp', 'k_ueda@fts.co.jp', 'h_kurokawa@fts.co.jp'];
const ALLOWED_ROLES = ['manager', 'developer', 'admin'];

const allowedOrigin = (origin: string | null): string | null => {
  if (!origin) return null;
  try {
    const u = new URL(origin);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return origin;
    if (u.protocol === 'https:' && /^field-schedule-manager[a-z0-9-]*\.vercel\.app$/.test(u.hostname)) return origin;
  } catch {
    return null;
  }
  return null;
};

const corsHeaders = (origin: string | null): Record<string, string> => ({
  'Access-Control-Allow-Origin': allowedOrigin(origin) ?? 'https://field-schedule-manager.vercel.app',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-waypoint-token, x-waypoint-apikey',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
});

const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) } });

/** JWT の中身（検証はしない。どの Supabase のキーかを見るだけ） */
const jwtPayload = (jwt: string): Record<string, unknown> | null => {
  try {
    const part = jwt.split('.')[1] ?? '';
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')));
  } catch {
    return null;
  }
};

/** Waypoint の予定管理者・開発者か。だめなら理由を返す */
const checkWaypointUser = async (token: string, apikey: string): Promise<{ ok: true; email: string } | { ok: false; status: number; error: string }> => {
  // 本番の Waypoint は新しい形の公開キー（sb_publishable_…）、手元は古い形の anon キー（JWT）を使っている。
  // どちらも「公開してよいキー」だけを受ける（secret / service_role は受けない）。キーが Waypoint のものでなければ下の /auth/v1/user で弾かれる
  const key = apikey.startsWith('eyJ') ? jwtPayload(apikey) : null;
  const keyOk = apikey.startsWith('sb_publishable_') || (key != null && key.ref === WAYPOINT_REF && key.role === 'anon');
  if (!token || !keyOk) return { ok: false, status: 401, error: 'Waypoint のログインが確かめられません' };
  const headers = { apikey, Authorization: `Bearer ${token}` };
  const userRes = await fetch(`${WAYPOINT_URL}/auth/v1/user`, { headers });
  if (!userRes.ok) return { ok: false, status: 401, error: 'Waypoint のログインが確かめられません' };
  const user = (await userRes.json()) as { email?: string };
  const email = (user.email || '').toLowerCase().trim();
  if (!email) return { ok: false, status: 401, error: 'Waypoint のログインが確かめられません' };
  if (DEVELOPER_EMAILS.includes(email)) return { ok: true, email };
  const staffRes = await fetch(`${WAYPOINT_URL}/rest/v1/staff?select=role,email&email=ilike.${encodeURIComponent(email)}`, { headers });
  if (!staffRes.ok) return { ok: false, status: 403, error: '役割を確かめられません' };
  const rows = (await staffRes.json()) as { role?: string | null; email?: string | null }[];
  const role = rows.find(r => (r.email || '').toLowerCase().trim() === email)?.role?.toLowerCase().trim() ?? '';
  return ALLOWED_ROLES.includes(role) ? { ok: true, email } : { ok: false, status: 403, error: '予定管理者・開発者だけが見られます' };
};

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00+09:00`));

/** 日本時間の日付をずらす */
const shiftDate = (date: string, diff: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + diff * 24 * 3600_000).toISOString().slice(0, 10);
/** 日本時間のその日 0:00 と翌日 0:00（FE動態の dayRange と同じ。FE動態は端末の時刻＝日本時間で作る） */
const dayRange = (date: string) => ({ from: new Date(`${date}T00:00:00+09:00`).toISOString(), to: new Date(`${shiftDate(date, 1)}T00:00:00+09:00`).toISOString() });

type Db = ReturnType<typeof createClient>;
type Res = { data: unknown; error: { message: string } | null };
const ok = (r: Res, what: string): unknown[] => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return (r.data ?? []) as unknown[];
};

/** 日付で変わらない材料（FE動態の getShared と同じ） */
const fetchShared = async (db: Db) => {
  // 予約の紐付けは日付で絞らず全件。1 回 1000 行までなので 1000 行ずつ最後まで読む（FE動態の rawRestGetAll と同じ）
  const rsvLinks: unknown[] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = ok(await db.from('fd_ac_rsv_links').select('rsv_no,driver_id').order('rsv_no', { ascending: true }).range(offset, offset + 999), 'rsv_links');
    rsvLinks.push(...page);
    if (page.length < 1000) break;
  }
  const [drivers, vehicles, nameLinks, sync, changes] = await Promise.all([
    db.from('fd_ac_drivers').select('id,last_name,first_name,email,notice_email,status,excluded').then(r => ok(r, 'drivers')),
    db.from('fd_ac_vehicles').select('reg_no,model,base_user,funnavi_facility,daily_exempt').then(r => ok(r, 'vehicles')),
    db.from('fd_ac_name_links').select('id,source,raw_name,driver_id,active').eq('active', true).then(r => ok(r, 'name_links')),
    db.from('fd_ac_sync_status').select('*').then(r => ok(r, 'sync_status')),
    db.from('fd_ac_driver_changes').select('*').is('acknowledged_at', null).order('detected_at', { ascending: false }).limit(200).then(r => ok(r, 'driver_changes')),
  ]);
  return { drivers, vehicles, nameLinks, sync, changes, rsvLinks };
};

/** 1 日分の材料（FE動態の fetchAcDay と同じ範囲） */
const fetchDay = async (db: Db, date: string) => {
  const { from, to } = dayRange(date);
  // 夜勤の運転後のため、翌日 12:00 までの測定も取る
  const to12 = new Date(Date.parse(to) + 12 * 3600_000).toISOString();
  const [checks, reservations, leaves, duties, overrides, overrideLogs, notices, outages] = await Promise.all([
    db.from('fd_ac_checks').select('*').gte('measured_at', from).lt('measured_at', to12).then(r => ok(r, 'checks')),
    db.from('fd_ac_reservations').select('*').lt('starts_at', to).gt('ends_at', from).then(r => ok(r, 'reservations')),
    db.from('fd_ac_leaves').select('id,work_date,raw_name,driver_id,kind,source,evidence,active').eq('work_date', date).eq('active', true).then(r => ok(r, 'leaves')),
    db.from('fd_ac_duties').select('work_date,raw_name,kind,evidence,active').gte('work_date', shiftDate(date, -1)).lte('work_date', date).eq('active', true).then(r => ok(r, 'duties')),
    db.from('fd_ac_overrides').select('work_date,driver_id,category,reason').eq('work_date', date).then(r => ok(r, 'overrides')),
    db.from('fd_ac_override_log').select('*').eq('work_date', date).order('changed_at', { ascending: true }).then(r => ok(r, 'override_log')),
    db.from('fd_ac_notices').select('work_date,driver_id,timing,recipient,status,sent_at,decided_by_name').eq('work_date', date).then(r => ok(r, 'notices')),
    db.from('fd_ac_outages').select('work_date,reason').eq('work_date', date).then(r => ok(r, 'outages')),
  ]);
  return { date, checks, reservations, leaves, duties, overrides, overrideLogs, notices, outages };
};

/** 1000 行ずつ最後まで読む（PostgREST は 1 回 1000 行まで。FE動態の rawRestGetAll と同じ） */
const readAll = async (make: (from: number, to: number) => PromiseLike<Res>, what: string): Promise<unknown[]> => {
  const out: unknown[] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = ok(await make(offset, offset + 999), what);
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
};

const isMonth = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** 月全体の材料（FE動態の fetchAcMonth と同じ範囲。月の初日 0:00 〜 翌月の初日 0:00、日本時間） */
const fetchMonth = async (db: Db, month: string) => {
  const [y, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const last = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  const f = new Date(`${first}T00:00:00+09:00`).toISOString();
  const t = new Date(`${next}T00:00:00+09:00`).toISOString();
  const [drivers, checks, reservations, leaves, duties, vehicles, nameLinks, overrides, rsvLinks, outages] = await Promise.all([
    db.from('fd_ac_drivers').select('id,last_name,first_name,email,notice_email,status,excluded').then(r => ok(r, 'drivers')),
    readAll((a, b) => db.from('fd_ac_checks').select('*').gte('measured_at', f).lt('measured_at', t).order('measured_at', { ascending: true }).order('id', { ascending: true }).range(a, b), 'checks'),
    readAll((a, b) => db.from('fd_ac_reservations').select('*').lt('starts_at', t).gt('ends_at', f).order('starts_at', { ascending: true }).order('rsv_no', { ascending: true }).range(a, b), 'reservations'),
    readAll((a, b) => db.from('fd_ac_leaves').select('id,work_date,raw_name,driver_id,kind,source,evidence,active').gte('work_date', first).lte('work_date', last).eq('active', true).order('work_date', { ascending: true }).order('id', { ascending: true }).range(a, b), 'leaves'),
    readAll((a, b) => db.from('fd_ac_duties').select('work_date,raw_name,kind,evidence,active').gte('work_date', first).lte('work_date', last).eq('active', true).order('work_date', { ascending: true }).order('id', { ascending: true }).range(a, b), 'duties'),
    db.from('fd_ac_vehicles').select('reg_no,model,base_user,funnavi_facility,daily_exempt').then(r => ok(r, 'vehicles')),
    db.from('fd_ac_name_links').select('id,source,raw_name,driver_id,active').eq('active', true).then(r => ok(r, 'name_links')),
    readAll((a, b) => db.from('fd_ac_overrides').select('work_date,driver_id,category,reason').gte('work_date', first).lte('work_date', last).order('work_date', { ascending: true }).order('driver_id', { ascending: true }).range(a, b), 'overrides'),
    readAll((a, b) => db.from('fd_ac_rsv_links').select('rsv_no,driver_id').order('rsv_no', { ascending: true }).range(a, b), 'rsv_links'),
    db.from('fd_ac_outages').select('work_date,reason').gte('work_date', first).lte('work_date', last).then(r => ok(r, 'outages')),
  ]);
  return { date: first, drivers, checks, reservations, leaves, duties, vehicles, nameLinks, overrides, rsvLinks, outages };
};

Deno.serve(async req => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) });
  if (req.method !== 'POST') return json({ error: 'POST だけ受け付けます' }, 405, origin);

  try {
    const check = await checkWaypointUser(req.headers.get('x-waypoint-token') ?? '', req.headers.get('x-waypoint-apikey') ?? '');
    if (!check.ok) return json({ error: check.error }, check.status, origin);

    const body = (await req.json().catch(() => ({}))) as { date?: unknown; month?: unknown };
    if (body.month !== undefined) {
      if (!isMonth(body.month)) return json({ error: '月（YYYY-MM）を指定してください' }, 400, origin);
      const mdb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
      return json({ month: await fetchMonth(mdb, body.month) }, 200, origin);
    }
    if (!isDate(body.date)) return json({ error: '日付（YYYY-MM-DD）を指定してください' }, 400, origin);
    const date = body.date;
    const prev = shiftDate(date, -1);

    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const [shared, cur, prevDay] = await Promise.all([fetchShared(db), fetchDay(db, date), fetchDay(db, prev)]);
    return json({ shared, cur, prev: prevDay }, 200, origin);
  } catch (e) {
    console.error('[fsm-alcohol-day]', e);
    return json({ error: '読み込めませんでした' }, 500, origin);
  }
});
