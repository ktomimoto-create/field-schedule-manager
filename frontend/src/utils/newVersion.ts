// 本番に新しい版が出たかを、最初のページ（index.html）が指すファイルの名前で見分ける。
// 名前は中身から作られる（index-DLOW7L2v.js など）ので、画面が変わったときだけ変わる。
// 見に行く先は Vercel で、Supabase の通信量は使わない。

const ASSET = /(?:src|href)="(\/assets\/[^"]+)"/g

/** ページの中の、組み立てたファイル（/assets/…）の名前 */
export const builtAssetsOf = (html: string): string[] => [...html.matchAll(ASSET)].map(m => m[1])

/** 今の画面が使っていないファイルを、本番のページが指していれば新しい版。開発の画面（/assets/ が無い）では常に false */
export const isNewerBuild = (current: readonly string[], html: string): boolean =>
  current.length > 0 && builtAssetsOf(html).some(a => !current.includes(a))

/** この画面が開いたときのファイル。あとから読み足されるファイルを混ぜないよう、最初に 1 回だけ取る */
const openedWith = typeof document === 'undefined' ? [] : builtAssetsOf(document.documentElement.outerHTML)

export const checkNewVersion = async (): Promise<boolean> => {
  if (openedWith.length === 0) return false
  const res = await fetch('/', { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
  return res.ok && isNewerBuild(openedWith, await res.text())
}
