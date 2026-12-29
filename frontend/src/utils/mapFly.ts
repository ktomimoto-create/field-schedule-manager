// 地図の見る位置を動かす計算（2026-12-29 上田さん「下から広がってくると不自然、上からフォーカスしていくように」）。
// Google の fitBounds は、訪問先が 1 か所だと拡大 22（地面）まで寄り、あとから 15 に引き戻すので、下から広がって見えていた。
// 先に行き先の拡大率まで決めて、そこへ上からまっすぐ降りる道のりを作る（van Wijk & Nuij の道のり。Leaflet の flyTo と同じ考え方）。

export interface Camera {
  lat: number;
  lng: number;
  zoom: number;
}
interface Size {
  width: number;
  height: number;
}
interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const TILE = 256;
const MIN_ZOOM = 3;
/** 移動と拡大のつり合い。大きいほど高く上がってから降りる */
const RHO = Math.SQRT2;

// 緯度経度 ⇔ 地図全体を 1 とした平面の位置（Web メルカトル）
const toX = (lng: number) => (lng + 180) / 360;
const toY = (lat: number) => 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);
const toLng = (x: number) => x * 360 - 180;
const toLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

/** 点が全部、余白の内側に入る中心と拡大率（整数。maxZoom より寄らない） */
export const fitCamera = (points: { lat: number; lng: number }[], view: Size, pad: Padding, maxZoom: number): Camera => {
  const xs = points.map(p => toX(p.lng));
  const ys = points.map(p => toY(p.lat));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const w = Math.max(1, view.width - pad.left - pad.right);
  const h = Math.max(1, view.height - pad.top - pad.bottom);
  // 1 か所だけのときは幅が 0 で Infinity になり、maxZoom に収まる
  const fit = Math.floor(Math.log2(Math.min(w / (x1 - x0), h / (y1 - y0)) / TILE));
  const zoom = Math.max(MIN_ZOOM, Math.min(maxZoom, fit));
  const world = TILE * 2 ** zoom;
  return {
    lat: toLat((y0 + y1) / 2 + (pad.bottom - pad.top) / 2 / world),
    lng: toLng((x0 + x1) / 2 + (pad.right - pad.left) / 2 / world),
    zoom,
  };
};

/** 道のりの長さと、途中（0〜1）の位置 */
const route = (from: Camera, to: Camera, view: Size) => {
  const px = Math.max(view.width, view.height, 1);
  // 画面に見えている幅（地図全体を 1 とする）
  const widthAt = (zoom: number) => px / (TILE * 2 ** zoom);
  const [xa, ya, xb, yb] = [toX(from.lng), toY(from.lat), toX(to.lng), toY(to.lat)];
  const [wa, wb] = [widthAt(from.zoom), widthAt(to.zoom)];
  const dist = Math.hypot(xb - xa, yb - ya);
  // 画面の 1px も動かないときは、拡大だけ変える
  if (dist < Math.min(wa, wb) / px) {
    return {
      length: Math.abs(Math.log(wb / wa)) / RHO,
      at: (t: number): Camera => ({ lat: toLat(ya + (yb - ya) * t), lng: toLng(xa + (xb - xa) * t), zoom: from.zoom + (to.zoom - from.zoom) * t }),
    };
  }
  const r = (w: number, sign: 1 | -1) => -Math.asinh((wb * wb - wa * wa + sign * RHO ** 4 * dist * dist) / (2 * w * RHO * RHO * dist));
  const ra = r(wa, 1);
  const rb = r(wb, -1);
  return {
    length: (rb - ra) / RHO,
    at: (t: number): Camera => {
      const s = ra + (rb - ra) * t;
      const k = (wa * (Math.cosh(ra) * Math.tanh(s) - Math.sinh(ra))) / (RHO * RHO * dist);
      const w = (wa * Math.cosh(ra)) / Math.cosh(s);
      return { lat: toLat(ya + (yb - ya) * k), lng: toLng(xa + (xb - xa) * k), zoom: Math.log2(px / (TILE * w)) };
    },
  };
};

/** from から to への道のり。0〜1 を渡すと、その時点の位置を返す（1 は to そのもの） */
export const flyPath = (from: Camera, to: Camera, view: Size): ((t: number) => Camera) => {
  const { at } = route(from, to, view);
  return t => (t >= 1 ? to : at(Math.max(0, t)));
};

/** 動かす時間（ミリ秒）。道のりに合わせて 0.4〜1 秒 */
export const flyDuration = (from: Camera, to: Camera, view: Size): number => Math.round(Math.min(1000, Math.max(400, route(from, to, view).length * 300)));

/** 引く動きがこの段数より小さければ、そのまま動かす（読み込み済みの地図の絵で足りる） */
const SMALL_RISE = 0.5;

/**
 * どこから降りるか。Google の地図は、引いていく途中の絵が間に合わず灰色の空白になるので、引く動きは見せない。
 * - 寄るだけ・近くへの移動: 今の位置から動かす
 * - 全員に戻すなど、引いて終わるとき: null（動かさず、すぐ出す）
 * - 離れた人への切り替え: 今の所と行き先が両方入る高さに切り替え、そこから降りる
 */
export const flyStart = (from: Camera, to: Camera, view: Size): Camera | null => {
  const { at } = route(from, to, view);
  let top = Math.min(from.zoom, to.zoom);
  for (let i = 1; i < 20; i++) top = Math.min(top, at(i / 20).zoom);
  if (from.zoom - top <= SMALL_RISE) return from;
  if (to.zoom - top <= SMALL_RISE) return null;
  return fitCamera([from, to], view, { top: 60, right: 60, bottom: 60, left: 60 }, Math.floor(top));
};

/** 動き出しと止まり際をゆっくりにする */
export const easeInOut = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
