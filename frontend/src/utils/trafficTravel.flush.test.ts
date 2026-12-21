import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 偽の DB（travel_cache の読み込み・travel_take_quota・travel_cache_put）
const db = vi.hoisted(() => ({
  rows: [] as { key: string; minutes: number }[],
  readError: null as null | { code: string; message: string },
  quota: true as boolean,
  rpcCalls: [] as { name: string; args?: unknown }[],
}));
vi.mock('../supabaseClient', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        in: (_col: string, keys: string[]) =>
          Promise.resolve(db.readError ? { data: null, error: db.readError } : { data: db.rows.filter(r => keys.includes(r.key)), error: null }),
      }),
    }),
    rpc: (name: string, args?: unknown) => {
      db.rpcCalls.push({ name, args });
      return Promise.resolve(name === 'travel_take_quota' ? { data: db.quota, error: null } : { data: null, error: null });
    },
  },
}));

const A = { lat: 35.637234, lng: 140.103226 };
const B = { lat: 35.69, lng: 139.775 };
const jstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

const load = async () => {
  vi.resetModules();
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key');
  return import('./trafficTravel');
};

describe('flushTraffic（覚え場所 → 回数 → Google）', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    db.rows = [];
    db.readError = null;
    db.quota = true;
    db.rpcCalls = [];
    fetchMock = vi.fn(async () => new Response(JSON.stringify({ routes: [{ duration: '1500s', distanceMeters: 12000 }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('覚え場所にあれば Google に問い合わせない', async () => {
    const t = await load();
    const today = jstToday();
    db.rows = [{ key: t.trafficKey(A, B, today), minutes: 33 }];
    expect(t.lookupTraffic(A, B, today)).toBeNull();
    const onUpdate = vi.fn();
    await t.flushTraffic(onUpdate);
    expect(t.lookupTraffic(A, B, today)).toBe(33);
    expect(onUpdate).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.rpcCalls).toEqual([]);
  });

  it('無ければ 1 回分を取ってから問い合わせ、結果を覚え場所に残す', async () => {
    const t = await load();
    const today = jstToday();
    t.lookupTraffic(A, B, today);
    await t.flushTraffic(() => undefined);
    expect(t.lookupTraffic(A, B, today)).toBe(25);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.routingPreference).toBe('TRAFFIC_AWARE');
    expect(db.rpcCalls.map(c => c.name)).toEqual(['travel_take_quota', 'travel_cache_put']);
    expect(db.rpcCalls[1].args).toEqual({ p_key: t.trafficKey(A, B, today), p_minutes: 25, p_meters: 12000 });
  });

  it('その日の上限（150 回）に達していれば問い合わせない', async () => {
    const t = await load();
    const today = jstToday();
    db.quota = false;
    t.lookupTraffic(A, B, today);
    await t.flushTraffic(() => undefined);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(t.lookupTraffic(A, B, today)).toBeNull();
  });

  it('表がまだ無ければ、回数も取らず問い合わせない', async () => {
    const t = await load();
    const today = jstToday();
    db.readError = { code: 'PGRST205', message: 'missing' };
    t.lookupTraffic(A, B, today);
    await t.flushTraffic(() => undefined);
    expect(db.rpcCalls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('過ぎた日の区間は、覚え場所に無ければ問い合わせない', async () => {
    const t = await load();
    t.lookupTraffic(A, B, '2020-01-01');
    await t.flushTraffic(() => undefined);
    expect(db.rpcCalls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
