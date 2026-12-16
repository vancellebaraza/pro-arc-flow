import { useSyncExternalStore } from "react";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";

// The public site's new look is shown only after the visitor presses "Update available".
// The choice lives in localStorage; a cookie copies it so the server renders the same version.

export const RELEASE = "xmas-2026";
const KEY = "fusionpro.release";

const readCookie = createIsomorphicFn()
  .server(() => getCookie(KEY) === RELEASE)
  .client(() => document.cookie.split("; ").includes(`${KEY}=${RELEASE}`));

/** What the server rendered this page with. Use it for anything that must hydrate unchanged. */
const cookieAtLoad = typeof window === "undefined" ? false : readCookie();
export const renderedReleased = () => (typeof window === "undefined" ? readCookie() : cookieAtLoad);

export const isReleased = createIsomorphicFn()
  .server(() => readCookie())
  .client(() => {
    try {
      return localStorage.getItem(KEY) === RELEASE;
    } catch {
      return readCookie(); // storage blocked
    }
  });

function writeCookie() {
  document.cookie = `${KEY}=${RELEASE}; path=/; max-age=31536000; samesite=lax`;
}

export function markReleased() {
  try {
    localStorage.setItem(KEY, RELEASE);
  } catch {
    // storage blocked: the cookie carries it
  }
  writeCookie();
}

/** Restores the cookie where the browser has dropped it (Safari does after a week). */
export function syncReleaseCookie() {
  if (isReleased() && !readCookie()) writeCookie();
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener); // updated in another tab
  return () => window.removeEventListener("storage", listener);
}

export function useReleased() {
  return useSyncExternalStore(
    subscribe,
    () => isReleased(),
    renderedReleased,
  );
}
