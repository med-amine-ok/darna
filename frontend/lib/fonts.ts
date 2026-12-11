import {
  El_Messiri,
  Fraunces,
  IBM_Plex_Sans_Arabic,
  Plus_Jakarta_Sans,
} from "next/font/google";

// Type system (docs/design/DESIGN-DIRECTION.md §3). CSS variables are mapped to
// the active script in styles/globals.css (--font-ui / --font-display), so
// `font-sans` / `font-serif` pick the Arabic faces automatically under dir="rtl".

/**
 * UI / body (Latin). One variable file covers every weight the UI uses (400 to 700);
 * the old static set shipped five files per subset, including an unused 800.
 */
export const fontSans = Plus_Jakarta_Sans({
  subsets: ["latin", "latin-ext"],
  weight: "variable",
  variable: "--font-jakarta",
  display: "swap",
});

/**
 * Display / editorial (Latin), variable with optical size. Kept lean on purpose (normal
 * style, Latin subset, no SOFT axis): with italic + SOFT + latin-ext the file was 118 KB
 * and competed with the hero image for bandwidth on mobile (Lighthouse LCP).
 */
export const fontDisplay = Fraunces({
  subsets: ["latin"],
  weight: "variable",
  style: ["normal"],
  axes: ["opsz"],
  variable: "--font-fraunces",
  display: "swap",
});

/** UI / body (Arabic). Only preloaded on the Arabic locale (see layout). */
export const fontArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plex-arabic",
  display: "swap",
  preload: false,
});

/** Display (Arabic). Variable: one file instead of four static weights. */
export const fontArabicDisplay = El_Messiri({
  subsets: ["arabic"],
  weight: "variable",
  variable: "--font-messiri",
  display: "swap",
  preload: false,
});

export const fontVariables = [
  fontSans,
  fontDisplay,
  fontArabic,
  fontArabicDisplay,
]
  .map((f) => f.variable)
  .join(" ");
