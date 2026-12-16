import { useEffect, type RefObject } from "react";

const STAGGER_MS = 60;

/**
 * Fade-and-rise for [data-reveal] elements inside `root` as they scroll into view.
 * Only elements still below the screen are hidden, so nothing flashes and the page
 * reads normally without JavaScript. Elements arriving
 * together follow each other 60ms apart. The motion lives in styles.css, which only fades
 * under reduced motion.
 */
export function useReveal(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        let order = 0;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).style.animationDelay = `${order++ * STAGGER_MS}ms`;
          entry.target.classList.add("reveal-in");
          entry.target.classList.remove("reveal-pending");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    node.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => {
      if (el.getBoundingClientRect().top < window.innerHeight) return;
      el.classList.add("reveal-pending");
      observer.observe(el);
    });
    return () => observer.disconnect();
  }, [root]);
}
