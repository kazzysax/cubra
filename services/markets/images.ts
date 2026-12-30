// Downloads a market picture once into markets/images/ (never into app/). Checks: https, the source's upload host
// only, image content type (jpeg/png/webp), at most 2 MB. Identical URLs share one file (named by a hash of the URL).
import { createHash } from 'node:crypto';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const IMAGES_DIR = join(dirname(fileURLToPath(import.meta.url)), 'images');
export const IMAGE_HOST = 'polymarket-upload.s3.us-east-2.amazonaws.com';
export const MAX_IMAGE_BYTES = 2_000_000;
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export interface ImageResult {
  file?: string; // relative to services/, e.g. markets/images/ab12cd34ef56.jpg
  bytes?: number;
  skipped?: string; // reason
}

const exists = (p: string) => stat(p).then((s) => s.size, () => 0);

export async function downloadImageByUrl(url: string): Promise<ImageResult> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { skipped: 'bad-url' };
  }
  if (u.protocol !== 'https:' || u.hostname !== IMAGE_HOST) return { skipped: `host-not-allowed:${u.hostname}` };
  const base = createHash('sha1').update(url).digest('hex').slice(0, 12);
  for (const ext of ['jpg', 'png', 'webp']) {
    const size = await exists(join(IMAGES_DIR, `${base}.${ext}`));
    if (size) return { file: `markets/images/${base}.${ext}`, bytes: size };
  }
  const res = await fetch(url, { headers: { 'user-agent': 'market-importer/0.4' } });
  const ext = EXT[(res.headers.get('content-type') ?? '').split(';')[0]];
  if (!res.ok || !ext) return { skipped: `http-${res.status}-or-not-image` };
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_IMAGE_BYTES) return { skipped: 'over-2MB' };
  await mkdir(IMAGES_DIR, { recursive: true });
  await writeFile(join(IMAGES_DIR, `${base}.${ext}`), buf);
  return { file: `markets/images/${base}.${ext}`, bytes: buf.length };
}
