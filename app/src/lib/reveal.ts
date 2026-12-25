import { useEffect, type RefObject } from 'react';

/**
 * Blur-to-sharp reveal: marks each `.fx-reveal` inside `root` with "in" once it comes near the viewport (fx.css does
 * the rest). The hidden starting state only applies under `.js-reveal`, which this hook sets, so without JS, or under
 * reduced motion, everything is simply shown. The positive bottom margin starts a reveal before the element scrolls in,
 * so nothing sits blank while scrolling (CRITIQUE-02 m4). Only the elements present when it runs are hidden first
 * ("pending"), so cards that appear later (a filter change, "Show more") are simply shown; they still get "in", which opens their sealed plate on touch. Elements that leave the viewport get "fx-off", which pauses
 * their shimmer (m7).
 */
export function useReveal(root: RefObject<HTMLElement | null>, deps: unknown[] = []) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const items = [...el.querySelectorAll<HTMLElement>('.fx-reveal')];
    if (!items.length) return;
    if (typeof IntersectionObserver === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      items.forEach((i) => i.classList.add('in'));
      return;
    }
    el.classList.add('js-reveal');
    items.forEach((i) => i.classList.add('pending'));
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) e.target.classList.add('in');
          e.target.classList.toggle('fx-off', !e.isIntersecting);
        }
      },
      { rootMargin: '0px 0px 20% 0px', threshold: 0 },
    );
    items.forEach((i) => io.observe(i));
    const added = new MutationObserver((ms) => {
      for (const m of ms)
        for (const n of m.addedNodes)
          if (n instanceof HTMLElement) [n, ...n.querySelectorAll<HTMLElement>('.fx-reveal')].forEach((x) => x.classList.contains('fx-reveal') && io.observe(x));
    });
    added.observe(el, { childList: true, subtree: true });
    return () => {
      added.disconnect();
      io.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
