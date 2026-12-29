// Waypoint の差し戻しを、対応者のスマホに通知する中継（Web Push）。
// 共有 Supabase（bvhfmwrjrrqrpqvlzkyd）の Edge Function として置く。Waypoint の DB ではない。
//
// できること（body の action）:
//   key         … 登録に使う公開鍵を返す
//   subscribe   … この端末を、ログインした人の受け取り先として覚え、確かめの 1 通を送る
//   unsubscribe … この端末を外す
//   sendBack    … 予定の番号だけを受け取り、差し戻しの中身を Waypoint から読んで、その予定の対応者の端末へ送る（予定管理者だけ）
//
// 通す人: Waypoint のログイン（Microsoft）を確かめ、staff にメールがある人だけ（fsm-ask と同じ方式）。
//   文面と宛先は画面から受け取らない。Waypoint の DB に入っている差し戻しだけを送る。
// 鍵: Edge Function の Secrets に置く。WAYPOINT_VAPID_PUBLIC_KEY と WAYPOINT_VAPID_PRIVATE_KEY（scripts/make_push_keys.ps1 で作る）
// 受け取り先: 共有 Supabase の表 fsm_push_subscriptions（sql/shared/fsm_push.sql）。読み書きできるのはこの中継だけ
// 置き方: verify_jwt は false（Waypoint のトークンは共有 Supabase では検証できないため、ここで確かめる）。

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { cleanSubscription, sendBackMessage, sendPush, WELCOME_MESSAGE, type PushMessage, type PushSubscriptionKeys, type VapidKeys } from './push.ts';

const WAYPOINT_URL = 'https://llbefroolkndlyziiqgi.supabase.co';
const WAYPOINT_REF = 'llbefroolkndlyziiqgi';
const APP_URL = 'https://field-schedule-manager.vercel.app';
/** 予定管理者・開発者（types.ts の normalizeRole・canManageSchedules と同じ。admin は開発者の古い書き方） */
const MANAGE_ROLES = ['developer', 'admin', 'manager'];
const TABLE = 'fsm_push_subscriptions';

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
  'Access-Control-Allow-Origin': allowedOrigin(origin) ?? APP_URL,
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

type Member = { email: string; isManager: boolean; headers: Record<string, string> };
type Refusal = { status: number; error: string };
const NOT_LOGGED_IN: Refusal = { status: 401, error: 'ログインが確かめられません。ログインし直してください' };
const NOT_MEMBER: Refusal = { status: 403, error: '予定表のメンバーだけが使えます' };

const checkMember = async (token: string, apikey: string): Promise<Member | Refusal> => {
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
  if (!providers.includes('azure')) return NOT_MEMBER;
  const staffRes = await fetch(`${WAYPOINT_URL}/rest/v1/staff?select=email,role&email=ilike.${encodeURIComponent(email)}`, { headers });
  if (!staffRes.ok) return NOT_MEMBER;
  const rows = (await staffRes.json()) as { email?: string | null; role?: string | null }[];
  // ilike は _ などを記号として扱うので、返った行をそのまま信じず同じメールかを見る
  const me = rows.filter(r => (r.email || '').toLowerCase().trim() === email);
  if (me.length === 0) return NOT_MEMBER;
  return { email, isManager: me.some(r => MANAGE_ROLES.includes((r.role || '').trim().toLowerCase())), headers };
};

type SendBackRow = {
  id: number;
  staff_id: number | null;
  property_name: string | null;
  send_back_by: string | null;
  send_back_comment: string | null;
};

/** 差し戻し中の予定と、その対応者のメール。差し戻し中でなければ null。読むのは頼んだ人の権限で行う */
const readSendBack = async (id: number, headers: Record<string, string>): Promise<{ row: SendBackRow; email: string } | null> => {
  const cols = 'id,staff_id,property_name,send_back_by,send_back_comment';
  const waiting = 'send_back_at=not.is.null&send_back_fixed_at=is.null&admin_checked_at=is.null';
  const res = await fetch(`${WAYPOINT_URL}/rest/v1/schedules?select=${cols}&id=eq.${id}&${waiting}`, { headers });
  if (!res.ok) throw new Error(`schedules ${res.status}`);
  const row = ((await res.json()) as SendBackRow[])[0];
  if (!row) return null;
  if (row.staff_id == null) return { row, email: '' };
  const staffRes = await fetch(`${WAYPOINT_URL}/rest/v1/staff?select=email&id=eq.${row.staff_id}`, { headers });
  if (!staffRes.ok) throw new Error(`staff ${staffRes.status}`);
  const staff = ((await staffRes.json()) as { email?: string | null }[])[0];
  return { row, email: (staff?.email || '').toLowerCase().trim() };
};

