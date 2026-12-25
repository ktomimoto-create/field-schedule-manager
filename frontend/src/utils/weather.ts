import { useEffect, useState } from 'react';

// 動態マップの「気象防災情報」（FE動態 fe-dotai の hooks/useWeather.ts を移したもの）。雨雲（5 時間前〜5 時間後）と台風。
// 気象庁ホームページ（bosai）が使っているデータで、公開 API として保証されたものではない。
// 気象庁ホームページの利用規約（https://www.jma.go.jp/jma/kishou/info/coment.html、2026-12-21 確認）では、申請なしで使え、
// 出典（「出典：気象庁ホームページ」）と、加工したらその旨を書く。URL・内容は予告なく変わることがあるので、
// 取れないときは黙って空にする（地図の表示は止めない）。
//
// 雨雲は「5 時間前〜5 時間後」を 1 本の時間軸に並べる（データの細かさは時間帯で違う）
//   5 時間前〜3 時間前: 解析（30 分ごと・降水短時間予報の解析）
//   3 時間前〜いま    : 観測（5 分ごと・高解像度降水ナウキャスト）
//   いま〜1 時間後    : 予測（5 分ごと・高解像度降水ナウキャスト）
//   1 時間後〜5 時間後: 予報（1 時間ごと・降水短時間予報の 1 時間雨量）

const JMA = 'https://www.jma.go.jp/bosai';
const REFRESH_MS = 5 * 60_000;
export const RAIN_RANGE_MS = 5 * 3_600_000;
/** 雨雲のタイルがあるいちばん細かい拡大（これより拡大したら、このタイルを引き伸ばして出す） */
export const RAIN_MAX_ZOOM = 10;
/**
 * 雨雲のタイルは偶数の拡大（4・6・8・10）にしか無い。奇数の拡大では、エラーでなく空の（透明な）タイルが返り「雨なし」に見えるので、
 * 1 段粗いタイルを引き伸ばして出す（2026-12-25 実測。ナウキャスト・降水短時間予報とも）
 */
export const RAIN_ZOOM_STEP = 2;

export type RainFrameKind = 'analysis' | 'observed' | 'nowcast' | 'forecast';

export const RAIN_FRAME_LABELS: Record<RainFrameKind, string> = {
  analysis: '解析',
  observed: '観測',
  nowcast: '予測',
  forecast: '予報',
};

export interface RainFrame {
  /** 対象時刻（ms） */
  at: number;
  kind: RainFrameKind;
  /** {z}/{x}/{y} を含むタイル URL */
  url: string;
}

interface Pt {
  lat: number;
  lng: number;
}

export interface Typhoon {
  id: string;
  /** 「台風25号 ドゥージェン」 */
  title: string;
  /** 「台風」「強い台風」など */
  category: string;
  center: Pt;
  observedAt: string;
  pressure: string | null;
  /** これまでの経路（台風になる前も含む） */
  track: Pt[];
  /** 強風域（半径 m） */
  gale: { center: Pt; radius: number } | null;
  /** 予報円（半径 m） */
  forecasts: { hours: number; center: Pt; radius: number; at: string }[];
}

export interface TimeRow {
  basetime: string;
  validtime: string;
  elements: string[];
  member?: string;
}

/** 'YYYYMMDDhhmmss'（UTC）→ ms */
export const jmaTime = (s: string): number => {
  const n = (a: number, b: number) => Number(s.slice(a, b));
  return Date.UTC(n(0, 4), n(4, 6) - 1, n(6, 8), n(8, 10), n(10, 12), n(12, 14));
};

const getJson = async <T,>(url: string): Promise<T> => {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 10_000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
};

