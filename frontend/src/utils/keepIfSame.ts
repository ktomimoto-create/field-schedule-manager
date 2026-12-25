/** 中身が同じなら前の物を返す（読み直すたびに、受け取る画面をまるごと描き直さないため） */
export const keepIfSame = <T,>(prev: T, next: T): T => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
