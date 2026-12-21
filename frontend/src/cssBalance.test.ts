/// <reference types="node" />
// CSS の波かっこがそろっているかを確かめる。
// 2026-12-21: GridView.css のスマホ用 @media (max-width: 768px) が閉じておらず、ビルドで 1 つにまとめた CSS の後ろ 6 割
// （地図・動態マップ・FE画面・アルコールチェックなど）が PC の画面で効かなくなった。vite build は通ってしまうので、ここで止める。
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// import.meta.glob の ?raw は Vitest が CSS を処理したあとの中身を返すことがあるので、ファイルをそのまま読む
const root = join(process.cwd(), 'src');
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.css') ? [join(dir, e.name)] : []));
const files: Record<string, string> = Object.fromEntries(walk(root).map((p) => [relative(root, p).replace(/\\/g, '/'), readFileSync(p, 'utf8')]));

/** コメントと文字列を除いて、最後まで読んだときの深さと、閉じていない { の行を返す */
const depthOf = (css: string): { depth: number; openLines: number[] } => {
  const body = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (m) => ' '.repeat(m.length));
  const open: number[] = [];
  let line = 1;
  let depth = 0;
  for (const ch of body) {
    if (ch === '\n') line++;
    else if (ch === '{') { open.push(line); depth++; }
    else if (ch === '}') { open.pop(); depth--; if (depth < 0) return { depth, openLines: [line] }; }
  }
  return { depth, openLines: open };
};

describe('CSS の波かっこ', () => {
  it('CSS ファイルが 1 つ以上読めている', () => {
    expect(Object.keys(files).length).toBeGreaterThan(0);
  });
  for (const [path, css] of Object.entries(files)) {
    it(`${path} は { と } がそろっている`, () => {
      const r = depthOf(css);
      expect({ path, ...r }).toEqual({ path, depth: 0, openLines: [] });
    });
  }
});