/** 時刻の一覧（ナウキャストの観測 N1・予測 N2、降水短時間予報 rasrf）→ 雨雲の時間軸。観測が無ければ null */
export const buildRainFrames = (n1: TimeRow[], n2: TimeRow[], rasrf: TimeRow[]): { frames: RainFrame[]; now: number } | null => {
  const nowc = (r: TimeRow) => `${JMA}/jmatile/data/nowc/${r.basetime}/none/${r.validtime}/surf/hrpns/{z}/{x}/{y}.png`;
  const rsrf = (r: TimeRow) => `${JMA}/jmatile/data/rasrf/${r.basetime}/${r.member ?? 'none'}/${r.validtime}/surf/rasrf/{z}/{x}/{y}.png`;

  const observed = n1.filter(r => r.elements.includes('hrpns')).map(r => ({ at: jmaTime(r.validtime), kind: 'observed' as const, url: nowc(r) }));
  if (observed.length === 0) return null;
  const now = Math.max(...observed.map(f => f.at));
  const firstObserved = Math.min(...observed.map(f => f.at));

  const nowcast = n2.filter(r => r.elements.includes('hrpns')).map(r => ({ at: jmaTime(r.validtime), kind: 'nowcast' as const, url: nowc(r) }));
  const lastNowcast = Math.max(now, ...nowcast.map(f => f.at));

  const rs = rasrf.filter(r => r.elements.includes('rasrf'));
  const analysis = rs
    .filter(r => (r.member ?? 'none') === 'none' && r.basetime === r.validtime)
    .map(r => ({ at: jmaTime(r.validtime), kind: 'analysis' as const, url: rsrf(r) }))
    .filter(f => f.at < firstObserved && f.at >= now - RAIN_RANGE_MS);
  // 予報は、発表直後は速報版（member=immed）、しばらくすると確定版（none）に入る。
  // 予報を含む回のうち最新を使い、同じ時刻に両方あれば確定版を使う
  const ahead = rs.filter(r => r.validtime !== r.basetime);
  const latestBase = ahead.map(r => r.basetime).sort().at(-1);
  const byTime = new Map<string, TimeRow>();
  for (const r of ahead.filter(r => r.basetime === latestBase)) {
    const cur = byTime.get(r.validtime);
    if (!cur || (r.member ?? 'none') === 'none') byTime.set(r.validtime, r);
  }
  const forecast = [...byTime.values()]
    .map(r => ({ at: jmaTime(r.validtime), kind: 'forecast' as const, url: rsrf(r) }))
    .filter(f => f.at > lastNowcast && f.at <= now + RAIN_RANGE_MS);

  return { frames: [...analysis, ...observed, ...nowcast, ...forecast].sort((a, b) => a.at - b.at), now };
};

const loadRainFrames = async () => {
  const [n1, n2, rasrf] = await Promise.all([
    getJson<TimeRow[]>(`${JMA}/jmatile/data/nowc/targetTimes_N1.json`),
    getJson<TimeRow[]>(`${JMA}/jmatile/data/nowc/targetTimes_N2.json`),
    getJson<TimeRow[]>(`${JMA}/jmatile/data/rasrf/targetTimes.json`).catch(() => [] as TimeRow[]),
  ]);
  const r = buildRainFrames(n1, n2, rasrf);
  if (!r) throw new Error('観測データがありません');
  return r;
};

interface TcPart {
  part: string | { jp: string };
  typhoonNumber?: string;
  name?: { jp: string };
  category?: { jp: string };
  advancedHours?: number;
  validtime?: { JST: string };
  track?: { preTyphoon?: [number, number][]; typhoon?: [number, number][] };
  center?: [number, number];
  pressure?: string;
  galeWarningArea?: { center: [number, number]; radius: number };
  probabilityCircle?: { center?: [number, number]; radius: number };
}

const ll = (p: [number, number]): Pt => ({ lat: p[0], lng: p[1] });

/** 気象庁の台風の情報（forecast.json・specifications.json）→ 地図に描く形。中心が無ければ null */
export const buildTyphoon = (id: string, forecast: TcPart[], spec: TcPart[]): Typhoon | null => {
  const title = forecast.find(p => p.part === 'title');
  const now = forecast.find(p => p.part !== 'title' && p.advancedHours === 0);
  const nowSpec = spec.find(p => p.part !== 'title' && p.advancedHours === 0);
  const titleSpec = spec.find(p => p.part === 'title');
  if (!now?.center) return null;
  const number = title?.typhoonNumber ? `台風${Number(title.typhoonNumber.slice(-2))}号` : '熱帯低気圧';
  return {
    id,
    title: [number, title?.name?.jp].filter(Boolean).join(' '),
    category: nowSpec?.category?.jp ?? titleSpec?.category?.jp ?? '',
    center: ll(now.center),
    observedAt: now.validtime?.JST ?? '',
    pressure: nowSpec?.pressure ?? null,
    track: [...(now.track?.preTyphoon ?? []), ...(now.track?.typhoon ?? [])].map(ll),
    gale: now.galeWarningArea ? { center: ll(now.galeWarningArea.center), radius: now.galeWarningArea.radius } : null,
    forecasts: forecast
      .filter(p => p.part !== 'title' && (p.advancedHours ?? 0) > 0 && p.probabilityCircle)
      .flatMap(p => {
        const c = p.center ?? p.probabilityCircle?.center;
        return c ? [{ hours: p.advancedHours!, center: ll(c), radius: p.probabilityCircle!.radius, at: p.validtime?.JST ?? '' }] : [];
      }),
  };
};

