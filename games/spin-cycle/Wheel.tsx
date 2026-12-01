// The wheel, drawn as SVG: used big on the TV (spinning) and on phones (tap a slot to place a
// wedge). Slot 0 starts at the top; the pointer is at the top. Bigger wedges reach further out.

import { forwardRef } from 'react';
import { WHEEL } from './rules.ts';
import type { WheelSlot } from './types.ts';

const STEP = 360 / WHEEL.slots;
const INK = '#1a0b2e';

function sector(r0: number, r1: number, a0: number, a1: number): string {
  const p = (r: number, a: number) => `${(r * Math.cos((a * Math.PI) / 180)).toFixed(2)} ${(r * Math.sin((a * Math.PI) / 180)).toFixed(2)}`;
  return `M ${p(r0, a0)} L ${p(r1, a0)} A ${r1} ${r1} 0 0 1 ${p(r1, a1)} L ${p(r0, a1)} A ${r0} ${r0} 0 0 0 ${p(r0, a0)} Z`;
}

const SPECIAL = {
  golden: { fill: '#ffd60a', label: '★ ×2' },
  steal: { fill: '#7b2cbf', label: 'STEAL' },
  rotten: { fill: '#6b7f2a', label: 'ROTTEN' },
} as const;

export interface WheelProps {
  slots: WheelSlot[];
  /** Initial rotation in slots (the TV animates it through the ref). */
  pos?: number;
  /** Tap a slot (phones placing wedges). */
  onTap?: (i: number) => void;
  /** Which slots can be tapped (others are dimmed). */
  canTap?: (i: number) => boolean;
  /** Highlight this slot (where it landed). */
  hit?: number | null;
  className?: string;
}

/** `ref` is the rotating group: set its transform to `rotate(${-pos * STEP})` to spin. */
export const Wheel = forwardRef<SVGGElement, WheelProps>(function Wheel({ slots, pos = 0, onTap, canTap, hit = null, className = '' }, ref) {
  return (
    <svg viewBox="-110 -118 220 228" className={`sc-wheel ${className}`}>
      <g ref={ref} transform={`rotate(${-pos * STEP})`}>
        <circle r="100" fill="#2b1a45" stroke={INK} strokeWidth="3" />
        {slots.map((s, i) => {
          const a0 = -90 + i * STEP;
          const a1 = a0 + STEP;
          const special = s.kind !== 'normal' ? SPECIAL[s.kind] : null;
          const reach = s.level ? 62 + s.level * 12.5 : 58;
          const fill = s.owner ? s.owner.color : special && s.kind !== 'golden' ? special.fill : s.kind === 'golden' ? '#5c4a12' : '#3a2a5a';
          const tappable = !!onTap && (canTap?.(i) ?? true);
          const mid = (a0 + a1) / 2;
          const tx = 84 * Math.cos((mid * Math.PI) / 180);
          const ty = 84 * Math.sin((mid * Math.PI) / 180);
          return (
            <g key={i} className={`${tappable ? 'tap' : ''} ${onTap && !tappable ? 'dim' : ''} ${hit === i ? 'hit' : ''}`} onClick={tappable ? () => onTap!(i) : undefined}>
              {/* Full slot (tap target) */}
              <path d={sector(22, 100, a0, a1)} fill="transparent" stroke="rgba(255,255,255,0.08)" strokeWidth="0.8" />
              <path d={sector(22, reach, a0, a1)} fill={fill} stroke={INK} strokeWidth="1.6" />
              {s.kind === 'golden' && <path d={sector(reach - 4, reach, a0, a1)} fill="#ffd60a" />}
              <text x={tx} y={ty} transform={`rotate(${mid + 90} ${tx} ${ty})`} textAnchor="middle" dominantBaseline="middle" className="sc-slot-label">
                {special && !s.owner ? special.label : s.value ? s.value : ''}
              </text>
            </g>
          );
        })}
        <circle r="22" fill="#ffd60a" stroke={INK} strokeWidth="3" />
        <text textAnchor="middle" dominantBaseline="middle" fontSize="16">
          🐔
        </text>
      </g>
      {/* Pointer at the top. */}
      <path d="M -9 -116 L 9 -116 L 0 -98 Z" fill="#ff4d6d" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
});

export const SLOT_DEG = STEP;
