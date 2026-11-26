import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { hero, site } from "@/content/home";

export const SOCIAL_CARD_SIZE = { width: 1200, height: 630 };

const OG_DIR = join(process.cwd(), "src", "app", "og");
// The dark surface, so the mark keeps a visible tile of its own.
const CARD = "#16181C";
const INK = "#EEF0F3";
const INK_SOFT = "#A9AFB9";

async function markDataUri(): Promise<string> {
  const svg = await readFile(join(process.cwd(), "public", "barz-mark.svg"));
  return `data:image/svg+xml;base64,${svg.toString("base64")}`;
}

export async function socialCard(): Promise<ImageResponse> {
  const [display, body, mark] = await Promise.all([
    readFile(join(OG_DIR, "archivo-72-850.ttf")),
    readFile(join(OG_DIR, "archivo-100-500.ttf")),
    markDataUri(),
  ]);

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: CARD,
        padding: "72px 80px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- rendered to a PNG by next/og, not a page */}
        <img src={mark} width={64} height={64} alt="" />
        <span style={{ fontFamily: "Archivo Body", fontSize: 30, color: INK }}>{site.name}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        {hero.headline.map((line) => (
          <span
            key={line}
            style={{
              fontFamily: "Archivo Display",
              fontSize: 148,
              lineHeight: 0.95,
              letterSpacing: "-0.02em",
              color: INK,
            }}
          >
            {line}
          </span>
        ))}
        <span style={{ fontFamily: "Archivo Body", fontSize: 32, color: INK_SOFT, marginTop: 32 }}>
          {hero.line}
        </span>
      </div>
    </div>,
    {
      ...SOCIAL_CARD_SIZE,
      fonts: [
        { name: "Archivo Display", data: display, weight: 800, style: "normal" },
        { name: "Archivo Body", data: body, weight: 500, style: "normal" },
      ],
    },
  );
}