const loadTyphoons = async (): Promise<Typhoon[]> => {
  const list = await getJson<{ tropicalCyclone: string }[]>(`${JMA}/typhoon/data/targetTc.json`);
  const out: Typhoon[] = [];
  for (const tc of list) {
    const [forecast, spec] = await Promise.all([
      getJson<TcPart[]>(`${JMA}/typhoon/data/${tc.tropicalCyclone}/forecast.json`),
      getJson<TcPart[]>(`${JMA}/typhoon/data/${tc.tropicalCyclone}/specifications.json`).catch(() => [] as TcPart[]),
    ]);
    const t = buildTyphoon(tc.tropicalCyclone, forecast, spec);
    if (t) out.push(t);
  }
  return out;
};

export interface WeatherState {
  frames: RainFrame[];
  /** 最新の観測時刻（ms）。時間軸の「いま」 */
  now: number | null;
  typhoons: Typhoon[];
  /** 台風の情報を一度でも取得できたか（読み込み中と「台風なし」を区別する） */
  typhoonsLoaded: boolean;
  /** 雨雲を一度も取れていないときの理由 */
  error: string | null;
}

const EMPTY: WeatherState = { frames: [], now: null, typhoons: [], typhoonsLoaded: false, error: null };

/** 雨雲の時間軸と台風を、表示している間だけ 5 分ごとに取り直す */
export const useWeather = (enabled: boolean): WeatherState => {
  const [state, setState] = useState<WeatherState>(EMPTY);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = () => {
      void Promise.allSettled([loadRainFrames(), loadTyphoons()]).then(([rain, tc]) => {
        if (cancelled) return;
        setState(cur => ({
          frames: rain.status === 'fulfilled' ? rain.value.frames : cur.frames,
          now: rain.status === 'fulfilled' ? rain.value.now : cur.now,
          typhoons: tc.status === 'fulfilled' ? tc.value : cur.typhoons,
          typhoonsLoaded: cur.typhoonsLoaded || tc.status === 'fulfilled',
          error: rain.status === 'rejected' ? (rain.reason instanceof Error ? rain.reason.message : String(rain.reason)) : null,
        }));
      });
    };
    load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [enabled]);
  return enabled ? state : EMPTY;
};

/** 指定した時刻にいちばん近い雨雲 */
export const nearestFrame = (frames: RainFrame[], at: number): RainFrame | null => {
  let best: RainFrame | null = null;
  for (const f of frames) if (!best || Math.abs(f.at - at) < Math.abs(best.at - at)) best = f;
  return best;
};

/** 「いま」「30分前」「1時間30分後」 */
export const relativeLabel = (at: number, now: number): string => {
  const m = Math.round((at - now) / 60_000);
  if (m === 0) return 'いま';
  const abs = Math.abs(m);
  const text = abs < 60 ? `${abs}分` : abs % 60 === 0 ? `${abs / 60}時間` : `${Math.floor(abs / 60)}時間${abs % 60}分`;
  return m < 0 ? `${text}前` : `${text}後`;
};

/** 凡例（気象庁の降水強度の色）。from はその色の下限（mm/h） */
export const RAIN_SCALE: { from: number; color: string }[] = [
  { from: 0, color: '#f2f2ff' },
  { from: 1, color: '#a0d2ff' },
  { from: 5, color: '#218cff' },
  { from: 10, color: '#0041ff' },
  { from: 20, color: '#faf500' },
  { from: 30, color: '#ff9900' },
  { from: 50, color: '#ff2800' },
  { from: 80, color: '#b40068' },
];
