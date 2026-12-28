// Waypoint の「AIに頼む」の中継。書いた文を AI に読ませて、日付・人・時間などの項目だけを返す。
// 共有 Supabase（bvhfmwrjrrqrpqvlzkyd）の Edge Function として置く。Waypoint の DB ではない。
//
// すること・しないこと:
//   - 文の読み取りだけ。予定の保存・物件の検索はしない（画面が、いつもの保存の道を通す）
//   - AI に渡すのは、書いた文・種別の一覧・作りかけの日付と時間と種別と名前だけ。物件名・住所・名簿は渡さない
//   - 文もログに残さない（失敗の種類だけを残す）
//
// AI: Claude を先に使い、使えないとき（鍵が無い・残高切れ・混雑・時間切れ）は Gemini の無料枠に切り替える。
//   鍵は Edge Function の Secrets に置く: WAYPOINT_ANTHROPIC_API_KEY（この窓専用の枠の鍵）と GEMINI_API_KEY
//
// 通す人: Waypoint のログイン（Microsoft）を確かめ、staff の権限が予定管理者・開発者の人だけ。
// 置き方: verify_jwt は false（Waypoint のトークンは共有 Supabase では検証できないため、ここで確かめる。fsm-staff-directory と同じ方式）。

import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { cleanReading, cleanRequest, READING_SCHEMA, SYSTEM_PROMPT, userContent, type AskReading, type AskRequest } from './reading.ts';

const WAYPOINT_URL = 'https://llbefroolkndlyziiqgi.supabase.co';
const WAYPOINT_REF = 'llbefroolkndlyziiqgi';
/** 予定を足せる権限（types.ts の normalizeRole・canManageSchedules と同じ。admin は開発者の古い書き方） */
const MANAGE_ROLES = ['developer', 'admin', 'manager'];
const CLAUDE_MODEL = 'claude-opus-5-6';
const GEMINI_MODEL = 'gemini-3.5-flash-lite';
/** 画面は 30 秒で打ち切るので、2 つ合わせてもそれより短くする */
const CLAUDE_TIMEOUT_MS = 14_000;
const GEMINI_TIMEOUT_MS = 10_000;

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
const NOT_LOGGED_IN: Check = { ok: false, status: 401, error: 'ログインが確かめられません。ログインし直してください' };
const NOT_MANAGER: Check = { ok: false, status: 403, error: '予定管理者だけが使えます' };

const checkManager = async (token: string, apikey: string): Promise<Check> => {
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
  if (!providers.includes('azure')) return NOT_MANAGER;
  const staffRes = await fetch(`${WAYPOINT_URL}/rest/v1/staff?select=email,role&email=ilike.${encodeURIComponent(email)}`, { headers });
  if (!staffRes.ok) return NOT_MANAGER;
  const rows = (await staffRes.json()) as { email?: string | null; role?: string | null }[];
  // ilike は _ などを記号として扱うので、返った行をそのまま信じず同じメールかを見る
  const me = rows.filter(r => (r.email || '').toLowerCase().trim() === email);
  return me.some(r => MANAGE_ROLES.includes((r.role || '').trim().toLowerCase())) ? { ok: true } : NOT_MANAGER;
};

const parseReading = (text: string, req: AskRequest): AskReading => {
  const reading = cleanReading(JSON.parse(text), req);
  if (!reading) throw new Error('返事の形が違います');
  return reading;
};

const readWithClaude = async (req: AskRequest, apiKey: string): Promise<AskReading> => {
  const client = new Anthropic({ apiKey, timeout: CLAUDE_TIMEOUT_MS, maxRetries: 0 });
  const res = await client.beta.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 4000,
    // 短い文から項目を抜き出すだけなので、考える量はいちばん少なくする
    output_config: { effort: 'low', format: { type: 'json_schema', schema: READING_SCHEMA } },
    // 安全の判定で断られたときは、同じ呼び出しの中で別の Claude に回してもらう
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: userContent(req) }],
  });
  if (res.stop_reason !== 'end_turn') throw new Error(`stop_reason ${res.stop_reason}`);
  const texts = res.content.flatMap(b => (b.type === 'text' ? [b.text] : []));
  return parseReading(texts[texts.length - 1] ?? '', req);
};

const readWithGemini = async (req: AskRequest, apiKey: string): Promise<AskReading> => {
  // 送り直しも含めて、この時間で打ち切る
  const signal = AbortSignal.timeout(GEMINI_TIMEOUT_MS);
  const send = () => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: `${SYSTEM_PROMPT}\n\n次の JSON Schema に合う JSON だけを返す:\n${JSON.stringify(READING_SCHEMA)}` }] },
      contents: [{ role: 'user', parts: [{ text: userContent(req) }] }],
      generationConfig: { responseMimeType: 'application/json' },
    }),
  });
  let res = await send();
  // 503 は一瞬の混雑のことが多いので、1 回だけ送り直す（429 は回数の上限なので送り直さない）
  if (res.status === 503) {
    await res.body?.cancel();
    await new Promise(r => setTimeout(r, 800));
    res = await send();
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`HTTP ${res.status}`);
  }
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  const text = (data.candidates?.[0]?.content?.parts ?? []).filter(p => !p.thought).map(p => p.text ?? '').join('');
  return parseReading(text, req);
};

/** ログに残すのは失敗の種類だけ（書いた文は残さない） */
const reason = (e: unknown): string =>
  e instanceof Anthropic.APIError ? `${e.name} ${e.status ?? ''}` : e instanceof SyntaxError ? 'JSON を読めません' : e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 120) : 'unknown';

Deno.serve(async req => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) });
  if (req.method !== 'POST') return json({ error: 'POST だけ受け付けます' }, 405, origin);
  try {
    const check = await checkManager(req.headers.get('x-waypoint-token') ?? '', req.headers.get('x-waypoint-apikey') ?? '');
    if (!check.ok) return json({ error: check.error }, check.status, origin);
    const ask = cleanRequest(await req.json().catch(() => null));
    if (!ask) return json({ error: '500 文字までの文で書いてください' }, 400, origin);

    const providers = [
      { name: 'claude', key: Deno.env.get('WAYPOINT_ANTHROPIC_API_KEY'), read: readWithClaude },
      { name: 'gemini', key: Deno.env.get('GEMINI_API_KEY'), read: readWithGemini },
    ].filter(p => !!p.key);
    if (providers.length === 0) return json({ error: 'AI の鍵がまだ入っていません' }, 503, origin);
    for (const p of providers) {
      try {
        return json({ reading: await p.read(ask, p.key!), by: p.name }, 200, origin);
      } catch (e) {
        console.error(`[fsm-ask] ${p.name}: ${reason(e)}`);
      }
    }
    return json({ error: 'AI が混み合っていて読み取れませんでした。少し待ってから、もう一度送ってください' }, 502, origin);
  } catch (e) {
    console.error('[fsm-ask]', reason(e));
    return json({ error: '読み取れませんでした' }, 500, origin);
  }
});
