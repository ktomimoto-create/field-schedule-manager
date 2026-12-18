/**
 * 予定表（表）のコピー・貼り付けで使う文字の作り方。
 *
 * - 2 マス以上のコピーは、スプレッドシートに貼れるように TSV（改行やタブを含むセルは "..." で囲む）
 * - 1 マスだけのコピーは、メールや Teams にそのまま貼れるように中身をそのまま（"..." で囲まない）
 * - 1 マスだけコピーした文字を表へ貼り戻したときは、改行があっても 1 マスとして扱う
 */

/** TSV の 1 セル分（改行・タブ・" を含むときは "..." で囲む） */
export const formatTsvCell = (val: unknown): string => {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes('\t') || str.includes('\n') || str.includes('\r') || str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

/** 選んだマスの値（行 × 列）をクリップボードに入れる文字にする */
export const toClipboardText = (values: unknown[][]): string => {
  if (values.length === 1 && values[0].length === 1) {
    const v = values[0][0];
    return v === null || v === undefined ? '' : String(v);
  }
  return values.map(row => row.map(formatTsvCell).join('\t')).join('\n');
};

/** TSV を行 × 列に分ける（"..." の中の改行・タブはセルの中身として扱う） */
export const parseTSV = (text: string): string[][] => {
  const result: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === '\t') {
        row.push(field);
        field = '';
      } else if (char === '\r') {
        if (nextChar === '\n') i++;
        row.push(field);
        result.push(row);
        row = [];
        field = '';
      } else if (char === '\n') {
        row.push(field);
        result.push(row);
        row = [];
        field = '';
      } else {
        field += char;
      }
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field);
    result.push(row);
  }

  return result
    .map(r => r.map(cell => cell.trim()))
    .filter(r => r.some(cell => cell !== ''));
};

/**
 * 貼り付けた文字を行 × 列にする。
 * 直前にこの表で 1 マスだけコピーした文字（lastSingleCopy）と同じなら、改行があっても 1 マスにする。
 */
export const parsePastedText = (text: string, lastSingleCopy: string | null): string[][] => {
  if (lastSingleCopy !== null && text === lastSingleCopy) {
    const v = text.trim();
    return v === '' ? [] : [[v]];
  }
  return parseTSV(text);
};
