// 委託の会社名を表で短く出すための、カタカナの半角化（表示だけ。データ・検索・Excel は全角のまま）

// 半角カナ → 全角カナは NFKC で決まるので、その逆引きを作る（濁点・半濁点は別に足す）
const HALF_OF = new Map<string, string>();
for (let c = 0xff66; c <= 0xff9d; c++) {
  const half = String.fromCharCode(c);
  HALF_OF.set(half.normalize('NFKC'), half);
}
HALF_OF.set('\u3099', 'ﾞ');
HALF_OF.set('\u309a', 'ﾟ');

/** カタカナ（長音を含む）だけを半角にする。漢字・ひらがな・英数字はそのまま（「アンドアンビエンス堀江」→「ｱﾝﾄﾞｱﾝﾋﾞｴﾝｽ堀江」） */
export const toHalfKana = (s: string): string =>
  s.replace(/[ァ-ヴー]/g, ch => {
    const parts = [...ch.normalize('NFD')].map(p => HALF_OF.get(p));
    return parts.every(p => p !== undefined) ? parts.join('') : ch;
  });

/**
 * 名簿に無い名前（委託の会社名）を表に出すときの形。6 文字以上のときだけカタカナを半角にする。
 * 短い名前（「トーヨー」「ソシオ」）は半角にしても行の高さは変わらず、読みにくくなるだけなので全角のまま
 */
export const companyLabel = (name: string): string => ([...name].length >= 6 ? toHalfKana(name) : name);

/** 文字の幅（全角 1 文字 = 1）。半角カナは半分に数える。列に入るよう文字の大きさを決めるときに使う */
export const textEm = (s: string): number =>
  [...s].reduce((n, ch) => n + (ch >= '\uff61' && ch <= '\uff9f' ? 0.5 : 1), 0);
