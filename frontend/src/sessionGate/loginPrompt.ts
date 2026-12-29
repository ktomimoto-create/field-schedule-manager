// Microsoft のログインに付ける指定（2026-12-29 決定）。
// ブラウザに Microsoft のログインが残っていると、ログアウトしてもボタン1つで素通りしてしまう。
// 社内（会社の回線）以外では prompt=login を付けて、毎回 本人確認をしてもらう。
// 多要素認証ではない（端末の放置と紛失の備え）。社内かどうかは、ログイン前でも呼べる DB の関数 auth_network_place() が見る。
// 原本: app-template src/lib/loginPrompt.ts

const PLACE_TIMEOUT_MS = 3_000

/** askPlace は auth_network_place() を呼ぶ関数。確かめられないときは、本人確認を求める側に倒す（締め出しにはならない） */
export async function microsoftLoginParams(
  askPlace: () => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<Record<string, string>> {
  let place: unknown = null
  try {
    const timeout = new Promise<null>(resolve => setTimeout(() => resolve(null), PLACE_TIMEOUT_MS))
    const res = await Promise.race([askPlace(), timeout])
    if (res && !res.error) place = res.data
  } catch {
    /* 下で本人確認を求める */
  }
  // unknown は、会社の IP を空にして仕組みごと止めているとき
  return place === 'inside' || place === 'unknown' ? {} : { prompt: 'login' }
}
