import { useId } from 'react';

type Props = {
  size?: number;
  className?: string;
};

/**
 * Waypoint のロゴ。点線の道筋（経由地を順に回る）が、目的地のピンにたどり着く形。
 * 色はヘッダーの見出しと同じ藍→紫のグラデーション。ピンの穴は透過なので、明るい・暗いどちらの背景でも使える。
 * public/favicon.svg も同じ図形。
 */
export function WaypointLogo({ size = 24, className }: Props) {
  const gradientId = `wp-grad-${useId().replace(/:/g, '')}`;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      role="img"
      aria-label="Waypoint"
    >
      <defs>
        <linearGradient id={gradientId} x1="4" y1="28" x2="28" y2="4" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#d946ef" />
        </linearGradient>
      </defs>
      {/* 経由地を結ぶ点線の道筋 */}
      <path
        d="M6 26.5C10 26.5 9 20.5 13.5 20.5S18 23.5 21.6 21.4"
        stroke={`url(#${gradientId})`}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray="0.1 3.6"
      />
      {/* 出発点と途中の経由地 */}
      <circle cx="6" cy="26.5" r="2.4" fill={`url(#${gradientId})`} />
      <circle cx="13.5" cy="20.5" r="1.9" fill={`url(#${gradientId})`} />
      {/* 目的地のピン（穴は透過） */}
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M22.5 2.5a7 7 0 0 0-7 7c0 5.3 7 11.5 7 11.5s7-6.2 7-11.5a7 7 0 0 0-7-7Zm0 4.3a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4Z"
        fill={`url(#${gradientId})`}
      />
    </svg>
  );
}
