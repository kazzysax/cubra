import type { ReactNode } from 'react';
import { art } from './files';

/** Engraved plates in public/art, drawn by scripts/engrave (original 3D scenes, cut as lines like a banknote). */
export type PlateName = 'globe' | 'lock' | 'unlock' | 'key' | 'envelope' | 'urns' | 'scales' | 'coin' | 'eye';

/**
 * An engraving and its sealed twin (the same plate, scrambled). At rest it is sealed; on hover or focus of the nearest
 * link, article or .fx-host it breaks up once and comes out sharp. On touch it does so once it scrolls into view.
 */
export function Plate({ name, w, h, eager }: { name: PlateName; w: number; h: number; eager?: boolean }) {
  const load = eager ? 'eager' : 'lazy';
  return (
    <span className="fx-plate">
      <img src={art(`${name}.webp`)} alt="" width={w} height={h} loading={load} decoding="async" />
      <img className="sl" src={art(`${name}-sealed.webp`)} alt="" width={w} height={h} loading={load} decoding="async" />
    </span>
  );
}

/** A ruled caption beside a plate: a small label, a medium line, and optionally a sentence. */
export function Caption({ k, v, children, className, head }: { k: string; v: string; children?: ReactNode; className?: string; head?: boolean }) {
  const V = head ? 'h3' : 'p';
  return (
    <div className={className ? `s-capt ${className}` : 's-capt'}>
      <p className="s-capt-k">{k}</p>
      <V className="s-capt-v">{v}</V>
      {children && <p className="s-capt-b">{children}</p>}
    </div>
  );
}

/* The brand's stepped blocks as an edge: how a Frost sheet starts and ends. Heights are in block units. */
const STEPS = [1, 2, 2, 3, 2, 1, 1, 0, 1, 2, 3, 3, 4, 3, 2, 2, 1, 2, 3, 2, 1, 1, 2, 1];
const EDGE = `M0 4${STEPS.map((s, i) => `V${4 - s}H${i + 1}`).join('')}V4Z`;
const FOOT = `M0 0${[...STEPS].reverse().map((s, i) => `V${s}H${i + 1}`).join('')}V0Z`;

export function StepEdge({ foot }: { foot?: boolean }) {
  return (
    <svg className={foot ? 's-edge below' : 's-edge'} viewBox="0 0 24 4" preserveAspectRatio="none" shapeRendering="crispEdges" aria-hidden="true">
      <path d={foot ? FOOT : EDGE} fill="currentColor" />
    </svg>
  );
}
