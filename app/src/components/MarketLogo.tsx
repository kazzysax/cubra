import { useState, type CSSProperties } from 'react';
import { Icon } from './Icon';
import { categoryIcon } from './icons';
import { marketLogoSrc, type ArtFields } from '../lib/marketArt';

/**
 * A market's logo: its local image if it has one, else a category icon tile. Square, rounded, decorative (the
 * category and question are always written next to it).
 */
export function MarketLogo({ m, size = 46 }: { m: ArtFields; size?: number }) {
  const src = marketLogoSrc(m.image);
  const [broken, setBroken] = useState(false);
  const style = { '--lg': `${size}px` } as CSSProperties;
  if (src && !broken) {
    return (
      <span className="mlogo img" style={style} aria-hidden="true">
        <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(true)} />
      </span>
    );
  }
  return (
    <span className="mlogo" style={style} title={m.category} aria-hidden="true">
      <Icon name={categoryIcon(m.category)} />
    </span>
  );
}
