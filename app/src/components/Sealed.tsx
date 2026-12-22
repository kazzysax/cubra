/**
 * Sealed values. A sealed value is always a fixed row of ice dots (the length never hints at the size),
 * with a slow shimmer. When the owner decrypts it, it resolves left to right in 600 ms, digit by digit.
 * The reveal only ever runs on request, never on a timer. Reduced motion: the value simply appears.
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { Hex } from 'viem';
import { reducedMotion } from '../lib/field';
import { formatAmount } from '../lib/format';
import { valueOf } from '../data/hooks';
import { useRevealed } from '../data/session';

const GLYPHS = '▚▞▖▗▘▝◆◇⋄∙';
const DOTS = '••••••••';

let shimmerSeq = 0;

/** The ice dot row. Each instance gets its own shimmer phase so sealed values never blink in unison. */
export function Dots({ size, count = 6, label = 'Sealed' }: { size?: 'big' | 'mid'; count?: number; label?: string }) {
  const [delay] = useState(() => `${(-(shimmerSeq++ * 0.73) % 6).toFixed(2)}s`);
  return (
    <span className={size ? `dots ${size}` : 'dots'} style={{ ['--sd' as string]: delay }} role="img" aria-label={label}>
      {DOTS.slice(0, count)}
    </span>
  );
}

/** Unopened characters: digits cycle as random tabular digits (same width, no layout shift), letters use the
 * kit's glyphs, separators stay put. */
const scrambled = (t: string) =>
  [...t]
    .map((c) => (/[0-9]/.test(c) ? String((Math.random() * 10) | 0) : /[A-Za-z]/.test(c) ? GLYPHS[(Math.random() * GLYPHS.length) | 0] : c))
    .join('');

/** Animate text in, left to right, over 600 ms, when `animate` is set. */
function useScramble(text: string, animate: boolean): ReactNode {
  const [frame, setFrame] = useState<{ done: string; tail: string } | null>(() =>
    animate && !reducedMotion() ? { done: '', tail: scrambled(text) } : null,
  );
  useEffect(() => {
    if (!animate || reducedMotion()) return;
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 600);
      const n = Math.floor((1 - Math.pow(1 - k, 2)) * text.length);
      if (k < 1) {
        setFrame({ done: text.slice(0, n), tail: scrambled(text.slice(n)) });
        raf = requestAnimationFrame(step);
      } else setFrame(null);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [text, animate]);
  if (!frame) return text;
  return (
    <>
      <span className="revealed">{frame.done}</span>
      <span className="scr" aria-hidden="true">
        {frame.tail}
      </span>
    </>
  );
}

/** A clear value; with `animate`, it resolves in with the reveal (use only right after a decrypt request). */
export function RevealText({ text, animate, className }: { text: string; animate: boolean; className?: string }) {
  const out = useScramble(text, animate);
  return (
    <span className={className ? `revealed ${className}` : 'revealed'} aria-label={text}>
      {out}
    </span>
  );
}

/**
 * A sealed amount: dots until the owner reveals it, then the number.
 * `handle` is the encrypted value's handle; the clear value comes only from this browser's own decryption.
 */
export function SealedAmount({
  handle,
  size,
  unit,
  className,
  sealedLabel,
}: {
  handle: Hex | undefined;
  size?: 'big' | 'mid';
  unit?: string;
  className?: string;
  sealedLabel?: string;
}) {
  const revealed = useRevealed();
  const v = valueOf(revealed, handle);
  // Animate only a value this component showed sealed first, so it was revealed on request.
  const [seenSealed, setSeenSealed] = useState<Hex | undefined>(v === undefined ? handle : undefined);
  if (v === undefined && handle !== seenSealed) setSeenSealed(handle);
  if (v === undefined) {
    return (
      <span className={className}>
        <Dots size={size} label={sealedLabel ?? 'Sealed. Only you can reveal it.'} />
      </span>
    );
  }
  return (
    <span className={className}>
      <RevealText key={handle} text={formatAmount(v)} animate={handle === seenSealed} />
      {unit && <span className="unit">{unit}</span>}
    </span>
  );
}

/** "● Sealed" / "● Only you": an ice dot plus a word, never the dot alone. */
export function SealedTag({ children = 'Sealed', title }: { children?: ReactNode; title?: string }) {
  return (
    <span className="sealed" title={title}>
      <span className="dot" aria-hidden="true" />
      {children}
    </span>
  );
}

/** "○ Everyone" / "○ Nobody": a ring for things that are not the user's sealed values. */
export function WhoTag({ children, all }: { children: ReactNode; all?: boolean }) {
  return (
    <span className={all ? 'who all' : 'who'}>
      <span className="ring" aria-hidden="true" />
      {children}
    </span>
  );
}

/** The "The public sees" box every sealing form shows under it. */
export function PublicSees({ rows, note }: { rows: { k: string; v: ReactNode }[]; note?: ReactNode }) {
  const id = useId();
  return (
    <div className="pubsees" role="group" aria-labelledby={id}>
      <span id={id} className="t-label" style={{ fontSize: 12 }}>
        The public sees
      </span>
      {rows.map((r) => (
        <div className="l" key={r.k}>
          <span>{r.k}</span>
          <span className="v">{r.v}</span>
        </div>
      ))}
      {note && <span>{note}</span>}
    </div>
  );
}

/**
 * The seal: the moment encryption starts, the typed amount turns into ice dots, right to left, in 600 ms.
 * It shows the encryption happening where it happens: in this browser.
 */
/** The seal animation's length (QUALITY_BAR 8.4) plus a frame: the sealing view stays up at least this long. */
export const SEAL_HOLD_MS = 650;

export function SealingText({ text, size = 'mid' }: { text: string; size?: 'big' | 'mid' | 'sm' }) {
  // QUALITY_BAR 8.4 (v1.1): the typed characters stay as typed on the left; from the right end each one becomes
  // one ice dot in its place, so the width never changes and no digit appears that the user didn't type.
  const [n, setN] = useState<number | null>(() => (reducedMotion() ? null : text.length));
  useEffect(() => {
    if (reducedMotion()) return;
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      // The first frame's timestamp can be a little earlier than t0: clamp, or the count would exceed the text.
      const k = Math.min(1, Math.max(0, (t - t0) / 600));
      if (k < 1) {
        setN(Math.ceil((1 - k) * text.length));
        raf = requestAnimationFrame(step);
      } else setN(null);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  if (n !== null)
    return (
      <span className={size === 'sm' ? 'sealing sm num' : 'sealing num'} aria-hidden="true">
        <span className="kept">{text.slice(0, n)}</span>
        <span className="scr">{'\u2022'.repeat(Math.max(0, text.length - n))}</span>
      </span>
    );
  return <Dots size={size === 'sm' ? undefined : size} label="Sealed in this browser" />;
}
