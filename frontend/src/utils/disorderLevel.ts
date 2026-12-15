// 障害区分と level（難易度 A〜E）。
// 区分は日報末尾の「障害区分定義」（2026-07-23 版）の 22 区分。区分ごとの level は定義表の値で、予定の level の初期値になる。
// 出典: fc-ops lib/assign.py の CATEGORY_LEVEL（日報の定義表を写したもの）。設計: docs/disorder-level-design.md
// 予定ごとに人が level を直したいときは level 2（列 level_3）に入れる。level 2 が入っていれば、そちらを正とする。

export type DisorderLevel = 'A' | 'B' | 'C' | 'D' | 'E';

export const LEVELS: DisorderLevel[] = ['A', 'B', 'C', 'D', 'E'];

/** 障害区分 → level。並びは level 順（プルダウンの並び） */
export const DISORDER_CATEGORIES: { name: string; level: DisorderLevel }[] = [
  { name: 'F-ics関連', level: 'A' },
  { name: 'F-ace関連', level: 'A' },
  { name: '停止関連', level: 'B' },
  { name: 'HA通信', level: 'B' },
  { name: '非接触通信', level: 'B' },
  { name: 'F-charge関連', level: 'B' },
  { name: '電話・Modem関連', level: 'C' },
  { name: 'リンク、閉じ込め', level: 'C' },
  { name: '複数ボックスログ異常', level: 'C' },
  { name: 'メールポスト関連', level: 'C' },
  { name: 'デバイス（LCD\u3000CR\u3000Printer Stanp LED Camera 10key button）', level: 'D' },
  { name: '扉関連', level: 'D' },
  { name: 'F-rents関連', level: 'D' },
  { name: 'PG', level: 'D' },
  { name: '音声不具合', level: 'D' },
  { name: '設定変更', level: 'D' },
  { name: 'AED関連', level: 'D' },
  { name: '点検、清掃', level: 'E' },
  { name: '荷物手渡し、引き上げ', level: 'E' },
  { name: '貼り紙、シール貼り（剥がし）', level: 'E' },
  { name: 'シェアリングBOX関連', level: 'E' },
  { name: 'プリンター用紙交換', level: 'E' },
];

/** 全角・半角の空白を除く（定義表の区分名に全角の空白があり、半角で書かれたものと割れないように） */
const norm = (s: string) => s.replace(/[\s\u3000]+/g, '');

const BY_NORM = new Map(DISORDER_CATEGORIES.map(c => [norm(c.name), c]));

/** 定義表の区分に当たれば、その表記に揃えて返す。当たらなければ null */
export function findDisorderCategory(name: string | null | undefined) {
  if (!name) return null;
  return BY_NORM.get(norm(name)) ?? null;
}

/** 区分から引いた level（定義表にない区分・空なら null） */
export function levelOfDisorder(name: string | null | undefined): DisorderLevel | null {
  return findDisorderCategory(name)?.level ?? null;
}

/** 正とする level: level 2（level_3）が入っていればそれ、なければ level */
export function effectiveLevel(s: { level?: string | null; level_3?: string | null }): string | null {
  return (s.level_3 || '').trim() || (s.level || '').trim() || null;
}
