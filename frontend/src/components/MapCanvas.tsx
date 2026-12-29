import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { fetchRoadPath } from '../utils/roadRoute';
import { easeInOut, fitCamera, flyDuration, flyPath, flyStart, type Camera } from '../utils/mapFly';
import { overzoomTile } from '../utils/overzoom';
import type { MapKind } from '../utils/mapKind';

// 地図の入口。Google Maps のキー（VITE_GOOGLE_MAPS_API_KEY）があれば Google、無い・読み込めない・キーが弾かれたら地理院地図（Leaflet）で表示する。
// FE動態（fe-dotai src/components/map）の作りを、動態マップで要る分だけに絞って移したもの。
// ピンは HTML（付け根が地点に来るように、中身の CSS で位置を合わせる）。

export interface MapPin {
  id: string;
  lat: number;
  lng: number;
  html: string;
  zIndex?: number;
  /** ホバーで出す文（改行は \n） */
  tooltip?: string;
  onClick?: () => void;
  /** カーソルが乗った / 離れた */
  onHover?: (on: boolean) => void;
}

export interface LatLngPoint {
  lat: number;
  lng: number;
}

/** 地図に引く線（訪問の順のルートなど） */
export interface MapLine {
  id: string;
  path: LatLngPoint[];
  color: string;
  /** 線の太さ（px） */
  weight?: number;
  /** 線の下に敷くふちの色（地図の道や川から線を浮かせる。ふちは線の左右に 3px ずつ） */
  casing?: string;
  /** 直線ではなく実際の道に沿わせる（Google のときだけ。地理院地図では直線のまま） */
  followRoads?: boolean;
  /** 点線（台風の予報の進路など） */
  dashed?: boolean;
}

/** 地図に描く円（台風の強風域・予報円など。半径は m） */
export interface MapCircle {
  id: string;
  center: LatLngPoint;
  radius: number;
  color: string;
  /** 塗りの濃さ（0 で塗らない） */
  fillOpacity?: number;
  dashed?: boolean;
}

/** 地図の上に重ねるタイル（雨雲など）。url は {z}/{x}/{y} を含む */
export interface MapTileOverlay {
  url: string;
  opacity: number;
  /** タイルがあるいちばん細かい拡大。これより拡大したら引き伸ばす */
  maxNativeZoom: number;
  /** タイルがある拡大の間隔（省略時は 1）。2 なら偶数の拡大だけにあり、奇数では 1 段粗いタイルを引き伸ばす */
  zoomStep?: number;
  minZoom?: number;
  attribution?: string;
}

export interface FitPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface MapCanvasHandle {
  /**
   * 点が全部入る位置へ動かす。地図がまだ準備中なら false（あとでもう一度呼ぶ）。
   * pad は地図の上に重ねた枠のぶん空ける余白（px、省略時は四方 60／40）。instant は動かさずにすぐ出す（最初に開いたとき）
   */
  fit: (points: LatLngPoint[], maxZoom?: number, pad?: FitPadding, instant?: boolean) => boolean;
}

interface Props {
  pins: MapPin[];
  /** ピンの下に引く線 */
  lines?: MapLine[];
  /** Google を使えずに地理院地図へ切り替えたとき */
  onFallback?: (reason: string) => void;
  /** 地図の種類（省略時は 'map'） */
  kind?: MapKind;
  /** 円（ピン・線より下） */
  circles?: MapCircle[];
  /** 重ねるタイル（雨雲など。地図の上・線とピンの下） */
  overlay?: MapTileOverlay | null;
  /** 地図そのものを押したとき（ピンの上は除く）。渡している間はカーソルを十字にする */
  onMapClick?: (p: LatLngPoint) => void;
}

const API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';
const GOOGLE_MAP_TYPE: Record<MapKind, string> = { map: 'roadmap', terrain: 'terrain', photo: 'hybrid' };
const GSI_TILE: Record<MapKind, string> = {
  map: 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',
  terrain: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
  photo: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
};
const TOKYO = { lat: 35.69, lng: 139.72 };
/** 高い所の地図に切り替えたあと、絵がそろうのを待つ上限（ミリ秒） */
const TILES_WAIT_MS = 500;
const DEFAULT_PAD: FitPadding = { top: 60, right: 60, bottom: 60, left: 60 };
/** 動かさずにすぐ出すとき: 画面が見えていない、または「視差効果を減らす」にしている */
const skipsMotion = () => document.hidden || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ---------- Google の読み込み（1 回だけ） ---------- */

