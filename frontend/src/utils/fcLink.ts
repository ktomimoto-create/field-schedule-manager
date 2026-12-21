/**
 * FC（社内の障害管理システム）の依頼の画面を開く URL。
 * - 社内ネットだけで開ける http のサイト（要ログイン）。一覧の「詳細」から開くのと同じ chk_irai.php?refno=…&sflg=1&lcr=…
 * - lcr は号機を 7 桁にゼロ埋めしたもの（号機が分からなければ 0）
 * - 2026-12-18 上田さん「表で依頼番号を押したらFCに飛ぶようにしたい」
 */
export const FC_ORIGIN = 'http://fcweb.ftsosa';

/** 依頼番号として扱える形（数字 8 桁以上）なら FC の依頼の画面の URL、そうでなければ null */
export const fcRequestUrl = (requestNumber: string | null | undefined, unitNumber?: string | null): string | null => {
  const refno = (requestNumber || '').trim();
  if (!/^\d{8,}$/.test(refno)) return null;
  const unit = (unitNumber || '').trim();
  const lcr = /^\d{1,7}$/.test(unit) ? unit.padStart(7, '0') : '0';
  return `${FC_ORIGIN}/fc/main/chk_irai.php?refno=${refno}&sflg=1&lcr=${lcr}`;
};

/**
 * FC の物件情報（依頼物件検索＆一覧）の画面を開く URL。号機を 8 桁にゼロ埋めした search_lcr.php?lcrno=…（GET で開く）。
 * 号機が「751275～751277」「4270・4273」のように数字の並びなら先頭の号機で開く。数字 1〜8 桁で読めなければ null
 * - 2026-12-21 上田さん「物件名押してその物件のFCに飛ぶようにして」
 */
export const fcPropertyUrl = (unitNumber: string | null | undefined): string | null => {
  const unit = (unitNumber || '').trim();
  if (!/^\d{1,8}(?:[\s～~〜\-－、,，・/]+\d{1,8})*$/.test(unit)) return null;
  const first = unit.match(/\d{1,8}/)![0];
  return `${FC_ORIGIN}/fc/main/search_lcr.php?lcrno=${first.padStart(8, '0')}`;
};
