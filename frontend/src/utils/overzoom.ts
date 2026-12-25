// 重ねるタイル（雨雲など）を、タイルがある細かさ（maxNativeZoom）より拡大したときに引き伸ばして出すための計算。副作用なし。
// 地図の 1 枚（zoom・x・y）を、maxNativeZoom の親のタイルのどの部分を何倍にして出すかに直す。

export interface OverzoomTile {
  /** 読むタイル */
  z: number;
  x: number;
  y: number;
  /** 親のタイルを何倍にするか（1 なら引き伸ばさない） */
  scale: number;
  /** 拡大した親のタイルを、表示する 256px の枠に対してずらす量（px、0 か負） */
  left: number;
  top: number;
}

/**
 * 出さない（範囲の外・拡大しすぎ）なら null。x は経度方向に折り返す。
 * zoomStep: タイルがある拡大の間隔。2 なら偶数の拡大だけにあり、奇数の拡大では 1 段粗いタイルを引き伸ばす
 */
export const overzoomTile = (cx: number, cy: number, zoom: number, maxNativeZoom: number, maxOverzoom: number, zoomStep = 1): OverzoomTile | null => {
  const n = 2 ** zoom;
  if (cy < 0 || cy >= n) return null;
  const native = Math.min(zoom, maxNativeZoom);
  const d = zoom - (native - (native % zoomStep));
  if (d > maxOverzoom) return null;
  const x = ((cx % n) + n) % n;
  const k = 2 ** d;
  return { z: zoom - d, x: Math.floor(x / k), y: Math.floor(cy / k), scale: k, left: -(x % k) * 256, top: -(cy % k) * 256 };
};
