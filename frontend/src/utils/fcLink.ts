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
