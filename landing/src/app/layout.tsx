import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { site } from "@/content/home";
import { siteUrl } from "@/lib/site-url";
import { themeScript } from "@/lib/theme-script";
import { archivo, nastaliq } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: site.title,
  description: site.description,
  applicationName: site.name,
  openGraph: {
    type: "website",
    siteName: site.name,
    title: site.title,
    description: site.description,
    locale: "ur_PK",
  },
  twitter: {
    card: "summary_large_image",
    title: site.title,
    description: site.description,
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f5f7" },
    { media: "(prefers-color-scheme: dark)", color: "#0e0f12" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="ur-Latn"
      className={`${archivo.variable} ${nastaliq.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="bg-page text-ink">
        <a
          href="#main"
          className="ui sr-only rounded-full bg-ink px-5 py-3 text-page focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
        >
          {site.skipLink}
        </a>
        {children}
      </body>
    </html>
  );
}
