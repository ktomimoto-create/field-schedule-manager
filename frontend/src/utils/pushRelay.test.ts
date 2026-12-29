import { describe, expect, it } from 'vitest';

// 差し戻しの通知の中継（共有 Supabase の Edge Function）の部品の検査。中継の置き場は frontend の外で、ビルドに巻き込まない
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const found = import.meta.glob<any>('../../../sql/shared/functions/fsm-push/push.ts', { eager: true });
const { cleanSubscription, encryptPayload, fromB64Url, sendBackMessage, sendPush, toB64Url } = Object.values(found)[0];

const EC = { name: 'ECDH', namedCurve: 'P-256' };
const text = (b: ArrayBuffer | Uint8Array) => new TextDecoder().decode(b);

/** 受け取る端末の役。暗号の部品は、作った側と別に書く */
const makeDevice = async () => {
  const pair = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const hmac = async (key: Uint8Array, data: Uint8Array) => {
    const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, data as BufferSource));
  };
  const bytes = (...p: (string | Uint8Array | number[])[]) => Uint8Array.from(p.flatMap(x => [...(typeof x === 'string' ? new TextEncoder().encode(x) : x)]));
  const open = async (body: Uint8Array) => {
    const salt = body.slice(0, 16);
    const sender = body.slice(21, 21 + body[20]);
    const senderKey = await crypto.subtle.importKey('raw', sender, EC, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: senderKey }, pair.privateKey, 256));
    const ikm = await hmac(await hmac(auth, shared), bytes('WebPush: info\0', pub, sender, [1]));
    const prk = await hmac(salt, ikm);
    const cek = (await hmac(prk, bytes('Content-Encoding: aes128gcm\0', [1]))).slice(0, 16);
    const iv = (await hmac(prk, bytes('Content-Encoding: nonce\0', [1]))).slice(0, 12);
    const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body.slice(21 + body[20])));
    expect(plain[plain.length - 1]).toBe(2);
    return text(plain.slice(0, -1));
  };
  return { sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: toB64Url(pub), auth: toB64Url(auth) }, open };
};

const makeVapid = async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKey = toB64Url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  return { keys: { publicKey, privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d! }, verifyKey: pair.publicKey };
};

describe('通知の暗号化', () => {
  it('RFC 8291 の見本と同じ結果になる', async () => {
    const out = await encryptPayload(
      'When I grow up, I want to be a watermelon',
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      {
        salt: fromB64Url('DGv6ra1nlYgDCS1FRnbzlw'),
        publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
        privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
      },
    );
    expect(toB64Url(out)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('端末だけが読める形で送り、署名は公開鍵で確かめられる', async () => {
    const device = await makeDevice();
    const { keys, verifyKey } = await makeVapid();
    let sent: { url: string; init: RequestInit } | null = null;
    const post = async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(null, { status: 201 });
    };
    const message = { title: '差し戻し：見本マンション', body: '上田：部品の名前を書いてください', tag: 'sendback-1' };
    expect(await sendPush(device.sub, message, keys, 'https://example.com', post)).toBe('sent');
    expect(sent!.url).toBe(device.sub.endpoint);
    expect(JSON.parse(await device.open(sent!.init.body as unknown as Uint8Array))).toEqual(message);

    const auth = (sent!.init.headers as Record<string, string>).Authorization;
    const [, jwt, k] = auth.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(keys.publicKey);
    const [h, p, s] = jwt.split('.');
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifyKey, fromB64Url(s), new TextEncoder().encode(`${h}.${p}`))).toBe(true);
    const claims = JSON.parse(text(fromB64Url(p)));
    expect(claims.aud).toBe('https://fcm.googleapis.com');
    expect(claims.exp - Date.now() / 1000).toBeLessThan(24 * 60 * 60);
  });

  it('端末側で消えた登録（404・410）と、ほかの失敗を分ける', async () => {
    const device = await makeDevice();
    const { keys } = await makeVapid();
    const reply = (status: number) => sendPush(device.sub, { title: 'a', body: 'b', tag: 'c' }, keys, 'https://example.com', async () => new Response(null, { status }));
    expect(await reply(410)).toBe('gone');
    expect(await reply(404)).toBe('gone');
    expect(await reply(500)).toBe('failed');
  });
});

describe('受け取り先の検査', () => {
  it('Google・Apple・Mozilla・Microsoft の宛先だけを受ける', async () => {
    const { sub } = await makeDevice();
    const at = (endpoint: string) => cleanSubscription({ endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } });
    expect(at('https://web.push.apple.com/abc')).toEqual({ endpoint: 'https://web.push.apple.com/abc', p256dh: sub.p256dh, auth: sub.auth });
    expect(at('https://updates.push.services.mozilla.com/wpush/v2/abc')).not.toBeNull();
    expect(at('https://wns2-pn1p.notify.windows.com/w/?token=a')).not.toBeNull();
    for (const bad of ['http://fcm.googleapis.com/a', 'https://example.com/a', 'https://fcm.googleapis.com.example.com/a', 'https://evilpush.apple.com/a', 'https://fcm.googleapis.com:8443/a', 'https://127.0.0.1/a', 'x']) {
      expect(at(bad)).toBeNull();
    }
  });

  it('鍵の形が違う登録・空の登録は受けない', async () => {
    const { sub } = await makeDevice();
    expect(cleanSubscription({ endpoint: sub.endpoint, keys: { p256dh: 'AAAA', auth: sub.auth } })).toBeNull();
    expect(cleanSubscription({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: 'AAAA' } })).toBeNull();
    expect(cleanSubscription(null)).toBeNull();
    expect(cleanSubscription({ endpoint: sub.endpoint })).toBeNull();
  });
});

describe('差し戻しの通知の文面', () => {
  it('物件名と、だれが何を書いたかを出す', () => {
    expect(sendBackMessage({ id: 5, property_name: '見本マンション', send_back_by: '上田', send_back_comment: '部品の名前を\n書いてください' })).toEqual({
      title: '差し戻し：見本マンション',
      body: '上田：部品の名前を 書いてください',
      tag: 'sendback-5',
    });
  });

  it('長いコメントは切り、送れる大きさ（4096 バイト）に収める', async () => {
    const m = sendBackMessage({ id: 5, property_name: '長'.repeat(500), send_back_by: '名'.repeat(100), send_back_comment: '字'.repeat(3000) });
    expect(m.body.endsWith('…')).toBe(true);
    const { sub } = await makeDevice();
    expect((await encryptPayload(JSON.stringify(m), sub)).length).toBeLessThan(4096);
  });
});