type GoogleWindow = typeof window & { __fsmGmapsReady?: () => void; gm_authFailure?: () => void };
let loader: Promise<void> | null = null;
let authFailed = false;
const authFailListeners = new Set<() => void>();

const loadGoogleMaps = (): Promise<void> => {
  if (loader) return loader;
  loader = new Promise<void>((resolve, reject) => {
    const w = window as GoogleWindow;
    // キーが無効・HTTP リファラーの制限で弾かれたときに Google が呼ぶ
    w.gm_authFailure = () => {
      authFailed = true;
      authFailListeners.forEach(fn => fn());
    };
    w.__fsmGmapsReady = () => resolve();
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(API_KEY)}&v=weekly&loading=async&language=ja&region=JP&callback=__fsmGmapsReady`;
    script.async = true;
    script.onerror = () => {
      loader = null;
      reject(new Error('Google Maps を読み込めませんでした'));
    };
    document.head.append(script);
  });
  return loader;
};

const htmlToEl = (html: string): HTMLElement => {
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  return wrap.firstElementChild as HTMLElement;
};

/** google.maps の読み込み後に作る（OverlayView はそれまで無い）。Map ID なしで HTML のピンを置く */
const createOverlayClass = () =>
  class HtmlPin extends google.maps.OverlayView {
    private readonly box: HTMLDivElement;
    private readonly pos: google.maps.LatLngLiteral;
    constructor(map: google.maps.Map, pin: MapPin) {
      super();
      this.pos = { lat: pin.lat, lng: pin.lng };
      this.box = document.createElement('div');
      this.box.className = 'map-html-pin';
      this.box.style.position = 'absolute';
      this.box.style.zIndex = String(pin.zIndex ?? 0);
      const el = htmlToEl(pin.html);
      if (pin.tooltip) el.title = pin.tooltip;
      this.box.append(el);
      if (pin.onHover) {
        this.box.addEventListener('mouseenter', () => pin.onHover?.(true));
        this.box.addEventListener('mouseleave', () => pin.onHover?.(false));
      }
      if (pin.onClick) {
        this.box.style.cursor = 'pointer';
        this.box.addEventListener('click', e => {
          e.stopPropagation();
          pin.onClick?.();
        });
      }
      this.setMap(map);
    }
    onAdd() {
      this.getPanes()?.overlayMouseTarget.append(this.box);
    }
    draw() {
      const p = this.getProjection()?.fromLatLngToDivPixel(new google.maps.LatLng(this.pos));
      if (!p) return;
      this.box.style.left = `${p.x}px`;
      this.box.style.top = `${p.y}px`;
    }
    onRemove() {
      this.box.remove();
    }
  };

/** 重ねるタイルを、タイルがある細かさ（maxNativeZoom）より拡大したときに引き伸ばして出す上限（拡大の段数） */
const MAX_OVERZOOM = 9;

/** 重ねるタイルの 1 枚（256px の枠に、読むタイルを必要なら引き伸ばして入れる）。Google・地理院地図で同じものを使う */
const overlayTileEl = ({ url, maxNativeZoom, zoomStep, minZoom }: MapTileOverlay, x: number, y: number, zoom: number, doc: Document): HTMLDivElement => {
  const el = doc.createElement('div');
  el.style.cssText = 'width:256px;height:256px;overflow:hidden;pointer-events:none';
  const t = minZoom != null && zoom < minZoom ? null : overzoomTile(x, y, zoom, maxNativeZoom, MAX_OVERZOOM, zoomStep);
  if (!t) return el;
  const img = doc.createElement('img');
  img.alt = '';
  img.draggable = false;
  img.src = url.replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y));
  img.style.cssText = `position:absolute;left:${t.left}px;top:${t.top}px;width:${256 * t.scale}px;height:${256 * t.scale}px;max-width:none`;
  img.onerror = () => img.remove();
  el.appendChild(img);
  return el;
};

/* ---------- Google 版 ---------- */

/**
 * 重ねるタイル（雨雲など）の Google 用の層。google.maps.ImageMapType は maxZoom より拡大するとタイルを出さない
 * （雨雲は拡大 10 までしか無いので、寄ると消えていた。2026-12-21 上田さん「これより寄ると雨雲消える」）。
 * maxNativeZoom より拡大したら、親のタイル（maxNativeZoom の 1 枚）を拡大して、その一部を切り出して出す（地理院地図の Leaflet の maxNativeZoom と同じ見え方）
 */
const overzoomMapType = (overlay: MapTileOverlay): google.maps.MapType => ({
  tileSize: new google.maps.Size(256, 256),
  maxZoom: overlay.maxNativeZoom + MAX_OVERZOOM,
  minZoom: overlay.minZoom ?? 0,
  name: 'overlay',
  alt: 'overlay',
  projection: null,
  radius: 6378137,
  getTile: (coord, zoom, doc) => {
    const el = overlayTileEl(overlay, coord.x, coord.y, zoom, doc);
    el.style.position = 'relative';
    el.style.opacity = String(overlay.opacity);
    return el;
  },
  releaseTile: () => {},
});

const NO_LINES: MapLine[] = [];
const NO_CIRCLES: MapCircle[] = [];
/** 線の下に敷くふちの、線の左右それぞれの幅（px） */
const CASING_PX = 3;

const GoogleCanvas = forwardRef<MapCanvasHandle, Props & { onFail: (reason: string) => void }>(({ pins, lines = NO_LINES, onFail, kind = 'map', circles = NO_CIRCLES, overlay = null, onMapClick }, ref) => {
  const elRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const circleShapes = useRef<google.maps.Circle[]>([]);
  const overlayClass = useRef<ReturnType<typeof createOverlayClass> | null>(null);
  const overlays = useRef<google.maps.OverlayView[]>([]);
  /** 線（ふちと線の組）。ready は出してよいか（道に沿わせる線は、道の線が届いてから） */
  const polylines = useRef<{ parts: google.maps.Polyline[]; ready: boolean }[]>([]);
  const onFailRef = useRef(onFail);
  useEffect(() => {
    onFailRef.current = onFail;
  }, [onFail]);

  // 動かしている途中の地図を止める（次の移動が始まるとき・手で動かしたとき・閉じるとき）
  const stopFly = useRef<(() => void) | null>(null);
  // 動かしている間は線・円を隠す。Google が線を絵のまま引き伸ばすので、太く膨らんで見えるため
  const flying = useRef(false);
  // 重ねるタイル（雨雲）も外す。1 コマごとにタイルを作り直すので、動きがカクつくため（2026-12-29 本番で、コマの間隔が 0.1 秒 → 0.05 秒）
  const overlayType = useRef<google.maps.MapType | null>(null);
  const showOverlay = useCallback(() => {
    const types = map?.overlayMapTypes;
    if (!types) return;
    const want = flying.current ? null : overlayType.current;
    if ((types.getLength() ? types.getAt(0) : null) === want) return;
    types.clear();
    if (want) types.push(want);
  }, [map]);
  const showShapes = useCallback(() => {
    showOverlay();
    polylines.current.forEach(l => l.parts.forEach(p => p.setVisible(l.ready && !flying.current)));
    circleShapes.current.forEach(c => c.setVisible(!flying.current));
  }, [showOverlay]);
  useImperativeHandle(ref, () => ({
    // Google の fitBounds は使わない。1 か所だと地面（拡大 22）まで寄ってから 15 に引き戻し、下から広がって見えるため（utils/mapFly.ts）
    fit: (points, maxZoom = 15, pad, instant) => {
      const div = map?.getDiv();
      if (!map || !div || points.length === 0 || !div.clientWidth || !div.clientHeight) return false;
      stopFly.current?.();
      const view = { width: div.clientWidth, height: div.clientHeight };
      const to = fitCamera(points, view, pad ?? DEFAULT_PAD, maxZoom);
      const show = (c: Camera) => map.moveCamera({ center: { lat: c.lat, lng: c.lng }, zoom: c.zoom });
      const center = map.getCenter();
      const zoom = map.getZoom();
      if (instant || !center || zoom == null || skipsMotion()) {
        show(to);
        return true;
      }
      const now = { lat: center.lat(), lng: center.lng(), zoom };
      const from = flyStart(now, to, view);
      if (!from) {
        show(to);
        return true;
      }
      const at = flyPath(from, to, view);
      const ms = flyDuration(from, to, view);
      let start = 0;
      let frame = 0;
      let wait = 0;
      let tiles: google.maps.MapsEventListener | null = null;
      const stop = () => {
        cancelAnimationFrame(frame);
        window.clearTimeout(wait);
        tiles?.remove();
        div.removeEventListener('pointerdown', stopByHand, true);
        div.removeEventListener('wheel', stopByHand, true);
        map.setOptions({ isFractionalZoomEnabled: false });
        stopFly.current = null;
        flying.current = false;
        showShapes();
      };
      // 手で動かし始めたら、その場で止めて手を優先する（拡大率は整数に戻す）
      const stopByHand = () => {
        stop();
        map.setZoom(Math.round(map.getZoom() ?? to.zoom));
      };
      const step = (time: number) => {
        start ||= time;
        const t = Math.min(1, (time - start) / ms);
        show(at(easeInOut(t)));
        if (t < 1) frame = requestAnimationFrame(step);
        else stop();
      };
      const descend = () => {
        window.clearTimeout(wait);
        tiles?.remove();
        // 途中の細かい拡大率は、動かしている間だけ使う
        map.setOptions({ isFractionalZoomEnabled: true });
        frame = requestAnimationFrame(step);
      };
      div.addEventListener('pointerdown', stopByHand, true);
      div.addEventListener('wheel', stopByHand, { capture: true, passive: true });
      stopFly.current = stop;
      flying.current = true;
      showShapes();
      if (from === now) {
        descend();
      } else {
        tiles = map.addListener('tilesloaded', descend);
        wait = window.setTimeout(descend, TILES_WAIT_MS);
        show(from);
      }
      return true;
    },
  }), [map, showShapes]);
  useEffect(() => () => stopFly.current?.(), []);

  useEffect(() => {
    if (authFailed) {
      onFailRef.current('Google Maps のキーが使えませんでした');
      return;
    }
    let cancelled = false;
    const onAuthFail = () => onFailRef.current('Google Maps のキーが使えませんでした（この URL が許可されていない可能性）');
    authFailListeners.add(onAuthFail);
    loadGoogleMaps()
      .then(async () => {
        const { Map } = (await google.maps.importLibrary('maps')) as google.maps.MapsLibrary;
        if (cancelled || authFailed || !elRef.current) return;
        overlayClass.current = createOverlayClass();
        setMap(
          new Map(elRef.current, {
            center: TOKYO,
            zoom: 10,
            streetViewControl: false,
            mapTypeControl: false,
            fullscreenControl: false,
            clickableIcons: false,
            gestureHandling: 'greedy',
            // 店や施設のピンを消して、FE と訪問先のピンを見やすくする
            styles: [
              { featureType: 'poi', stylers: [{ visibility: 'off' }] },
              { featureType: 'transit.station.bus', stylers: [{ visibility: 'off' }] },
            ],
          })
        );
      })
      .catch(() => onFailRef.current('Google Maps を読み込めませんでした'));
    return () => {
      cancelled = true;
      authFailListeners.delete(onAuthFail);
    };
  }, []);

  useEffect(() => {
    if (!map || !onMapClick) return;
    map.setOptions({ draggableCursor: 'crosshair' });
    const listener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      // ピン（人・訪問先）を押したときも地図の click が来ることがあるので、除く
      const target = e.domEvent?.target;
      if (!e.latLng || (target instanceof Element && target.closest('.map-html-pin'))) return;
      onMapClick({ lat: e.latLng.lat(), lng: e.latLng.lng() });
    });
    return () => {
      listener.remove();
      map.setOptions({ draggableCursor: null });
    };
  }, [map, onMapClick]);

  useEffect(() => {
    map?.setMapTypeId(GOOGLE_MAP_TYPE[kind]);
  }, [map, kind]);

  useEffect(() => {
    if (!map || !overlayClass.current) return;
    overlays.current.forEach(o => o.setMap(null));
    const Cls = overlayClass.current;
    overlays.current = pins.map(p => new Cls(map, p));
  }, [map, pins]);

  useEffect(() => {
    if (!map) return;
    let cancelled = false;
    polylines.current.forEach(l => l.parts.forEach(p => p.setMap(null)));
    polylines.current = lines
      .filter(l => l.path.length >= 2)
      .map(l => {
        const weight = l.weight ?? 4;
        const make = (color: string, w: number, zIndex: number) =>
          new google.maps.Polyline({
            map,
            path: l.path,
            strokeColor: color,
            // 点線は線そのものを消して、短い線の記号を並べる
            strokeOpacity: l.dashed ? 0 : 1,
            icons: l.dashed ? [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeColor: color, scale: w }, offset: '0', repeat: `${w * 4}px` }] : undefined,
            strokeWeight: w,
            clickable: false,
            zIndex,
            // 道に沿わせる線は、道の線が届いてから出す（直線が一瞬出てから変わらないように）
            visible: !l.followRoads && !flying.current,
          });
        // ふち（下）→ 線（上）の順に重ねる
        const parts = [...(l.casing ? [make(l.casing, weight + CASING_PX * 2, 1)] : []), make(l.color, weight, 2)];
        const line = { parts, ready: !l.followRoads };
        if (l.followRoads) {
          void fetchRoadPath(l.path).then(path => {
            if (cancelled) return;
            line.ready = true;
            parts.forEach(p => {
              p.setPath(path);
              p.setVisible(!flying.current);
            });
          });
        }
        return line;
      });
    return () => {
      cancelled = true;
    };
  }, [map, lines]);

  useEffect(() => {
    if (!map) return;
    circleShapes.current.forEach(c => c.setMap(null));
    circleShapes.current = circles.map(
      c =>
        new google.maps.Circle({
          map,
          center: c.center,
          radius: c.radius,
          strokeColor: c.color,
          strokeOpacity: c.dashed ? 0.7 : 1,
          strokeWeight: 2,
          fillColor: c.color,
          fillOpacity: c.fillOpacity ?? 0,
          clickable: false,
          zIndex: 0,
          visible: !flying.current,
        })
    );
  }, [map, circles]);

  const overlayKey = overlay ? `${overlay.url}|${overlay.opacity}|${overlay.maxNativeZoom}|${overlay.zoomStep ?? 1}|${overlay.minZoom ?? ''}` : '';
  useEffect(() => {
    if (!map) return;
    overlayType.current = overlay ? overzoomMapType(overlay) : null;
    showOverlay();
    // overlayKey に中身をまとめている
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, overlayKey, showOverlay]);

  return <div ref={elRef} className="map-canvas" />;
});

/* ---------- 地理院地図（Leaflet）版 ---------- */

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 重ねるタイル（雨雲など）の地理院地図用の層 */
class LeafletOverlayLayer extends L.GridLayer {
  private readonly overlay: MapTileOverlay;
  constructor(overlay: MapTileOverlay) {
    super({ opacity: overlay.opacity, minZoom: overlay.minZoom, maxZoom: 19, zIndex: 5, attribution: overlay.attribution });
    this.overlay = overlay;
  }
  protected createTile(coords: L.Coords): HTMLElement {
    return overlayTileEl(this.overlay, coords.x, coords.y, coords.z, document);
  }
}

const LeafletCanvas = forwardRef<MapCanvasHandle, Props>(({ pins, lines = NO_LINES, kind = 'map', circles = NO_CIRCLES, overlay = null, onMapClick }, ref) => {
  const overlayRef = useRef<L.GridLayer | null>(null);
  const circleLayerRef = useRef<L.LayerGroup | null>(null);
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const kindRef = useRef(kind);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const lineLayerRef = useRef<L.LayerGroup | null>(null);

  useImperativeHandle(ref, () => ({
    fit: (points, maxZoom = 15, pad, instant) => {
      const map = mapRef.current;
      if (!map || points.length === 0) return false;
      const bounds = L.latLngBounds(points.map(p => [p.lat, p.lng] as L.LatLngTuple));
      const options: L.FitBoundsOptions = pad ? { paddingTopLeft: [pad.left, pad.top], paddingBottomRight: [pad.right, pad.bottom], maxZoom } : { padding: [40, 40], maxZoom };
      // 寄るときだけ動かす（引くときは絵が間に合わないので、すぐ出す）
      if (!instant && !skipsMotion() && Math.min(maxZoom, map.getBoundsZoom(bounds)) > map.getZoom()) map.flyToBounds(bounds, { ...options, duration: 0.7 });
      else map.fitBounds(bounds, { ...options, animate: false });
      return true;
    },
  }), []);

  useEffect(() => {
    if (!elRef.current) return;
    const map = L.map(elRef.current, { zoomControl: false }).setView([TOKYO.lat, TOKYO.lng], 10);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    tileRef.current = L.tileLayer(GSI_TILE[kindRef.current], {
      maxZoom: 19,
      maxNativeZoom: 18,
      attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>',
    }).addTo(map);
    // 円 → 線 → ピンの順に重ねる（先に足した層が下）
    circleLayerRef.current = L.layerGroup().addTo(map);
    lineLayerRef.current = L.layerGroup().addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const ro = new ResizeObserver(() => map.invalidateSize());
    // 地図の CSS が後から効いたときなど、大きさが変わらないまま測り違えることがあるので、少し後にも測り直す
    const timers = [50, 300, 1000].map(ms => window.setTimeout(() => map.invalidateSize(), ms));
    ro.observe(elRef.current);
    return () => {
      timers.forEach(t => window.clearTimeout(t));
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      overlayRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !onMapClick) return;
    const onClick = (e: L.LeafletMouseEvent) => onMapClick({ lat: e.latlng.lat, lng: e.latlng.lng });
    const el = map.getContainer();
    map.on('click', onClick);
    el.style.cursor = 'crosshair';
    return () => {
      map.off('click', onClick);
      el.style.cursor = '';
    };
  }, [onMapClick]);

  useEffect(() => {
    kindRef.current = kind;
    tileRef.current?.setUrl(GSI_TILE[kind]);
  }, [kind]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    for (const p of pins) {
      const m = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'map-pin-host', html: p.html, iconSize: [0, 0] }), zIndexOffset: p.zIndex ?? 0 });
      if (p.tooltip) m.bindTooltip(escapeHtml(p.tooltip).replace(/\n/g, '<br>'), { direction: 'top', offset: [0, -10] });
      if (p.onClick) m.on('click', p.onClick);
      if (p.onHover) {
        m.on('mouseover', () => p.onHover?.(true));
        m.on('mouseout', () => p.onHover?.(false));
      }
      m.addTo(layer);
    }
  }, [pins]);

  useEffect(() => {
    const layer = lineLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    for (const l of lines) {
      if (l.path.length < 2) continue;
      const latlngs = l.path.map(p => [p.lat, p.lng] as L.LatLngTuple);
      const weight = l.weight ?? 4;
      if (l.casing) L.polyline(latlngs, { color: l.casing, weight: weight + CASING_PX * 2, opacity: 1, interactive: false }).addTo(layer);
      L.polyline(latlngs, { color: l.color, weight, opacity: 1, interactive: false, dashArray: l.dashed ? '6 6' : undefined }).addTo(layer);
    }
  }, [lines]);

  useEffect(() => {
    const layer = circleLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    for (const c of circles) {
      L.circle([c.center.lat, c.center.lng], {
        radius: c.radius,
        color: c.color,
        weight: 2,
        opacity: c.dashed ? 0.7 : 1,
        fillColor: c.color,
        fillOpacity: c.fillOpacity ?? 0,
        dashArray: c.dashed ? '6 6' : undefined,
        interactive: false,
      }).addTo(layer);
    }
  }, [circles]);

  const overlayKey = overlay ? `${overlay.url}|${overlay.opacity}|${overlay.maxNativeZoom}|${overlay.zoomStep ?? 1}|${overlay.minZoom ?? ''}` : '';
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    overlayRef.current?.remove();
    overlayRef.current = overlay ? new LeafletOverlayLayer(overlay).addTo(map) : null;
    // overlayKey に中身をまとめている
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayKey]);

  return <div ref={elRef} className="map-canvas" />;
});

/* ---------- 入口 ---------- */

export const MapCanvas = forwardRef<MapCanvasHandle, Props>(({ pins, lines, onFallback, kind, circles, overlay, onMapClick }, ref) => {
  const [googleFailed, setGoogleFailed] = useState(authFailed);
  if (API_KEY && !googleFailed) {
    return (
      <GoogleCanvas
        ref={ref}
        pins={pins}
        lines={lines}
        kind={kind}
        circles={circles}
        overlay={overlay}
        onMapClick={onMapClick}
        onFail={reason => {
          setGoogleFailed(true);
          onFallback?.(reason);
        }}
      />
    );
  }
  return <LeafletCanvas ref={ref} pins={pins} lines={lines} kind={kind} circles={circles} overlay={overlay} onMapClick={onMapClick} />;
});
