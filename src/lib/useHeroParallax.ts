import { useEffect, type RefObject } from "react";

interface Layer {
  ref: RefObject<HTMLElement | null>;
  /** Fraction of the scroll distance the layer travels. Negative moves it up. */
  rate: number;
  /** Largest distance in px the layer may travel. */
  cap: number;
}

/** Phones (either way round) get the fades only. */
const SMALL_QUERY = "(max-width: 767px), (max-height: 500px)";

function lowPower() {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return (memory !== undefined && memory <= 2) || navigator.hardwareConcurrency <= 2;
}

/**
 * Light scroll parallax for a hero. Writes translate3d straight to the layers' styles from
 * one requestAnimationFrame loop, so React never re-renders on scroll. The scroll listener
 * and will-change only exist while the hero is on screen, and nothing runs when the user
 * prefers reduced motion.
 */
export function useHeroParallax(hero: RefObject<HTMLElement | null>, layers: Layer[]) {
  useEffect(() => {
    const section = hero.current;
    if (!section) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const small = window.matchMedia(SMALL_QUERY);
    let frame = 0;
    let running = false;
    let observer: IntersectionObserver | null = null;

    const apply = () => {
      frame = 0;
      // window.scrollY, because a sticky hero's own position stops changing
      const scrolled = Math.max(0, window.scrollY);
      for (const { ref, rate, cap } of layers) {
        const el = ref.current;
        if (!el) continue;
        const distance = Math.min(Math.abs(rate) * scrolled, cap);
        el.style.transform = `translate3d(0, ${Math.sign(rate) * distance}px, 0)`;
      }
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };

    const run = () => {
      if (running) return;
      running = true;
      for (const { ref } of layers) if (ref.current) ref.current.style.willChange = "transform";
      window.addEventListener("scroll", onScroll, { passive: true });
      onScroll();
    };

    const pause = () => {
      if (!running) return;
      running = false;
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      for (const { ref } of layers) if (ref.current) ref.current.style.willChange = "";
    };

    const reset = () => {
      for (const { ref } of layers) if (ref.current) ref.current.style.transform = "";
    };

    const start = () => {
      if (reduceMotion.matches || small.matches || lowPower()) return;
      observer = new IntersectionObserver(([entry]) => (entry.isIntersecting ? run() : pause()));
      observer.observe(section);
    };

    const stop = () => {
      observer?.disconnect();
      observer = null;
      pause();
    };

    const onMotionPreferenceChange = () => {
      stop();
      reset();
      start();
    };

    start();
    reduceMotion.addEventListener("change", onMotionPreferenceChange);
    small.addEventListener("change", onMotionPreferenceChange);

    return () => {
      reduceMotion.removeEventListener("change", onMotionPreferenceChange);
      small.removeEventListener("change", onMotionPreferenceChange);
      stop();
    };
    // The layer list is a stable literal at the call site; the refs are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hero]);
}
