import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

// Exported from the brand's mark SVG, never redrawn (brand.md).
export default async function AppleIcon() {
  const svg = await readFile(join(process.cwd(), "public", "barz-mark.svg"));
  const src = `data:image/svg+xml;base64,${svg.toString("base64")}`;
  return new ImageResponse(<img src={src} width={size.width} height={size.height} alt="" />, size);
}
