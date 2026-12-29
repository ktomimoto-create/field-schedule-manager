// アイコンと隣の文字が、上下の真ん中でそろっているかを画素で測る。
//   使い方: npm run dev を動かしたまま、frontend で  npm run check:align
//   オプション: --url http://localhost:5199  --scale 1,1.5  --only 動態マップ  --avg 0.8  --max 1.2  --all（そろっている所も出す）
// CSS の箱の位置（getBoundingClientRect）では、書体の描かれ方・小数の位置の丸めによるずれが分からない。
// そのため画面を撮り、文字の濃い画素の上下の中心と、アイコンの枠の中心を比べる。
// お試しモードで開くので、本番のデータは変えない。PC の Chrome だけを使い、追加のライブラリは要らない。
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? def : (process.argv[i + 1] ?? '');
};
const URL_ = arg('url', 'http://localhost:5199');
// 画面の倍率。PC は 1 と 1.5、スマホは実機に合わせて 2 と 3
const scalesOf = v => arg('scale', v.size.mobile ? '2,3' : '1,1.5').split(',').map(Number);
// 行の高さが小数だと、行の位置によってずれ方が変わる。画面全体を少しずつ下げて、いちばん悪いときを見る
const SHIFTS = arg('shift', '0,0.25,0.5,0.75').split(',').map(Number);
const ONLY = arg('only', '');
// 不合格にするずれ（px）: いつも出るずれ（位置を変えて測った平均）と、いちばん悪い位置でのずれ。
// 画素に合わせて描かれるので、直した所でも位置によって 0.5px ほどは揺れる
const AVG = Number(arg('avg', '0.8'));
const MAX = Number(arg('max', '1.2'));
const SHOW_ALL = process.argv.includes('--all');
// 仮の予定と名簿（未ログインでは本番の表を読めないので、画面に出すものを持たせる）
const SAMPLE_DATA = readFileSync(new URL('./align-sample.js', import.meta.url), 'utf8');
const SHOTS = arg('shots', ''); // 撮った画面を残すフォルダ
const CHROME = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find(existsSync);
if (!CHROME) throw new Error('Chrome が見つかりません（CHROME_PATH で指定してください）');
const T0 = Date.now();
const log = m => { if (process.argv.includes('--time')) console.error(`${((Date.now() - T0) / 1000).toFixed(1)}s ${m}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const press = label => `[...document.querySelectorAll('button')].find(b => (b.title || b.getAttribute('aria-label') || b.innerText || '').trim().startsWith(${JSON.stringify(label)}))?.click()`;
const PC = { width: 2560, height: 1300, mobile: false };
const SP = { width: 390, height: 844, mobile: true };
// store: 開く前に覚えさせておく表示の設定。mark: その画面が開いたと分かる部品（出るまで押し直す）。tap: 指で押す部品（click では動かないタブ用）
const VIEWS = [
  { name: '行動予定・表', size: PC, run: [press('行動予定'), press('表: ')], mark: 'td.person-block-cell, .grid-view table, table' },
  { name: '行動予定・人ごと', size: PC, store: { field_app_grid_person_block: '1' }, run: [press('行動予定'), press('表: ')], mark: 'td.person-block-cell' },
  { name: '行動予定・カード', size: PC, run: [press('行動予定'), press('カード: ')], mark: '.lane-property-row' },
  { name: '月間予定', size: PC, run: [press('月間予定')], mark: '.month-head-nav' },
  { name: '月間予定・人ごと', size: PC, store: { field_app_month_person_block: '1' }, run: [press('月間予定')], mark: 'td.person-block-cell' },
  { name: '動態マップ', size: PC, run: [press('動態マップ')], mark: '.dm-board .dm-delay' },
  { name: 'アルコールチェック', size: PC, run: [press('アルコールチェック')], mark: '[class*="alc-"]' },
  { name: 'スマホ・開いた画面', size: SP, run: [], mark: '.m-tabbar' },
  { name: 'スマホ・地図', size: SP, tap: '.m-tabbar button[title="地図"]', run: [], mark: '.dm-view.is-compact' },
];
// 遅れは遅れている人がいるときだけ出るので、見本の文字を入れて必ず測る（保存はしない）
const SAMPLE = `document.querySelectorAll('.dm-delay:empty').forEach(e => { e.textContent = '+34分'; })`;

// ページの中で動かす: アイコンと隣の文字の組を集める
const collect = () => {
  // 人の顔（写真・頭文字の丸）と、名前の横に並ぶ区分の札。枠の中心で隣の字と比べる
  const FACE = '.sc-avatar, .name-badge-face';
  const BOX = `${FACE}, .division-chip`;
  // 中の字が札の真ん中にあるかも見る札
  const CHIPS = '.grid-chip, .grid-place-chip, .lane-wt, .lane-badge, .sc-badge, .added-badge, .leave-group-label';
  const seen = el => {
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.2;
  };
  const iconOf = n => {
    if (n.nodeType !== 1 || !seen(n)) return null;
    if (n.matches(BOX)) return n;
    if (n.tagName.toLowerCase() === 'svg') return n;
    if ((n.textContent || '').trim()) return null;
    const s = n.querySelectorAll('svg');
    return s.length === 1 ? s[0] : null;
  };
  // 上下の中心がはっきり出る字（数字・英大文字・漢字）だけで測る。小さい仮名・記号・g や p は中心がずれるので使わない
  const GOOD = /[0-9A-Z\u4e00-\u9fff]+/;
  const textOf = n => {
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    let t = n.nodeType === 3 ? n : w.nextNode();
    for (; t; t = n.nodeType === 3 ? null : w.nextNode()) {
      if (t.parentElement.closest(FACE) && t.parentElement.closest(FACE) !== n) continue; // 頭文字の丸の中の字は、隣の字ではない
      const m = GOOD.exec(t.data);
      if (!m || !seen(t.parentElement)) continue;
      const all = document.createRange();
      all.selectNodeContents(n);
      const lines = [...all.getClientRects()].filter(r => r.width > 1);
      // 2 段・2 行以上の文は、1 行目に合わせるなど別の決まりなので見ない
      if (lines.some(p => lines.some(q => q.top >= p.top + p.height * 0.7))) return null;
      const r = document.createRange();
      r.setStart(t, m.index);
      r.setEnd(t, m.index + Math.min(m[0].length, 4));
      const b = r.getBoundingClientRect();
      return b.width > 3 ? { b, text: (n.textContent || '').trim().slice(0, 14), size: parseFloat(getComputedStyle(t.parentElement).fontSize), el: t.parentElement } : null;
    }
    return null;
  };
  // アイコンの絵の上下の中心（枠の中の絵の偏りを知っておき、描かれた位置から枠の中心を逆算する）
  const glyphCenter = (icon, s) => {
    if (icon.tagName.toLowerCase() !== 'svg') return null;
    const g = icon.getBBox(), vb = icon.viewBox.baseVal;
    return vb?.height && g.height ? s.top + ((g.y + g.height / 2 - vb.y) / vb.height) * s.height : null;
  };
  const out = [];
  const add = (key, icon, text, kind) => {
    const s = icon.getBoundingClientRect();
    if (s.width < 6 || s.top < 0 || s.bottom > innerHeight || s.left < 0 || s.right > innerWidth || text.b.left < 0 || text.b.right > innerWidth) return;
    const cy = s.top + s.height / 2;
    if (cy < text.b.top || cy > text.b.bottom) return; // 横に並んでいない
    const top = document.elementFromPoint(text.b.left + text.b.width / 2, text.b.top + text.b.height / 2);
    if (!top || !(top.contains(text.el) || text.el.contains(top))) return; // 上に別のものが重なっている
    out.push({ key, text: text.text, size: text.size, icon: cy, ix: s.left, iy: s.top, iw: s.width, ih: s.height, box: kind === 'box', glyph: kind === 'box' ? null : glyphCenter(icon, s), x: text.b.left, y: text.b.top, w: text.b.width, h: text.b.height });
  };
  const name = el => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  for (const p of document.querySelectorAll('body *')) {
    if (p.closest('svg') || p.closest('.gm-style') || !p.querySelector(`svg, ${BOX}`)) continue;
    const kids = [...p.childNodes].filter(n => (n.nodeType === 3 ? n.data.trim() : n.nodeType === 1 && seen(n) && n.getBoundingClientRect().width > 0 && (n.textContent.trim() || n.matches(`svg, ${BOX}`) || n.querySelector(`svg, ${BOX}`))));
    for (let i = 0; i + 1 < kids.length; i++) {
      const [a, b] = [kids[i], kids[i + 1]];
      // 見出し＋「顔と名前」の並び（公休の「外勤」など）は、見出しと最初の顔で比べる
      const face = b.nodeType === 1 && a.nodeType === 1 && !a.querySelector(FACE) && b.firstElementChild?.matches(FACE) ? b.firstElementChild : null;
      const icon = iconOf(a) || iconOf(b) || face;
      const other = iconOf(a) ? b : a;
      // 中に別のアイコンがある部品はその中で測る。顔の丸は右下の印が字に重なるので測らない
      if (icon && other.nodeType === 1 && (other.querySelector('svg'))) continue;
      const text = icon && textOf(other);
      if (!icon || !text || text.el.closest('.user-avatar-fallback, .m-avatar')) continue;
      const box = icon.matches(BOX);
      if (!box && icon.getBoundingClientRect().width > 28) continue;
      add(`${name(p)} > ${name(text.el)}`, icon, text, box ? 'box' : 'icon');
    }
  }
  for (const c of document.querySelectorAll(CHIPS)) {
    const text = seen(c) && textOf(c);
    if (text) add(`札の中 ${name(c)}`, c, text, 'box');
  }
  return out;
};

// ページの中で動かす: 撮った画像で、文字の濃い画素の上下の中心を測る
const measure = async (png, items, scale) => {
  const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
  const cv = new OffscreenCanvas(bmp.width, bmp.height);
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  // 四角の中で、下地と違う画素の上下の端（端のにじみは濃さの割合だけ伸ばす）
  const ink = (bx, by, bw, bh) => {
    const x = Math.floor(bx * scale), y = Math.floor(by * scale), w = Math.ceil(bw * scale), h = Math.ceil(bh * scale) + 1;
    const d = g.getImageData(x, y, w, h).data;
    const count = new Map();
    for (let i = 0; i < d.length; i += 4) { const k = (d[i] >> 3 << 10) | (d[i + 1] >> 3 << 5) | (d[i + 2] >> 3); count.set(k, (count.get(k) || 0) + 1); }
    const bgk = [...count.entries()].sort((p, q) => q[1] - p[1])[0][0];
    const bg = [(bgk >> 10 & 31) * 8 + 4, (bgk >> 5 & 31) * 8 + 4, (bgk & 31) * 8 + 4];
    const rows = [];
    let peak = 0;
    for (let r = 0; r < h; r++) {
      let m = 0;
      for (let c = 0; c < w; c++) { const i = (r * w + c) * 4; m = Math.max(m, Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2])); }
      rows.push(m); peak = Math.max(peak, m);
    }
    if (peak < 90) return null;
    const on = rows.map(v => v > peak * 0.5);
    const a = on.indexOf(true), b = on.lastIndexOf(true);
    const ta = a - Math.min(1, (rows[a - 1] || 0) / peak), tb = b + 1 + Math.min(1, (rows[b + 1] || 0) / peak);
    return { h: (b - a + 1) / scale, mid: (y + (ta + tb) / 2) / scale };
  };
  return items.map(it => {
    const t = ink(it.x, it.y, it.w, it.h);
    if (!t || t.h < it.size * 0.55 || t.h > it.size * 1.15) return null; // 字以外（線・枠）を拾った
    // アイコンも画素に合わせて描かれるので、描かれた位置で見る。絵が読めない（薄い・下地と混ざる）ときは計算の位置を使う
    const i = it.glyph == null ? null : ink(it.ix, it.iy - 1, it.iw, it.ih + 1);
    const moved = i ? i.mid - it.glyph : 0;
    // 札・顔の枠は、上下の端がそれぞれ画素に丸めて描かれる。計算の位置ではなく、描かれた枠の中心と比べる
    const center = it.box ? (Math.round(it.iy * scale) + Math.round((it.iy + it.ih) * scale)) / 2 / scale : it.icon;
    return { ...it, diff: t.mid - (center + (Math.abs(moved) <= 1 ? moved : 0)) };
  }).filter(Boolean);
};

// 途中で止まっても Chrome を残さない（残るとメモリを使い続ける）。長くても LIMIT 秒で終える
const LIMIT = Number(arg('limit', '100'));
const running = new Set();
const stopAll = () => { for (const c of running) c.kill(); };
process.on('exit', stopAll);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(1));
setTimeout(() => { console.error(`${LIMIT} 秒で終わらなかったので止めました（--only で画面を分けてください）`); process.exit(1); }, LIMIT * 1000).unref();

// 1 画面ごとに別の Chrome で見る（続けて使うと、描画が固まって返ってこないことがあった）
const checkView = async v => {
  const dir = mkdtempSync(join(tmpdir(), 'align-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--hide-scrollbars', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--lang=ja', 'about:blank'], { stdio: 'ignore' });
  running.add(chrome);
  try {
    return await measureView(v, dir);
  } finally {
    chrome.kill();
    running.delete(chrome);
    await sleep(500);
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Chrome が閉じきる前なら一時フォルダが残る */ }
  }
};
const measureView = async (v, dir) => {
  const portFile = join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  await sleep(200);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const openTab = async () => {
    const page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, ng) => { ws.onopen = ok; ws.onerror = ng; });
    let id = 0;
    const wait = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } };
    const send = (method, params = {}, limit = 15000) => new Promise((ok, ng) => {
      const n = ++id;
      const t = setTimeout(() => ng(new Error(`${method} が ${limit / 1000} 秒たっても返りません`)), limit);
      wait.set(n, m => clearTimeout(t) ?? (m.error ? ng(new Error(`${method}: ${m.error.message}`)) : ok(m.result)));
      ws.send(JSON.stringify({ id: n, method, params }));
    });
    return { ws, send };
  };
  const { ws, send } = await openTab();
  const ev = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, ms) => { for (let t = 0; t < ms; t += 200) { if (await ev(`!!(${expression})`).catch(() => false)) return true; await sleep(200); } return false; };
  // 画面の中身が 0.6 秒変わらなくなるまで待つ（最大 4 秒）
  const settle = () => ev(`new Promise(ok => { let last = '', same = 0, n = 0; const t = setInterval(() => { const k = String(document.getElementsByTagName('*').length); same = k === last ? same + 1 : 0; last = k; if (same >= 3 || ++n > 20) { clearInterval(t); ok(true); } }, 200); })`);
  const sizeOf = scale => send('Emulation.setDeviceMetricsOverride', { ...v.size, deviceScaleFactor: scale });
  const loginButton = `[...document.querySelectorAll('button')].find(b => b.textContent.includes('予定管理者でデモログイン'))`;
  await send('Page.enable');
  await send('Emulation.setTouchEmulationEnabled', { enabled: v.size.mobile });
  const scales = scalesOf(v);
  await sizeOf(scales[0]);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `for (const [k, v] of Object.entries(${JSON.stringify({ field_app_sandbox_mode: 'true', ...v.store })})) localStorage.setItem(k, v);${SAMPLE_DATA}` });
  // 地図は測らない。読み込むと描画が続いて画面を撮れないことがあり、地図の利用回数も増える
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['*maps.googleapis.com*', '*maps.gstatic.com*'] });
  await send('Page.navigate', { url: URL_ });
  if (!(await until(`document.querySelector('.m-tabbar, .header-actions') || ${loginButton}`, 40000))) throw new Error('画面が開きません（npm run dev は動いていますか）');
  // 車両の番号も出して測る。デモログインにはログインの札（トークン）が無く、車の使い方を読みに行かないので、仮の札を持たせる（返事は align-sample.js の仮の車両）
  await ev(`import('/src/supabaseClient.ts').then(m => { m.supabase.auth.getSession = async () => ({ data: { session: { access_token: 'sample' } }, error: null }); }, () => {})`);
  if (!(await until(`document.querySelector('.m-tabbar, .header-actions') || (${loginButton}?.click(), false)`, 30000))) throw new Error('ログインできません');
  log('ログイン');
  await settle();
  // 動きを止め、描くのが重いぼかし・影・地図の枠を外す（字とアイコンの位置には関係しない）
  await ev(`document.head.insertAdjacentHTML('beforeend', '<style>*,*::before,*::after{transition:none!important;animation:none!important;backdrop-filter:none!important;filter:none!important;will-change:auto!important;box-shadow:none!important}.dm-map{visibility:hidden!important}.dm-map *{display:none!important}</style>')`);
  for (let i = 0; ; i++) {
    for (const js of v.run) { await ev(js); await settle(); }
    if (v.tap) {
      const at = await ev(`(() => { const b = document.querySelector(${JSON.stringify(v.tap)})?.getBoundingClientRect(); return b && { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
      if (at) for (const type of ['mousePressed', 'mouseReleased']) { await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 }); await sleep(60); }
      await settle();
    }
    if (await until(`document.querySelector(${JSON.stringify(v.mark)})`, 3000)) break;
    if (i >= 4) throw new Error(`${v.name} が開きません`);
  }
  await settle();
  await ev(SAMPLE);
  if (!(await ev(`localStorage.getItem('field_app_sandbox_mode') === 'true'`))) throw new Error('お試しモードではないので止めます');
  log(`${v.name} を開いた`);
  const lines = [];
  let ngCount = 0;
  let failed = false;
  for (const scale of scales) {
    await sizeOf(scale);
    await sleep(300);
    // 倍率で変わる CSS（@media の resolution）は、次に画面を描くまで位置に効かない。1 枚撮り捨てて、前の倍率の位置で比べないようにする
    await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }, 8000);
    const got = [];
    for (const shift of SHIFTS) {
      await ev(`(document.querySelector('.m-page') || document.getElementById('root')).style.marginTop = '${shift}px'`);
      await sleep(150);
      const items = await ev(`(${collect})()`);
      const { data } = await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }, 8000);
      if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); writeFileSync(join(SHOTS, `${v.name}_${scale}_${shift}.png`), Buffer.from(data, 'base64')); }
      got.push(...(await ev(`(${measure})(${JSON.stringify(data)}, ${JSON.stringify(items)}, ${scale})`)));
    }
    log(`  倍率 ${scale} を測った（${got.length}）`);
    const groups = new Map();
    for (const g of got) { if (!groups.has(g.key)) groups.set(g.key, []); groups.get(g.key).push(g); }
    const list = [...groups.entries()].map(([k, a]) => { const w = a.reduce((p, q) => (Math.abs(q.diff) > Math.abs(p.diff) ? q : p)); return { k, avg: a.reduce((t, q) => t + q.diff, 0) / a.length, n: a.length, over: a.filter(q => Math.abs(q.diff) >= MAX).length, w }; });
    list.sort((p, q) => Math.abs(q.w.diff) - Math.abs(p.w.diff));
    const ng = list.filter(x => x.over > 0 || Math.abs(x.avg) >= AVG);
    ngCount += ng.length;
    lines.push(`\n■ ${v.name}（倍率 ${scale}）: ${got.length} 組を測定・ずれ ${ng.length} 種類`);
    for (const x of SHOW_ALL ? list : ng) lines.push(`  ${x.w.diff > 0 ? '字が下' : '字が上'} ${Math.abs(x.w.diff).toFixed(2)}px  ${x.over}/${x.n}  「${x.w.text}」  ${x.k}  平均${x.avg.toFixed(2)}  @${Math.round(x.w.x)},${Math.round(x.w.y)}`);
    if (!got.length) { failed = true; lines.push('  測れた組がありません（画面が開けていない可能性）'); }
  }
  ws.close();
  return { text: lines.join('\n'), ngCount, failed };
};

const views = VIEWS.filter(v => !ONLY || v.name.includes(ONLY));
const results = [];
let next = 0;
await Promise.all(Array.from({ length: Math.min(2, views.length) }, async () => {
  while (next < views.length) {
    const i = next++;
    results[i] = await checkView(views[i]).catch(e => { log(`${views[i].name} をやり直す: ${e.message}`); return checkView(views[i]).catch(e2 => ({ text: `\n■ ${views[i].name}: 測れませんでした（${e2.message}）`, ngCount: 0, failed: true })); });
    console.log(results[i].text);
  }
}));
const bad = results.reduce((n, r) => n + r.ngCount, 0);
const failed = results.filter(r => r.failed).length;
if (failed) console.log(`\n${failed} 画面は測れていません（--only で 1 画面ずつやり直してください）`);
if (bad || !failed) console.log(bad ? `\nアイコンと字がずれている部品が ${bad} 種類あります（平均 ${AVG}px 以上、または最大 ${MAX}px 以上）` : '\nアイコンと字のずれはありません');
// 閉じた Chrome とのつながりが残ると終わらず、制限時間まで待ってしまうので、ここで終える
process.exit(bad || failed ? 1 : 0);
