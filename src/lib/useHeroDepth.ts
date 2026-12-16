import { useEffect, type RefObject } from "react";

interface Layers {
  hero: RefObject<HTMLElement | null>;
  photo: RefObject<HTMLElement | null>;
  dim: RefObject<HTMLElement | null>;
  copy: RefObject<HTMLElement | null>;
  shadow: RefObject<HTMLElement | null>;
}

/**
 * Depth while the Services sheet rises over the pinned hero: the photo shrinks a little,
 * trails the scroll and darkens, the text leaves faster and fades, and the sheet's shadow
 * grows. One requestAnimationFrame per scroll, transform and opacity only, no React renders.
 * With reduced motion only the opacity changes. Does nothing where the hero is not pinned
 * (short screens with motion on), because there the text still has to be read.
 */
export function useHeroDepth({ hero, photo, dim, copy, shadow }: Layers) {
  useEffect(() => {
    const section = hero.current;
    if (!section) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let height = 1;
    let pinned = false;
    let last = -1;

    const style = (ref: RefObject<HTMLElement | null>, opacity: string, transform: string) => {
      if (!ref.current) return;
      ref.current.style.opacity = opacity;
      ref.current.style.transform = transform;
    };

    const apply = () => {
      frame = 0;
      const scrolled = Math.min(Math.max(window.scrollY, 0), height);
      if (scrolled === last) return;
      last = scrolled;
      const p = scrolled / height;
      const still = reduce.matches;
      if (!still && !pinned) {
        for (const ref of [photo, dim, copy, shadow]) style(ref, "", "");
        return;
      }
      style(photo, "", still ? "" : `translate3d(0, ${-0.2 * scrolled}px, 0) scale(${1 - 0.06 * p})`);
      style(dim, String(0.35 * p), "");
      style(
        copy,
        String(Math.max(0, 1 - p / 0.65)),
        still ? "" : `translate3d(0, ${-0.45 * scrolled}px, 0)`,
      );
      style(shadow, String(Math.min(1, p * 1.6)), "");
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const measure = () => {
      height = section.offsetHeight || 1;
      pinned = getComputedStyle(section).position === "sticky";
      last = -1;
      onScroll();
    };

    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(section);
    reduce.addEventListener("change", measure);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      resize.disconnect();
      reduce.removeEventListener("change", measure);
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [hero, photo, dim, copy, shadow]);
}
