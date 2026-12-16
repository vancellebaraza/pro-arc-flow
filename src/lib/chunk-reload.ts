// After a deploy, a page that is still open can ask for build files that no longer exist.
// Reload it once; the flag is per build, so a file that stays broken cannot cause a loop.

const FAILED_IMPORT =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i;

function reloadOnce(): boolean {
  const key = `fusionpro.chunk-reload.${__BUILD_ID__}`;
  try {
    if (window.sessionStorage.getItem(key)) return false;
    window.sessionStorage.setItem(key, "1");
  } catch {
    return false; // without storage a loop could not be prevented
  }
  window.location.reload();
  return true;
}

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    if (reloadOnce()) event.preventDefault();
  });
  window.addEventListener("unhandledrejection", (event) => {
    if (FAILED_IMPORT.test(String(event.reason?.message ?? event.reason))) reloadOnce();
  });
}
