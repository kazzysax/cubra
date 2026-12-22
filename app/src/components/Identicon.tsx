import { hash } from '../lib/field';

const TONES = ['#18213C', '#2A3860', '#4A5878', '#8792AE', '#C4CCDE'];

/** 3x3 stepped tiles in greys only, from the address. Decorative: the address is always shown as text too. */
export function Identicon({ address, size }: { address: string; size?: number }) {
  let h = hash(address.toLowerCase());
  const tiles: string[] = [];
  for (let i = 0; i < 9; i++) {
    tiles.push(TONES[h % 5]);
    h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0;
  }
  return (
    <span className="idn" aria-hidden="true" style={size ? { width: size, height: size } : undefined}>
      {tiles.map((c, i) => (
        <i key={i} style={{ background: c }} />
      ))}
    </span>
  );
}
