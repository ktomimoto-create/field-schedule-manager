import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('../supabaseClient', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } },
  talkScriptSupabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } },
}));

import { pushSendBack, pushState, startPush, stopPush } from './push';

const KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
const ME = 'a@example.com';

let sub: { endpoint: string; options: { applicationServerKey: ArrayBuffer | null }; unsubscribe: ReturnType<typeof vi.fn>; toJSON: () => unknown } | null;
let permission: NotificationPermission;
let subscribe: ReturnType<typeof vi.fn>;

const makeSub = (key: BufferSource, endpoint: string) => ({
  endpoint,
  options: { applicationServerKey: Uint8Array.from(key as Uint8Array).buffer },
  unsubscribe: vi.fn(async () => { sub = null; return true; }),
  toJSON: () => ({ endpoint, keys: {} }),
});
const setNav = (name: string, value: unknown) => Object.defineProperty(navigator, name, { value, configurable: true });
const bodies = () => invoke.mock.calls.map(c => (c[1] as { body: { action: string } }).body);

beforeEach(() => {
  localStorage.clear();
  invoke.mockReset().mockResolvedValue({ data: { sent: 1 }, error: null });
  sub = null;
  permission = 'default';
  subscribe = vi.fn(async (o: { applicationServerKey: BufferSource }) => (sub = makeSub(o.applicationServerKey, 'https://fcm.googleapis.com/x')));
  const reg = { pushManager: { getSubscription: async () => sub, subscribe } };
  setNav('serviceWorker', { register: vi.fn(async () => reg), ready: Promise.resolve(reg), getRegistration: async () => reg });
  setNav('userAgent', 'Mozilla/5.0 (Linux; Android 15) Chrome/140');
  setNav('maxTouchPoints', 5);
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', { get permission() { return permission; }, requestPermission: async () => (permission = 'granted') });
});
afterEach(() => vi.unstubAllGlobals());

describe('通知の状態', () => {
  it('入れる前は off、入れると on、別の人がログインすると off', async () => {
    expect(pushState(ME)).toBe('off');
    expect(await startPush(KEY, ME)).toBe('on');
    expect(pushState(ME)).toBe('on');
    expect(pushState('b@example.com')).toBe('off');
    expect(bodies()).toEqual([{ action: 'subscribe', subscription: { endpoint: 'https://fcm.googleapis.com/x', keys: {} }, quiet: false }]);
  });

  it('iPhone はホーム画面から開いたときだけ入れられる', () => {
    setNav('userAgent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari');
    expect(pushState(ME)).toBe('needs-home');
    setNav('standalone', true);
    expect(pushState(ME)).toBe('off');
    setNav('standalone', undefined);
  });

  it('通知を断ったら denied にして、登録しない', async () => {
    vi.stubGlobal('Notification', { get permission() { return permission; }, requestPermission: async () => (permission = 'denied') });
    expect(await startPush(KEY, ME)).toBe('denied');
    expect(pushState(ME)).toBe('denied');
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('中継に覚えてもらえなかったら on にしない', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response(JSON.stringify({ error: '予定表のメンバーだけが使えます' }), { status: 403 }) } });
    await expect(startPush(KEY, ME)).rejects.toThrow('予定表のメンバーだけが使えます');
    expect(pushState(ME)).toBe('off');
  });

  it('鍵が変わっていたら、登録し直す', async () => {
    const old = makeSub(new Uint8Array(65), 'https://fcm.googleapis.com/old');
    sub = old;
    await startPush(KEY, ME);
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(subscribe).toHaveBeenCalledTimes(1);
  });

  it('止めると、端末の登録と中継の両方から消える。中継が失敗しても止まる', async () => {
    await startPush(KEY, ME);
    const mine = sub!;
    invoke.mockClear().mockRejectedValue(new Error('圏外'));
    await stopPush();
    expect(mine.unsubscribe).toHaveBeenCalled();
    expect(bodies()).toEqual([{ action: 'unsubscribe', endpoint: 'https://fcm.googleapis.com/x' }]);
    expect(pushState(ME)).toBe('off');
  });
});

describe('差し戻しの通知を頼む', () => {
  it('渡すのは予定の番号だけ。届いた・入れていない・送れなかった・準備がまだ を分ける', async () => {
    invoke.mockResolvedValue({ data: { devices: 2, sent: 1 }, error: null });
    expect(await pushSendBack(5)).toBe('delivered');
    expect(bodies()).toEqual([{ action: 'sendBack', scheduleId: 5 }]);
    invoke.mockResolvedValue({ data: { devices: 0, sent: 0 }, error: null });
    expect(await pushSendBack(5)).toBe('none');
    invoke.mockResolvedValue({ data: { devices: 1, sent: 0 }, error: null });
    expect(await pushSendBack(5)).toBe('failed');
    invoke.mockResolvedValue({ data: null, error: { context: new Response('{}', { status: 503 }) } });
    expect(await pushSendBack(5)).toBe('not-ready');
    invoke.mockResolvedValue({ data: null, error: { context: new Response('{}', { status: 500 }) } });
    expect(await pushSendBack(5)).toBe('failed');
  });
});
