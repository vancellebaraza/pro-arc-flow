// Eased scrolling for in-page # links, so they glide instead of jumping.

const GAP = 24;

/** Page position of an element, ignoring any transform it is animating with. */
function pageTop(element: HTMLElement) {
  let top = 0;
  for (let el: HTMLElement | null = element; el; el = el.offsetParent as HTMLElement | null) {
    top += el.offsetTop;
  }
  return top;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

let cancel = () => {};

function scrollToTarget(target: HTMLElement | null) {
  cancel();
  // A section can name the element that should land under the header, usually its heading.
  const anchor = target?.querySelector<HTMLElement>("[data-scroll-anchor]") ?? target;
  const header = document.querySelector<HTMLElement>("header.sticky")?.offsetHeight ?? 0;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const to = anchor ? Math.min(Math.max(pageTop(anchor) - header - GAP, 0), max) : 0;
  const from = window.scrollY;
  const done = () => {
    if (!target) return;
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
  };

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    window.scrollTo(0, to);
    done();
    return;
  }

  const duration = Math.min(900, 700 + Math.abs(to - from) / 8);
  const interrupts = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  let frame = 0;
  let start = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    interrupts.forEach((type) => window.removeEventListener(type, stop));
  };
  const step = (now: number) => {
    start ||= now;
    const t = Math.min((now - start) / duration, 1);
    window.scrollTo(0, from + (to - from) * ease(t));
    if (t < 1) frame = requestAnimationFrame(step);
    else {
      stop();
      done();
    }
  };
  // The reader taking over always wins.
  interrupts.forEach((type) => window.addEventListener(type, stop, { passive: true }));
  frame = requestAnimationFrame(step);
  cancel = stop;
}

/** Waits for an open menu to close and release the page's scroll lock. */
function afterMenuCloses(run: () => void, tries = 60) {
  if (tries && document.querySelector('[role="menu"], body[data-scroll-locked]')) {
    requestAnimationFrame(() => afterMenuCloses(run, tries - 1));
  } else run();
}

function onClick(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element | null)?.closest?.("a");
  if (!link || link.target === "_blank") return;
  const href = link.getAttribute("href");
  if (!href?.startsWith("#")) return;
  const target = href === "#" ? null : document.getElementById(href.slice(1));
  if (href !== "#" && !target) return;
  event.preventDefault();
  afterMenuCloses(() => scrollToTarget(target));
}

/** Listens on window, after the menus' own handlers, so a menu still closes on click. */
export function startSmoothScroll() {
  window.addEventListener("click", onClick);
  return () => {
    window.removeEventListener("click", onClick);
    cancel();
  };
}