const vapidKeys = (): VapidKeys | null => {
  const publicKey = (Deno.env.get('WAYPOINT_VAPID_PUBLIC_KEY') ?? '').trim();
  const privateKey = (Deno.env.get('WAYPOINT_VAPID_PRIVATE_KEY') ?? '').trim();
  return publicKey && privateKey ? { publicKey, privateKey } : null;
};

Deno.serve(async req => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) });
  if (req.method !== 'POST') return json({ error: 'POST だけ受け付けます' }, 405, origin);
  try {
    const me = await checkMember(req.headers.get('x-waypoint-token') ?? '', req.headers.get('x-waypoint-apikey') ?? '');
    if ('error' in me) return json({ error: me.error }, me.status, origin);
    const keys = vapidKeys();
    if (!keys) return json({ error: '通知の準備がまだできていません' }, 503, origin);

    const body = ((await req.json().catch(() => null)) ?? {}) as { action?: string; subscription?: unknown; endpoint?: unknown; scheduleId?: unknown; quiet?: unknown };
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

    /** 送って、端末側で消えていた登録は捨てる。届けた台数を返す */
    const deliver = async (subs: PushSubscriptionKeys[], message: PushMessage): Promise<number> => {
      const outcomes = await Promise.all(subs.map(s => sendPush(s, message, keys, APP_URL).catch(() => 'failed' as const)));
      const gone = subs.filter((_, i) => outcomes[i] === 'gone').map(s => s.endpoint);
      if (gone.length) await db.from(TABLE).delete().in('endpoint', gone);
      return outcomes.filter(o => o === 'sent').length;
    };

    if (body.action === 'key') return json({ publicKey: keys.publicKey }, 200, origin);

    if (body.action === 'subscribe') {
      const sub = cleanSubscription(body.subscription);
      if (!sub) return json({ error: 'この端末では通知を受け取れません' }, 400, origin);
      // 同じ端末で別の人がログインし直したときは、いまの人の受け取り先に替わる
      const { error } = await db.from(TABLE).upsert({ ...sub, email: me.email, updated_at: new Date().toISOString() }, { onConflict: 'endpoint' });
      if (error) throw new Error(`subscribe: ${error.message}`);
      return json({ sent: body.quiet === true ? 0 : await deliver([sub], WELCOME_MESSAGE) }, 200, origin);
    }

    if (body.action === 'unsubscribe') {
      if (typeof body.endpoint !== 'string') return json({ error: '端末が分かりません' }, 400, origin);
      const { error } = await db.from(TABLE).delete().eq('endpoint', body.endpoint).eq('email', me.email);
      if (error) throw new Error(`unsubscribe: ${error.message}`);
      return json({ ok: true }, 200, origin);
    }

    if (body.action === 'sendBack') {
      if (!me.isManager) return json({ error: '予定管理者だけが使えます' }, 403, origin);
      const id = Number(body.scheduleId);
      if (!Number.isSafeInteger(id) || id <= 0) return json({ error: '予定が分かりません' }, 400, origin);
      const found = await readSendBack(id, me.headers);
      if (!found) return json({ error: '差し戻し中の予定ではありません' }, 409, origin);
      if (!found.email) return json({ devices: 0, sent: 0 }, 200, origin);
      const { data, error } = await db.from(TABLE).select('endpoint, p256dh, auth').eq('email', found.email);
      if (error) throw new Error(`subscriptions: ${error.message}`);
      const subs = (data ?? []) as PushSubscriptionKeys[];
      return json({ devices: subs.length, sent: await deliver(subs, sendBackMessage(found.row)) }, 200, origin);
    }

    return json({ error: '頼みごとが分かりません' }, 400, origin);
  } catch (e) {
    console.error('[fsm-push]', e instanceof Error ? e.message : 'error');
    return json({ error: '通知の処理に失敗しました' }, 500, origin);
  }
});
