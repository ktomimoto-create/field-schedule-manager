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
// 返すもの: 指定の日と前の日の材料（FE動態の repo.ts の fetchAcDay と同じ列）。判定は画面で行う（FE動態の judgeDay を移したもの）。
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

const prevDate = (date: string): string => new Date(Date.parse(`${date}T00:00:00+09:00`) - 24 * 3600_000 + 9 * 3600_000).toISOString().slice(0, 10);

Deno.serve(async req => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) });
  if (req.method !== 'POST') return json({ error: 'POST だけ受け付けます' }, 405, origin);

  try {
    const check = await checkWaypointUser(req.headers.get('x-waypoint-token') ?? '', req.headers.get('x-waypoint-apikey') ?? '');
    if (!check.ok) return json({ error: check.error }, check.status, origin);

    const body = (await req.json().catch(() => ({}))) as { date?: unknown };
    if (!isDate(body.date)) return json({ error: '日付（YYYY-MM-DD）を指定してください' }, 400, origin);
    const date = body.date;
    const prev = prevDate(date);

    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const ok = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
      if (r.error) throw new Error(`${what}: ${r.error.message}`);
      return (r.data ?? []) as T;
    };
    // 日本時間の前の日の 0 時から、指定の日の翌日 0 時まで（前の日の分もまとめて読む）
    const from = new Date(`${prev}T00:00:00+09:00`).toISOString();
    const to = new Date(Date.parse(`${date}T00:00:00+09:00`) + 24 * 3600_000).toISOString();

    const [drivers, checks, reservations, leaves, duties, vehicles, nameLinks, overrides, sync, changes] = await Promise.all([
      db.from('fd_ac_drivers').select('id,last_name,first_name,email,status,excluded').then(r => ok(r, 'drivers')),
      db.from('fd_ac_checks').select('*').gte('measured_at', from).lt('measured_at', to).then(r => ok(r, 'checks')),
      db.from('fd_ac_reservations').select('*').lt('starts_at', to).gt('ends_at', from).then(r => ok(r, 'reservations')),
      db.from('fd_ac_leaves').select('id,work_date,raw_name,driver_id,kind,source,evidence,active').in('work_date', [prev, date]).eq('active', true).then(r => ok(r, 'leaves')),
      db.from('fd_ac_duties').select('work_date,raw_name,evidence,active').in('work_date', [prev, date]).eq('active', true).then(r => ok(r, 'duties')),
      db.from('fd_ac_vehicles').select('reg_no,model,base_user,funnavi_facility,daily_exempt').then(r => ok(r, 'vehicles')),
      db.from('fd_ac_name_links').select('id,source,raw_name,driver_id,active').eq('active', true).then(r => ok(r, 'name_links')),
      db.from('fd_ac_overrides').select('work_date,driver_id,category,reason').in('work_date', [prev, date]).then(r => ok(r, 'overrides')),
      db.from('fd_ac_sync_status').select('*').then(r => ok(r, 'sync_status')),
      db.from('fd_ac_driver_changes').select('*').is('acknowledged_at', null).order('detected_at', { ascending: false }).limit(200).then(r => ok(r, 'driver_changes')),
    ]);

    return json({ date, prev, drivers, checks, reservations, leaves, duties, vehicles, nameLinks, overrides, sync, changes }, 200, origin);
  } catch (e) {
    console.error('[fsm-alcohol-day]', e);
    return json({ error: '読み込めませんでした' }, 500, origin);
  }
});
