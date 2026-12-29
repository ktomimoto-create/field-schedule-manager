import { supabase, talkScriptSupabase } from '../supabaseClient';
import { withTimeout } from './withTimeout';

// 差し戻しのスマホの通知（Web Push）。受け取りは public/sw.js、送るのは中継「fsm-push」（sql/shared/functions/fsm-push）

/**
 * on: 受け取っている。off: まだ。denied: スマホの設定で止められている
 * needs-home: iPhone でホーム画面から開いていない（置けば受け取れる）。unsupported: このブラウザでは受け取れない
 */
export type PushState = 'on' | 'off' | 'denied' | 'needs-home' | 'unsupported';

/** 受け取っている人のメール。同じ端末で別の人がログインしたら「まだ」に戻す */
const OWNER_KEY = 'fsm_push_owner';

const readOwner = (): string | null => {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
};
const writeOwner = (email: string | null) => {
  try {
    if (email) localStorage.setItem(OWNER_KEY, email);
    else localStorage.removeItem(OWNER_KEY);
  } catch {
    // 保存できない環境では、開くたびに「まだ」と出る
  }
};

/** iPhone・iPad（iPad は Mac と名乗るので、指で触れるかも見る） */
const isAppleMobile = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const openedFromHome = (): boolean =>
  (navigator as { standalone?: boolean }).standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches;

export const pushState = (email: string): PushState => {
  if (isAppleMobile() && !openedFromHome()) return 'needs-home';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && readOwner() === email ? 'on' : 'off';
};

/** 中継の返事のエラー。status が 503 なら、鍵の準備がまだ */
class RelayError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const callRelay = async <T>(body: Record<string, unknown>): Promise<T> => {
  const { data: s } = await supabase.auth.getSession();
  const { data, error } = await withTimeout(
    talkScriptSupabase.functions.invoke('fsm-push', {
      body,
      headers: { 'x-waypoint-token': s.session?.access_token ?? '', 'x-waypoint-apikey': (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '' },
    }),
    15_000,
    '通知',
  );
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const res = ctx && typeof ctx.json === 'function' ? ((await ctx.json().catch(() => null)) as { error?: string } | null) : null;
    throw new RelayError(res?.error || '通信できませんでした。少し待ってから、もう一度押してください', ctx?.status ?? 0);
  }
  return data as T;
};

/** 登録に使う公開鍵。中継や鍵の準備がまだなら null（画面は「通知を受け取る」を出さない） */
export const fetchPushKey = async (): Promise<string | null> => {
  try {
    return (await callRelay<{ publicKey?: string }>({ action: 'key' })).publicKey ?? null;
  } catch {
    return null;
  }
};

const keyBytes = (key: string): Uint8Array<ArrayBuffer> => {
  const b64 = key.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), c => c.charCodeAt(0));
};

const sameKey = (sub: PushSubscription, key: Uint8Array): boolean => {
  const now = sub.options.applicationServerKey;
  if (!now) return false;
  const a = new Uint8Array(now);
  return a.length === key.length && a.every((v, i) => v === key[i]);
};

const register = async (publicKey: string, email: string, quiet: boolean): Promise<void> => {
  await navigator.serviceWorker.register('/sw.js');
  const reg = await withTimeout(navigator.serviceWorker.ready, 15_000, '通知の準備');
  const key = keyBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  // 鍵を作り直したあとは、前の登録では届かない
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await withTimeout(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), 15_000, '通知の登録');
  await callRelay({ action: 'subscribe', subscription: sub.toJSON(), quiet });
  writeOwner(email);
};

/** 通知を受け取る。許可を聞くのは、押した直後でないと iPhone が断るので最初に行う */
export const startPush = async (publicKey: string, email: string): Promise<PushState> => {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
  await register(publicKey, email, false);
  return 'on';
};

/** 受け取っている端末の登録を新しくする（スマホ側で宛先が変わることがある）。開いたときに黙って行う */
export const refreshPush = async (email: string): Promise<void> => {
  const key = await fetchPushKey();
  if (key) await register(key, email, true);
};

/** 通知を止める。端末の登録を消せば届かなくなるので、中継に消してもらえなくても止まる */
export const stopPush = async (): Promise<void> => {
  if (!readOwner()) return;
  writeOwner(null);
  const reg = await navigator.serviceWorker?.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  const { endpoint } = sub;
  await sub.unsubscribe();
  await callRelay({ action: 'unsubscribe', endpoint }).catch(() => undefined);
};

/** delivered: 届けた。none: 対応者が通知を入れていない。failed: 送れなかった。not-ready: 中継の準備がまだ */
export type SendBackPushResult = 'delivered' | 'none' | 'failed' | 'not-ready';

/** 差し戻しを、対応者のスマホに通知する。文面と宛先は中継が DB から読む */
export const pushSendBack = async (scheduleId: number): Promise<SendBackPushResult> => {
  try {
    const r = await callRelay<{ devices: number; sent: number }>({ action: 'sendBack', scheduleId });
    return r.sent > 0 ? 'delivered' : r.devices > 0 ? 'failed' : 'none';
  } catch (e) {
    return e instanceof RelayError && e.status === 503 ? 'not-ready' : 'failed';
  }
};
