import { useSyncExternalStore } from "react";
import { markReleased } from "@/lib/release";

// Service worker registration, the "new version" state and the browser's install offer.

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface PwaState {
  updateReady: boolean;
  updating: boolean;
  canInstall: boolean;
  /** iPhone / iPad in the browser: no install offer exists, so a tip is shown. */
  iosTip: boolean;
}

const CHECK_EVERY_MS = 15 * 60 * 1000;
/** The loading overlay stays at least this long, so it does not just flash. */
const MIN_OVERLAY_MS = 800;
const SERVER_STATE: PwaState = { updateReady: false, updating: false, canInstall: false, iosTip: false };

let state = SERVER_STATE;
const listeners = new Set<() => void>();
function set(patch: Partial<PwaState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

let installEvent: InstallPromptEvent | null = null;
let activate: ((reload?: boolean) => Promise<void>) | null = null;
let started = false;

// The browser can offer installation before React has mounted, so listen straight away.
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installEvent = event as InstallPromptEvent;
    set({ canInstall: true });
  });
  window.addEventListener("appinstalled", () => {
    installEvent = null;
    set({ canInstall: false, iosTip: false });
  });
}

/** Call once in the browser. Does nothing in development, where no service worker is built. */
export function startPwa() {
  if (started || typeof window === "undefined") return;
  started = true;

  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const ios =
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios && !standalone) set({ iosTip: true });

  void import("virtual:pwa-register").then(({ registerSW }) => {
    activate = registerSW({
      immediate: true,
      onNeedRefresh: () => set({ updateReady: true }),
      onRegisteredSW: (_url, registration) => {
        if (!registration) return;
        const check = () => void registration.update().catch(() => {}); // offline: try again later
        check();
        window.addEventListener("focus", check);
        window.setInterval(check, CHECK_EVERY_MS);
      },
    });
  });
}

/** Switches to the waiting version and reloads. */
export function applyUpdate() {
  if (state.updating) return;
  set({ updating: true });
  window.setTimeout(activateAndReload, MIN_OVERLAY_MS);
}

/** The public site's button: also switches this visitor to the current release. */
export function applyRelease() {
  if (state.updating) return;
  set({ updating: true });
  window.setTimeout(() => {
    markReleased();
    if (state.updateReady) activateAndReload();
    else reload();
  }, MIN_OVERLAY_MS);
}

function reload() {
  try {
    sessionStorage.setItem("fp-updated", "1"); // read in __root.tsx to fade the new page in
  } catch {
    // storage blocked: the page just appears without the fade
  }
  window.location.reload();
}

function activateAndReload() {
  // Reload when the new worker takes over. The plugin's own reload is skipped for a version
  // found long after the page opened, so listen to the browser directly.
  navigator.serviceWorker.addEventListener("controllerchange", reload, { once: true });
  void activate?.();
  // Last resort, for a page no worker controls.
  window.setTimeout(reload, 4000);
}

export async function promptInstall() {
  const event = installEvent;
  if (!event) return;
  await event.prompt();
  await event.userChoice;
  // An offer can only be used once.
  installEvent = null;
  set({ canInstall: false });
}

export function usePwa(): PwaState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => state,
    () => SERVER_STATE,
  );
}
