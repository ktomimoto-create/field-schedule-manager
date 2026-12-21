import React from 'react';

/**
 * 「人ごとにまとめて表示」のアイコン。表の見た目そのまま（左に人の枠、右に予定の行が並ぶ）。
 * lucide と同じ線の太さ・角の丸さで描く（size は 16 / 12 など lucide と同じに使う）
 * - 2026-12-21 上田さん「アイコンもっとわかりやすいものにして」
 */
export const PersonBlockIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="2" y="3" width="8" height="18" rx="2" />
    <circle cx="6" cy="9" r="2" />
    <path d="M3.8 15.5c.5-1.5 1.3-2.3 2.2-2.3s1.7.8 2.2 2.3" />
    <path d="M14 6h8" />
    <path d="M14 12h8" />
    <path d="M14 18h8" />
  </svg>
);
