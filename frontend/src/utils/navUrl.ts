// FE画面の「ナビ」: Google マップ（アプリが入っていればアプリ、無ければブラウザ）で訪問先までの道案内を開く URL。
// Maps URLs の形なので、Maps Platform の費用はかからない（キーも使わない）。FE動態（fe-dotai）の navUrl と同じ。

/** 宛先（住所。空なら null）→ 車での道案内の URL */
export const navUrl = (address: string | null | undefined): string | null => {
  const dest = (address || '').trim();
  if (!dest) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&travelmode=driving`;
};
