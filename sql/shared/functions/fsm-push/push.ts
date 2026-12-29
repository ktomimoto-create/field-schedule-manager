// Web Push を 1 通送るための部品（暗号化・署名・通知の文面・受け取り先の検査）。index.ts から使う。
// 外部の部品は使わず WebCrypto だけで書く（RFC 8291 の暗号化と RFC 8292 の署名）。
// 検査は frontend/src/utils/pushRelay.test.ts（RFC 8291 の見本の値と、受け取る側としての復号）。

export type PushSubscriptionKeys = { endpoint: string; p256dh: string; auth: string };
export type VapidKeys = { publicKey: string; privateKey: string };
export type PushMessage = { title: string; body: string; tag: string };

type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();

export const toB64Url = (bytes: Bytes): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const fromB64Url = (text: string): Bytes => {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), c => c.charCodeAt(0));
};

const concat = (...parts: Bytes[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

const hkdf = async (salt: Bytes, secret: Bytes, info: Bytes, length: number): Promise<Bytes> => {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
};

/** 公開鍵（65 バイト: 0x04 + x + y）と秘密の値から JWK を作る */
const toJwk = (publicKey: Bytes, privateKey?: string): JsonWebKey => ({
  kty: 'EC',
  crv: 'P-256',
  x: toB64Url(publicKey.slice(1, 33)),
  y: toB64Url(publicKey.slice(33, 65)),
  ...(privateKey ? { d: privateKey } : {}),
});

const EC = { name: 'ECDH', namedCurve: 'P-256' };

/** 本文を、受け取る端末だけが読める形にする（RFC 8291・aes128gcm）。fixed は検査で見本の値を使うときだけ渡す */
export const encryptPayload = async (
  text: string,
  sub: Pick<PushSubscriptionKeys, 'p256dh' | 'auth'>,
  fixed?: { salt: Bytes; publicKey: string; privateKey: string },
): Promise<Bytes> => {
  const receiver = fromB64Url(sub.p256dh);
  let senderPublic: Bytes;
  let senderPrivate: CryptoKey;
  if (fixed) {
    senderPublic = fromB64Url(fixed.publicKey);
    senderPrivate = await crypto.subtle.importKey('jwk', toJwk(senderPublic, fixed.privateKey), EC, false, ['deriveBits']);
  } else {
    const pair = (await crypto.subtle.generateKey(EC, true, ['deriveBits'])) as CryptoKeyPair;
    senderPublic = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
    senderPrivate = pair.privateKey;
  }
  const receiverKey = await crypto.subtle.importKey('raw', receiver, EC, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: receiverKey }, senderPrivate, 256));
  const ikm = await hkdf(fromB64Url(sub.auth), shared, concat(encoder.encode('WebPush: info\0'), receiver, senderPublic), 32);

  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // 末尾の 0x02 は「これが最後のまとまり」の印
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(encoder.encode(text), Uint8Array.of(2))));
  const recordSize = Uint8Array.of(0, 0, 0x10, 0); // 4096
  return concat(salt, recordSize, Uint8Array.of(senderPublic.length), senderPublic, body);
};

/** 送り主の署名（VAPID・RFC 8292）。通知の会社（Google・Apple など）が、登録したときと同じ送り主かを確かめる */
export const vapidHeader = async (endpoint: string, keys: VapidKeys, subject: string, nowSec = Math.floor(Date.now() / 1000)): Promise<string> => {
  const part = (v: unknown) => toB64Url(encoder.encode(JSON.stringify(v)));
  // 期限は 24 時間より短くないと断られる
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: nowSec + 12 * 60 * 60, sub: subject })}`;
  const key = await crypto.subtle.importKey('jwk', toJwk(fromB64Url(keys.publicKey), keys.privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sign = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(unsigned)));
  return `vapid t=${unsigned}.${toB64Url(sign)}, k=${keys.publicKey}`;
};

/** 送り先に使ってよい、通知の会社のサーバー。ここに無い宛先へは送らない（登録の URL は端末から来るため） */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];

/** 端末から来た登録を検める。形が違うものは null */
export const cleanSubscription = (input: unknown): PushSubscriptionKeys | null => {
  const v = input as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const { endpoint, keys } = v ?? {};
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || typeof keys?.p256dh !== 'string' || typeof keys.auth !== 'string') return null;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.port || !PUSH_HOSTS.some(h => h.test(url.hostname))) return null;
    const p = fromB64Url(keys.p256dh);
    if (p.length !== 65 || p[0] !== 4 || fromB64Url(keys.auth).length !== 16) return null;
    return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
  } catch {
    return null;
  }
};

const cut = (text: string, max: number): string => {
  const chars = [...text.replace(/\s+/g, ' ').trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
};

/** 差し戻しの通知の文面 */
export const sendBackMessage = (s: { id: number; property_name?: string | null; send_back_by?: string | null; send_back_comment?: string | null }): PushMessage => ({
  title: `差し戻し：${cut(s.property_name || '物件名なし', 60)}`,
  body: [cut(s.send_back_by || '', 20), cut(s.send_back_comment || '', 200)].filter(Boolean).join('：'),
  tag: `sendback-${s.id}`,
});

/** 通知を受け取るにしたときに、届くことを確かめる 1 通 */
export const WELCOME_MESSAGE: PushMessage = { title: 'Waypoint', body: '差し戻しがあると、ここに届きます', tag: 'welcome' };

/** sent: 届けた。gone: 端末側で登録が消えている（この登録は捨てる）。failed: それ以外の失敗 */
export type PushOutcome = 'sent' | 'gone' | 'failed';

export const sendPush = async (sub: PushSubscriptionKeys, message: PushMessage, keys: VapidKeys, subject: string, post: typeof fetch = fetch): Promise<PushOutcome> => {
  const res = await post(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(sub.endpoint, keys, subject),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(24 * 60 * 60), // 圏外・電源が切れているときは、1 日のあいだ通知の会社が預かる
      Urgency: 'high',
    },
    body: await encryptPayload(JSON.stringify(message), sub),
    signal: AbortSignal.timeout(8_000),
  });
  if (res.ok) return 'sent';
  if (res.status === 404 || res.status === 410) return 'gone';
  console.error('[fsm-push] 通知の会社の返事', res.status, new URL(sub.endpoint).hostname);
  return 'failed';
};
