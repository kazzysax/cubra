import { useState, type CSSProperties } from 'react';
import type { Market } from '../data/types';
import { Icon } from './Icon';
import { categoryIcon } from './icons';

/**
 * Only a logo shipped with the app (app/public/markets/<file>) is ever shown: never a third-party URL, because loading
 * an image from a market source's CDN would tell that host which markets each user looks at.
 */
const LOCAL_LOGO = /^\/markets\/[a-z0-9][a-z0-9._-]*\.(png|webp|svg|jpe?g|avif)$/i;

function marketLogoSrc(image: string | undefined): string | undefined {
  return image && LOCAL_LOGO.test(image) ? `${import.meta.env.BASE_URL}${image.slice(1)}` : undefined;
}

/**
 * A market's logo: its local image if it has one, else a category icon tile. Square, rounded, decorative (the
 * category and question are always written next to it).
 */
export function MarketLogo({ m, size = 46 }: { m: Pick<Market, 'category' | 'image'>; size?: number }) {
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
