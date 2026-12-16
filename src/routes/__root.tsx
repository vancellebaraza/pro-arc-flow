import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";


import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { UpdatePill } from "@/components/UpdatePill";
import { startPwa } from "@/lib/pwa";
import { startSmoothScroll } from "@/lib/smoothScroll";
import { syncReleaseCookie, useReleased } from "@/lib/release";
import { UpdateOverlay } from "@/components/UpdateOverlay";
import "@/lib/chunk-reload";

// Pages with neither a nav bar nor the app shell show the update pill in a corner.
const CORNER_PILL_PATHS = ["/auth", "/reset-password"];

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="font-display text-[1.75rem] font-bold leading-tight text-7xl">404</h1>
        <h2 className="font-display text-xl font-bold mt-4">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">This page doesn't exist.</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    console.error(error, { boundary: "tanstack_root_error_component" });
  }, [error]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="font-display text-[1.75rem] font-bold leading-tight">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted-foreground">Please try again.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "FusionPro — Property Operations Platform" },
      { name: "author", content: "Vancelle Baraza" },
      { name: "theme-color", content: "#d42325" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "FusionPro" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      {
        name: "description",
        content:
          "FusionPro: enterprise property service operations platform — requests, inspections, quotations, scheduling, reporting. Created by Vancelle Baraza.",
      },
      { property: "og:title", content: "FusionPro — Property Operations Platform" },
      {
        property: "og:description",
        content:
          "FusionPro: enterprise property service operations platform — requests, inspections, quotations, scheduling, reporting. Created by Vancelle Baraza.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "FusionPro — Property Operations Platform" },
      {
        name: "twitter:description",
        content:
          "FusionPro: enterprise property service operations platform — requests, inspections, quotations, scheduling, reporting. Created by Vancelle Baraza.",
      },
      {
        property: "og:image",
        content:
          "https://storage.googleapis.com/gpt-engineer-file-uploads/H0AuwLi0ReeN0sI0S5IeRJInPap1/social-images/social-1781753746095-Screenshot_2026-06-14_025530.webp",
      },
      {
        name: "twitter:image",
        content:
          "https://storage.googleapis.com/gpt-engineer-file-uploads/H0AuwLi0ReeN0sI0S5IeRJInPap1/social-images/social-1781753746095-Screenshot_2026-06-14_025530.webp",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      // Loaded with media="print" and switched to "all" by the script in RootShell,
      // so the font stylesheets do not block first render.
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap",
        media: "print",
        "data-font-swap": "",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Ballet&display=swap",
        media: "print",
        "data-font-swap": "",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Instrument+Serif&display=swap",
        media: "print",
        "data-font-swap": "",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
        <script
          dangerouslySetInnerHTML={{
            __html: `document.querySelectorAll('link[data-font-swap]').forEach(function(l){function s(){l.media='all'}if(l.sheet)s();else l.addEventListener('load',s)})`,
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(sessionStorage.getItem('fp-updated')){sessionStorage.removeItem('fp-updated');document.documentElement.classList.add('fp-fade-in')}}catch(e){}`,
          }}
        />
        <script async src="https://www.googletagmanager.com/gtag/js?id=G-FSTY56BXZE" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('js', new Date());
              gtag('config', 'G-FSTY56BXZE');
            `,
          }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    startPwa();
  }, []);
  const released = useReleased();
  useEffect(() => syncReleaseCookie(), []);
  // the classic pages keep their plain jumps
  useEffect(() => (released ? startSmoothScroll() : undefined), [released]);
  useEffect(() => {
    // supabase-js can re-emit SIGNED_IN (for example on tab refocus) for the same
    // user, so only react when the signed-in user actually changes.
    let currentUserId: string | null | undefined;
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const userId = session?.user?.id ?? null;
      if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") {
        currentUserId = userId;
        return;
      }
      if (event === "SIGNED_IN" && userId === currentUserId) return;
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      currentUserId = userId;
      router.invalidate();
      // Cached data belongs to the previous user, so drop it rather than just marking it stale.
      if (event === "USER_UPDATED") queryClient.invalidateQueries();
      else queryClient.clear();
    });
    return () => sub.subscription.unsubscribe();
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      {CORNER_PILL_PATHS.includes(pathname) && <UpdatePill className="fixed bottom-4 left-4 z-50" />}
      <UpdateOverlay />
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}
