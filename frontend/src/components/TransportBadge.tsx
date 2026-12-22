import React from 'react';
import { Bike, Car, TrainFront } from 'lucide-react';
import type { DayTransport } from '../utils/vehicleDay';

/**
 * 移動のバッジ（表の「移動」と同じ見た目。色は GridView.css の .auto-transport）。
 * 手で入れた移動は灰色の札、Fun-navi から決めたものは車＝青・バイク＝青緑・電車＝灰とアイコン。
 */
export const TransportBadge: React.FC<{ transport: DayTransport & { manual?: boolean }; className?: string }> = ({ transport: t, className }) => {
  if (t.manual) {
    return <span className={`auto-transport is-manual${className ? ` ${className}` : ''}`} title={t.title}>{t.label}</span>;
  }
  const Icon = t.kind === 'car' ? Car : t.kind === 'bike' ? Bike : TrainFront;
  return (
    <span className={`auto-transport is-${t.kind}${className ? ` ${className}` : ''}`} title={t.fixed ? t.title : `${t.title}（Fun-navi から自動）`}>
      <Icon size={12} aria-hidden />
      {t.label}
    </span>
  );
};
