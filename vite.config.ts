import { defineConfig } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// New on every build, so every deploy ships a different service worker.
const BUILD_ID = Date.now().toString(36);

export default defineConfig({
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [
    tsConfigPaths(),
    tailwindcss(),
    tanstackStart({ server: { entry: "server" } }),
    nitro({
      preset: "cloudflare-pages",
      routeRules: {
        "/images/hero/**": { headers: { "cache-control": "public, max-age=31536000, immutable" } },
        "/sw.js": { headers: { "cache-control": "no-cache" } },
        "/manifest.webmanifest": { headers: { "cache-control": "no-cache" } },
      },
    }),
    react(),
    ...VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: false, // public/manifest.webmanifest
      outDir: "dist",
      workbox: {
        cacheId: `fusionpro-${BUILD_ID}`,
        // Pages are server rendered: never precache them or answer navigations from cache.
        globDirectory: "public",
        globPatterns: ["pwa-*.png", "apple-touch-icon.png"],
        navigateFallback: null,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // hashed build files only
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/assets/"),
            handler: "CacheFirst",
            options: {
              cacheName: "assets",
              expiration: { maxEntries: 250, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\//,
            handler: "StaleWhileRevalidate",
            options: { cacheName: "font-styles", cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\//,
            handler: "CacheFirst",
            options: {
              cacheName: "fonts",
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }).map((plugin) =>
      // generate the worker once, from the browser build, not from each server build too
      plugin.name === "vite-plugin-pwa:build"
        ? { ...plugin, applyToEnvironment: (env: { name: string }) => env.name === "client" }
        : plugin,
    ),
  ],
  ssr: {
    target: "node",
  },
});
