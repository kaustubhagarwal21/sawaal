import type { MetadataRoute } from "next";

import { APP_NAME, ONE_LINE } from "@/config/brand";

/**
 * The web app manifest, so that a phone can keep the app on its home screen
 * and open it in a window of its own.
 *
 * The two colours are the paper and the desk from src/app/globals.css
 * (--color-paper and --color-desk): the window opens on the paper the icon is
 * drawn on, and the bar around it is the desk every page lies on. The icons
 * are drawn by scripts/make-icons.mjs.
 */
const PAPER = "#fcfdfe";
const DESK = "#dce8f2";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: APP_NAME,
    description: ONE_LINE,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "en-IN",
    background_color: PAPER,
    theme_color: DESK,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // The tick sits well inside the circle a phone may crop an icon to, so the same files serve as maskable icons.
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
