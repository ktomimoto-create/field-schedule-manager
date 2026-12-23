import type { PresenceState } from '../../utils/presenceState';
import './PresenceDot.css';

/** オンライン（緑）・退席中（琥珀）・オフライン（灰色）の丸。どの画面でも同じ色にする */
export const PresenceDot = ({ state, className }: { state: PresenceState; className?: string }) => (
  <span className={`presence-dot is-${state}${className ? ` ${className}` : ''}`} aria-hidden="true" />
);
