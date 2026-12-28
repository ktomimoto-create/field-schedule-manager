// 物件名の比べ方: 全角半角・空白・括弧・記号・丸数字の違いは無視する
const normName = (v: string) =>
  v.normalize('NFKC').replace(/[\s・()［］[\]【】「」〈〉<>\-－ー‐_.,、。]/g, '').replace(/[①-⑳]/g, '').toLowerCase();

/** 予定の物件名と物件マスタの物件名が、同じ物件と言えるか（どちらかが空なら確かめようがないので同じとみなす）。
 *  片方がもう片方を含むか、3 文字続く部分が 1 つでも共通なら同じとみなす */
export const isSamePropertyName = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const x = normName(a || '');
  const y = normName(b || '');
  if (!x || !y) return true;
  if (x.includes(y) || y.includes(x)) return true;
  for (let i = 0; i + 3 <= x.length; i++) if (y.includes(x.slice(i, i + 3))) return true;
  return false;
};
