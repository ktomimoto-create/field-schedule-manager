// 交通込み（渋滞込み）の車の移動時間。FE動態（fe-dotai）の lib/dotai/travel.ts を移したもの。
// 1. このブラウザのメモリ → 2. 共有の覚え場所（travel_cache）→ 3. Google Routes（TRAFFIC_AWARE）の順に探す。
// どれも無いあいだは null を返し、呼ぶ側は今までどおり直線距離からの見込み（utils/route.ts の travelLeg）を使う。
//
// 費用を抑える決まり（sql/travel_cache.sql）:
//   ・同じ区間・同じ日は 1 回だけ問い合わせる（key に日付を入れる。時間帯まで分けると問い合わせが増えるため）
//   ・Google に問い合わせる前に travel_take_quota() で 1 回分を取る（全員の合計で 1 日 150 回まで）
//   ・Google に問い合わせるのは今日と明日の予定だけ。それより前の日は、覚え場所に残っている分だけ使う
//   ・お試しモード・Google のキーが無い（ローカル・Preview）・表がまだ無い・ログインしていないときは問い合わせない
// 交通状況は、今日の分は「今から」、明日の分は「明日 10:00 に出る」ときのもの（区間ごとの出発時刻までは見ない）。

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { withTimeout } from './withTimeout';

export interface LatLngLike {
  lat: number;
  lng: number;
}

const API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';
const ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';
/** 1 回の取りまとめで扱う区間の数（一度に大量に問い合わせない） */
const FLUSH_MAX = 40;

const p4 = (n: number) => n.toFixed(4);

/** 同じ区間・同じ日なら同じ key（緯度経度は小数 4 桁 ≒ 11m） */
export const trafficKey = (a: LatLngLike, b: LatLngLike, date: string): string => `${p4(a.lat)},${p4(a.lng)}>${p4(b.lat)},${p4(b.lng)}@${date}`;

/** 日本時間の日付（YYYY-MM-DD） */
const jstDay = (ms: number): string => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);

/** Google に問い合わせてよい日か（今日と明日だけ） */
export const trafficAskable = (date: string, nowMs: number = Date.now()): boolean => date === jstDay(nowMs) || date === jstDay(nowMs + 24 * 3600_000);

/** 問い合わせに使う出発時刻: 今日は少し先（過去の時刻では渋滞を計算できない）、明日以降は 10:00（日本時間） */
export const trafficDepartAt = (date: string, nowMs: number = Date.now()): Date => {
  const ten = Date.parse(`${date}T10:00:00+09:00`);
  return new Date(date === jstDay(nowMs) ? nowMs + 2 * 60_000 : Math.max(ten, nowMs + 2 * 60_000));
};

/** Routes の答えの所要時間（"1234s"）を分にする。読めなければ null */
export const parseDurationMin = (duration: string | undefined | null): number | null => {
  const sec = duration ? Number.parseFloat(duration) : NaN;
  return Number.isFinite(sec) && sec >= 0 ? Math.round(sec / 60) : null;
};

const memory = new Map<string, number>();
const want = new Map<string, { a: LatLngLike; b: LatLngLike; date: string }>();
/** このページで調べ終えた（覚え場所に無く、問い合わせもしなかった・できなかった）key */
const settled = new Set<string>();
/** 表がまだ無い・ログインしていない・Google が使えない: このページでは以後問い合わせない */
let unavailable = false;
let googleDown = false;
/** その日の上限に達した日 */
const quotaOut = new Set<string>();
let flushing = false;

const isSandbox = () => {
  try {
    return localStorage.getItem('field_app_sandbox_mode') === 'true';
  } catch {
    return false;
  }
};

/** 覚えている交通込みの移動時間（分）。無ければ null で、あとで調べる区間として控える */
export const lookupTraffic = (a: LatLngLike, b: LatLngLike, date: string): number | null => {
  const key = trafficKey(a, b, date);
  const hit = memory.get(key);
  if (hit != null) return hit;
  if (!unavailable && !settled.has(key) && !want.has(key)) want.set(key, { a, b, date });
  return null;
};

