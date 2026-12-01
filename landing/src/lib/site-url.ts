const LOCAL_PORT = "3100";

// Mirrors Next.js's own metadataBase fallback: the production domain on Vercel, else this machine.
export function siteUrl(): URL {
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (production) return new URL(`https://${production}`);
  return new URL(`http://localhost:${process.env.PORT ?? LOCAL_PORT}`);
}
