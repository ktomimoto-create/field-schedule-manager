// Waypoint の画面に、その日の車・バイクの使い方（共有 Supabase の関数 fsm_vehicle_day）を渡す中継。
// 共有 Supabase（bvhfmwrjrrqrpqvlzkyd）の Edge Function として置く。Waypoint の DB ではない。
//
// なぜ中継か: Waypoint のログインは Waypoint の Supabase（llbefroolkndlyziiqgi）のもので、共有 Supabase では
//   使えない。ここで Waypoint のログインを確かめてから返す（確かめ方は fsm-staff-directory と同じ。直すときは両方直す）。
//
// 受け取るもの: { date: 'YYYY-MM-DD', names: 苗字の配列（300 件・1 件 20 文字まで） }
// 置き方: verify_jwt は false（Waypoint のトークンは共有 Supabase では検証できないため、ここで確かめる）。
// 読むだけで、書き込みはしない。

import { createClient } from 'jsr:@supabase/supabase-js@2';

const WAYPOINT_URL = 'https://llbefroolkndlyziiqgi.supabase.co';
const WAYPOINT_REF = 'llbefroolkndlyziiqgi';
const COMPANY_DOMAIN = '@fts.co.jp';
const MAX_NAMES = 300;
const MAX_NAME_LENGTH = 20;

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
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(origin) } });

/** JWT の中身（検証はしない。どの Supabase のキーかを見るだけ） */
const jwtPayload = (jwt: string): Record<string, unknown> | null => {
  try {
    const part = jwt.split('.')[1] ?? '';
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')));
  } catch {
    return null;
  }
};

type Check = { ok: true } | { ok: false; status: number; error: string };
const NOT_LOGGED_IN: Check = { ok: false, status: 401, error: 'Waypoint のログインが確かめられません' };

const checkWaypointUser = async (token: string, apikey: string): Promise<Check> => {
  const key = apikey.startsWith('eyJ') ? jwtPayload(apikey) : null;
  const keyOk = apikey.startsWith('sb_publishable_') || (key != null && key.ref === WAYPOINT_REF && key.role === 'anon');
  if (!token || !keyOk) return NOT_LOGGED_IN;
  const headers = { apikey, Authorization: `Bearer ${token}` };
  const userRes = await fetch(`${WAYPOINT_URL}/auth/v1/user`, { headers });
  if (!userRes.ok) return NOT_LOGGED_IN;
  // app_metadata は Supabase が付けるもので、本人は書き換えられない（user_metadata は使わない）
  const user = (await userRes.json()) as { email?: string; app_metadata?: { provider?: string; providers?: string[] } };
  const email = (user.email || '').toLowerCase().trim();
  if (!email) return NOT_LOGGED_IN;
  const providers = user.app_metadata?.providers ?? [user.app_metadata?.provider ?? ''];
  if (!providers.includes('azure')) return { ok: false, status: 403, error: 'Microsoft でログインした人だけが見られます' };
  if (email.endsWith(COMPANY_DOMAIN)) return { ok: true };

  const staffRes = await fetch(`${WAYPOINT_URL}/rest/v1/staff?select=email&email=ilike.${encodeURIComponent(email)}`, { headers });
  if (!staffRes.ok) return { ok: false, status: 403, error: 'メンバーか確かめられません' };
  const rows = (await staffRes.json()) as { email?: string | null }[];
  // ilike は _ などを記号として扱うので、返った行をそのまま信じず同じメールかを見る
  return rows.some(r => (r.email || '').toLowerCase().trim() === email) ? { ok: true } : { ok: false, status: 403, error: '予定表のメンバーだけが見られます' };
};

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const isNames = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_NAMES && v.every(n => typeof n === 'string' && n.length <= MAX_NAME_LENGTH);

Deno.serve(async req => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) });
  if (req.method !== 'POST') return json({ error: 'POST だけ受け付けます' }, 405, origin);
  try {
    const check = await checkWaypointUser(req.headers.get('x-waypoint-token') ?? '', req.headers.get('x-waypoint-apikey') ?? '');
    if (!check.ok) return json({ error: check.error }, check.status, origin);

    const { date, names } = ((await req.json().catch(() => null)) ?? {}) as { date?: unknown; names?: unknown };
    if (!isDate(date) || !isNames(names)) return json({ error: '日付か名前の形が違います' }, 400, origin);

    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data, error } = await db.rpc('fsm_vehicle_day', { p_date: date, p_names: names });
    if (error) throw new Error(error.message);
    return json({ uses: data ?? [] }, 200, origin);
  } catch (e) {
    console.error('[fsm-vehicle-day]', e);
    return json({ error: '車の使い方を読み込めませんでした' }, 500, origin);
  }
});
