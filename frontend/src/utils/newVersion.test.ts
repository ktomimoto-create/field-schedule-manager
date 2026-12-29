import { describe, expect, it } from 'vitest'
import { builtAssetsOf, isNewerBuild } from './newVersion'

const page = (js: string, css: string) => `<!doctype html><html><head>
  <link rel="icon" href="/favicon.svg" />
  <link href="https://fonts.googleapis.com/css2?family=X" rel="stylesheet" />
  <script type="module" crossorigin src="/assets/${js}"></script>
  <link rel="stylesheet" crossorigin href="/assets/${css}"></head><body><div id="root"></div></body></html>`

describe('新しい版の見分け', () => {
  it('ページから、組み立てたファイル（/assets/）の名前だけを取り出す', () => {
    expect(builtAssetsOf(page('index-A.js', 'index-A.css'))).toEqual(['/assets/index-A.js', '/assets/index-A.css'])
  })

  it('同じファイルなら新しい版ではない', () => {
    const html = page('index-A.js', 'index-A.css')
    expect(isNewerBuild(builtAssetsOf(html), html)).toBe(false)
  })

  it('画面のプログラムか見た目のファイルが変わっていれば新しい版', () => {
    const now = builtAssetsOf(page('index-A.js', 'index-A.css'))
    expect(isNewerBuild(now, page('index-B.js', 'index-A.css'))).toBe(true)
    expect(isNewerBuild(now, page('index-A.js', 'index-B.css'))).toBe(true)
  })

  it('別のページが返ったとき・開発の画面では、新しい版と言わない', () => {
    const now = builtAssetsOf(page('index-A.js', 'index-A.css'))
    expect(isNewerBuild(now, '<html><body>ログインしてください</body></html>')).toBe(false)
    expect(isNewerBuild([], page('index-B.js', 'index-B.css'))).toBe(false)
  })
})
