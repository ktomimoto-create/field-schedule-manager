import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../supabaseClient', () => ({ supabase: {} }));
import { geocodeAddress, lookupAddress } from './geocode';

const KEY = 'field_app_geocode_cache_v1';
const store = new Map<string, string>();
const hit = (lng: number, lat: number) => new Response(JSON.stringify([{ geometry: { coordinates: [lng, lat] } }]));
const saved = () => JSON.parse(store.get(KEY) || '{}');

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

describe('geocodeAddress', () => {
  it('同時に調べた住所を、どちらも覚える', async () => {
    const wait: Record<string, (r: Response) => void> = {};
    vi.stubGlobal('fetch', vi.fn((url: string) => new Promise<Response>(ok => { wait[decodeURIComponent(url.split('q=')[1])] = ok; })));
    const both = Promise.all([geocodeAddress('見本市1-1'), geocodeAddress('例田市2-2')]);
    await vi.waitFor(() => expect(Object.keys(wait)).toHaveLength(2));
    wait['例田市2-2'](hit(139.2, 35.2));
    wait['見本市1-1'](hit(139.1, 35.1));
    expect(await both).toEqual([{ lng: 139.1, lat: 35.1 }, { lng: 139.2, lat: 35.2 }]);
    expect(Object.keys(saved()).sort()).toEqual(['例田市2-2', '見本市1-1'].sort());
  });

  it('同じ住所を同時に頼まれても、問い合わせは 1 回', async () => {
    const f = vi.fn(async () => hit(139.1, 35.1));
    vi.stubGlobal('fetch', f);
    await Promise.all([geocodeAddress('見本市1-1'), geocodeAddress('見本市1-1 ')]);
    await geocodeAddress('見本市1-1');
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('断られたとき（503 など）は、見つからない住所として覚えない', async () => {
    const f = vi.fn(async () => new Response('{"message":"busy"}', { status: 503 }));
    vi.stubGlobal('fetch', f);
    expect(await lookupAddress('見本市1-1')).toBeUndefined();
    expect(f).toHaveBeenCalledTimes(2);
    expect(await geocodeAddress('見本市1-1')).toBeNull();
    expect(saved()).toEqual({});
  });

  it('1 回目につながらなくても、調べ直して分かれば返す', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(hit(139.1, 35.1)));
    expect(await lookupAddress('見本市1-1')).toEqual({ lng: 139.1, lat: 35.1 });
  });

  it('調べて見つからない住所は null で覚える', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]')));
    expect(await lookupAddress('見本市9-9')).toBeNull();
    expect(saved()).toEqual({ '見本市9-9': null });
  });
});
