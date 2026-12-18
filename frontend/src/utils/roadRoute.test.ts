import { afterEach, describe, expect, it, vi } from 'vitest';
import { AVOID_HIGHWAY_KM, fetchRoadPath, legKey, pickShortest, straightKm } from './roadRoute';

const A = { lat: 35.6585, lng: 139.8175 };
const B = { lat: 35.6467, lng: 139.7967 };
const C = { lat: 35.6905, lng: 139.8051 };

type Req = { origin: unknown; destination: unknown; routeModifiers?: { avoidHighways?: boolean } };

const mockGoogle = (computeRoutes: (req: Req) => Promise<unknown>) => {
  (globalThis as unknown as { google: unknown }).google = {
    maps: { importLibrary: vi.fn(async () => ({ Route: { computeRoutes: vi.fn(computeRoutes) } })) },
  };
};

afterEach(() => {
  delete (globalThis as unknown as { google?: unknown }).google;
});

describe('pickShortest', () => {
  it('道のりがいちばん短い候補を選ぶ', () => {
    const r = pickShortest([
      { distanceMeters: 3023, path: [1, 2] },
      { distanceMeters: 2958, path: [1, 2, 3] },
      { distanceMeters: 3012, path: [1, 2] },
    ]);
    expect(r?.distanceMeters).toBe(2958);
  });

  it('線の無い候補は使わず、候補が無ければ null', () => {
    expect(pickShortest([{ distanceMeters: 100, path: [] }, { distanceMeters: 900, path: [1, 2] }])?.distanceMeters).toBe(900);
    expect(pickShortest([])).toBeNull();
    expect(pickShortest(undefined)).toBeNull();
  });
});

describe('legKey / straightKm', () => {
  it('向きが違えば別の区間として覚える', () => {
    expect(legKey(A, B)).not.toBe(legKey(B, A));
  });

  it('直線距離を km で出す', () => {
    expect(straightKm(A, B)).toBeGreaterThan(2);
    expect(straightKm(A, B)).toBeLessThan(AVOID_HIGHWAY_KM);
  });
});

describe('fetchRoadPath', () => {
  it('区間ごとに道の線をつなぎ、5km 以内の区間は高速を使わない', async () => {
    const seen: Req[] = [];
    mockGoogle(async req => {
      seen.push(req);
      const o = req.origin as typeof A;
      const d = req.destination as typeof A;
      const mid = { lat: (o.lat + d.lat) / 2, lng: (o.lng + d.lng) / 2 + 0.001 };
      return { routes: [{ distanceMeters: 1000, path: [o, mid, d] }] };
    });
    const path = await fetchRoadPath([A, B, C]);
    // A → (中間) → B → (中間) → C。つなぎ目の B は 1 回だけ
    expect(path).toHaveLength(5);
    expect(path[0]).toEqual(A);
    expect(path[2]).toEqual(B);
    expect(path[4]).toEqual(C);
    expect(seen.every(r => r.routeModifiers?.avoidHighways === true)).toBe(true);
  });

  it('5km より遠い区間は高速を許す', async () => {
    const far = { lat: 35.4437, lng: 139.638 }; // 横浜あたり
    const seen: Req[] = [];
    mockGoogle(async req => {
      seen.push(req);
      return { routes: [{ distanceMeters: 30000, path: [req.origin, req.destination] }] };
    });
    await fetchRoadPath([{ lat: 35.70001, lng: 139.70001 }, far]);
    expect(seen[0].routeModifiers?.avoidHighways).toBe(false);
  });

  it('問い合わせに失敗した区間は直線のままつなぐ', async () => {
    mockGoogle(async () => {
      throw new Error('REQUEST_DENIED');
    });
    const p = { lat: 35.61, lng: 139.61 };
    const q = { lat: 35.62, lng: 139.62 };
    expect(await fetchRoadPath([p, q])).toEqual([p, q]);
  });
});
