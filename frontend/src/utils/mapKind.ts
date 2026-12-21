// 動態マップの地図の種類。Google: 地図・地形・航空写真／地理院地図（Google を使えないとき）: 淡色・標準・写真

export type MapKind = 'map' | 'terrain' | 'photo';
export const MAP_KINDS: MapKind[] = ['map', 'terrain', 'photo'];

/** Google の地図を使う設定か（キーが弾かれて地理院地図に替わったかは MapCanvas の onFallback で分かる） */
export const hasGoogleMapsKey = ((import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '') !== '';

/** 地図の種類の呼び名（Google と地理院地図で中身が違う） */
export const mapKindLabel = (kind: MapKind, google: boolean): string =>
  google ? { map: '地図', terrain: '地形', photo: '航空写真' }[kind] : { map: '淡色', terrain: '標準', photo: '写真' }[kind];
