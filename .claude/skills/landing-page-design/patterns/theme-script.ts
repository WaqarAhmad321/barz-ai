/*
 * No-flash theme script. Stack: Next.js App Router, React 19.
 *
 * When: the page has a light/dark switch (RULES L2).
 * Why: the saved choice must be on <html> before first paint, or a dark-mode visitor sees a white
 * flash. This file has no "use client" on purpose: a string exported from a client module reaches
 * server components as a client reference, not as the string.
 *
 * In app/layout.tsx (a server component):
 *
 *   import { themeScript } from "@/lib/theme-script";
 *
 *   <html lang="en" className={fontVariables} suppressHydrationWarning>
 *     <head>
 *       <script dangerouslySetInnerHTML={{ __html: themeScript }} />
 *     </head>
 *     <body className="bg-page">{children}</body>
 *   </html>
 *
 * With no saved choice, nothing is set and the CSS follows prefers-color-scheme.
 */
export const THEME_STORAGE_KEY = "theme";

export type Theme = "light" | "dark";

export const themeScript = `try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