const askGoogle = async (a: LatLngLike, b: LatLngLike, date: string): Promise<{ minutes: number; meters: number | null } | null> => {
  const res = await fetch(ROUTES_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': API_KEY,
      'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters',
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: a.lat, longitude: a.lng } } },
      destination: { location: { latLng: { latitude: b.lat, longitude: b.lng } } },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
      departureTime: trafficDepartAt(date).toISOString(),
      languageCode: 'ja-JP',
      units: 'METRIC',
    }),
  });
  if (!res.ok) {
    // 未有効化（403）・Google 側の上限（429）など。このページでは以後問い合わせない
    googleDown = true;
    console.warn('[交通込みの移動時間] Routes に問い合わせられません', res.status);
    return null;
  }
  const json = (await res.json()) as { routes?: { duration?: string; distanceMeters?: number }[] };
  const route = json.routes?.[0];
  const minutes = parseDurationMin(route?.duration);
  return minutes == null ? null : { minutes, meters: route?.distanceMeters ?? null };
};

/** 控えた区間をまとめて調べる。覚え場所から読めた分・問い合わせた分があれば onUpdate を呼ぶ */
export const flushTraffic = async (onUpdate: () => void): Promise<void> => {
  if (flushing || want.size === 0) return;
  if (unavailable || isSandbox()) {
    want.clear();
    return;
  }
  flushing = true;
  try {
    const batch = [...want.entries()].slice(0, FLUSH_MAX);
    batch.forEach(([k]) => want.delete(k));
    // 1) 共有の覚え場所
    const { data, error } = await withTimeout(
      supabase.from('travel_cache').select('key,minutes').in('key', batch.map(([k]) => k)),
      15_000,
      '移動時間の読み込み'
    );
    if (error) {
      // 表がまだ無い（PGRST205・42P01）・権限が無い（ログインしていない）など
      unavailable = true;
      console.warn('[交通込みの移動時間] 覚え場所を読めません', error.code, error.message);
      return;
    }
    let changed = false;
    for (const r of (data || []) as { key: string; minutes: number }[]) {
      memory.set(r.key, r.minutes);
      changed = true;
    }
    if (changed) onUpdate();
    // 2) Google（今日・明日の区間だけ。1 回ごとに回数を取る）
    const left = batch.filter(([k]) => !memory.has(k));
    let got = 0;
    for (const [key, { a, b, date }] of left) {
      if (!API_KEY || googleDown || unavailable || quotaOut.has(date) || !trafficAskable(date)) {
        settled.add(key);
        continue;
      }
      const quota = await withTimeout(supabase.rpc('travel_take_quota'), 15_000, '移動時間の回数').catch(() => null);
      if (!quota || quota.error) {
        unavailable = true;
        settled.add(key);
        continue;
      }
      if (quota.data !== true) {
        quotaOut.add(date);
        settled.add(key);
        continue;
      }
      const res = await askGoogle(a, b, date).catch(() => {
        googleDown = true;
        return null;
      });
      if (!res) {
        settled.add(key);
        continue;
      }
      memory.set(key, res.minutes);
      void Promise.resolve(supabase.rpc('travel_cache_put', { p_key: key, p_minutes: res.minutes, p_meters: res.meters })).catch(() => undefined);
      got++;
      if (got % 5 === 0) onUpdate();
    }
    if (got % 5 !== 0) onUpdate();
  } catch (e) {
    console.warn('[交通込みの移動時間]', e);
  } finally {
    flushing = false;
    // 取りまとめの間に増えた分があれば続けて調べる
    if (want.size > 0 && !unavailable) window.setTimeout(() => void flushTraffic(onUpdate), 500);
  }
};

/**
 * その日の交通込みの移動時間を引く関数。描画のたびに、まだ分からない区間を控えておき、描画のあとでまとめて調べる。
 * 調べ終えるたびに関数が新しくなるので、それを使って予定を組み立て直す側（useMemo）も組み直される。
 */
export const useTrafficMin = (date: string): ((a: LatLngLike, b: LatLngLike) => number | null) => {
  const [version, setVersion] = useState(0);
  // 描画のあと、控えた区間があれば調べる（毎回の描画で見るが、控えが無ければ何もしない）
  useEffect(() => {
    if (want.size === 0) return;
    const id = window.setTimeout(() => void flushTraffic(() => setVersion(v => v + 1)), 300);
    return () => window.clearTimeout(id);
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback((a: LatLngLike, b: LatLngLike) => lookupTraffic(a, b, date), [date, version]);
};

/** テスト用: 覚えている内容を消す */
export const __resetTrafficForTest = () => {
  memory.clear();
  want.clear();
  settled.clear();
  quotaOut.clear();
  unavailable = false;
  googleDown = false;
  flushing = false;
};

/** テスト用: メモリに入れる */
export const __putTrafficForTest = (key: string, minutes: number) => {
  memory.set(key, minutes);
};
