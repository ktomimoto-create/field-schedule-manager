import { cleanMetadata } from '../types';

/** 「号機 物件名」の 1 行（メールや Teams にそのまま貼る形）。片方が空ならあるほうだけ */
export const unitAndPropertyText = (unit: string | null | undefined, property: string | null | undefined): string =>
  [cleanMetadata(unit ?? ''), cleanMetadata(property ?? '')]
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');

/** コピーしたあとの知らせ */
export const copyDoneMessage = (text: string, ok: boolean): string =>
  ok ? `コピーしました: ${text}` : 'コピーできませんでした。もう一度押してください';
