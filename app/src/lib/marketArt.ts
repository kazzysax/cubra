import { categoryIcon } from '../components/icons';
import type { Market } from '../data/types';

/**
 * Only an image shipped with the app (app/public/markets/<file>) is ever shown: never a third-party URL, because loading
 * an image from a market source's CDN would tell that host which markets each user looks at. Imported markets carry their
 * source's picture as a local copy (src-*.webp, made by scripts/engrave/pictures.py; founder request, 25 Dec 2026; the
 * right to use them in public is still to be confirmed, see docs/DESIGN_V2.md). Without one, Cubra's category art is used.
 * Markets read from the chain carry no image, so they all get category art; no src-* files are shipped today.
 */
const LOCAL_LOGO = /^\/markets\/[a-z0-9][a-z0-9._-]*\.(png|webp|svg|jpe?g|avif)$/i;

export function marketLogoSrc(image: string | undefined): string | undefined {
  return image && LOCAL_LOGO.test(image) ? `${import.meta.env.BASE_URL}${image.slice(1)}` : undefined;
}

export type ArtFields = Pick<Market, 'category' | 'image'> & Partial<Pick<Market, 'id'>>;

/** A small stable hash of the market id, so neighbouring cards of one category get different variants. */
function variant(id: bigint | undefined): number {
  let h = 2166136261;
  for (const c of String(id ?? 0n)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) % 3;
}

/** A card header: the market's own local picture, else category art; with the sealed twin when there is one. */
export function marketArtSrc(m: ArtFields, v?: number): { src: string; sealed?: string } {
  const own = marketLogoSrc(m.image);
  if (own) return { src: own, sealed: /\/src-[^/]+\.webp$/.test(own) ? own.replace(/\.webp$/, '-sealed.webp') : undefined };
  const base = `${import.meta.env.BASE_URL}markets/art-${categoryIcon(m.category)}-${v ?? variant(m.id)}`;
  return { src: `${base}.webp`, sealed: `${base}-sealed.webp` };
}

/**
 * Art variants for a list in display order: cards of one category cycle through the three compositions, so nearby
 * cards never share one (CRITIQUE-02 S5).
 */
export function artVariants(list: readonly ArtFields[]): Map<string, number> {
  const seen = new Map<string, number>();
  const out = new Map<string, number>();
  for (const m of list) {
    const k = categoryIcon(m.category);
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    out.set(String(m.id), n % 3);
  }
  return out;
}
