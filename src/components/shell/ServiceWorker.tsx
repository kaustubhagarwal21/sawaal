"use client";

import { useEffect } from "react";

/**
 * Registers the service worker in public/sw.js, whose only job is to show a
 * "no connection" page when a page cannot load for lack of a network.
 *
 * Production only: during development a service worker outlives every code
 * change and can leave a page looking stale for reasons that are hard to see.
 * There is no install button on purpose: phones offer their own way to keep
 * the app on the home screen, and on an iPhone a button could not do it.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Without it the app works the same; only the "no connection" page is missing.
    });
  }, []);

  return null;
}
