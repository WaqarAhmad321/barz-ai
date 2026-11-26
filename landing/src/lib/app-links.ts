import { clampBars } from "./bars";

const SIGN_UP_PATH = "/sign-up";
const SIGN_IN_PATH = "/sign-in";
export const BPM_MIN = 60;
export const BPM_MAX = 200;

export type Service = "write" | "record" | "mix";

export interface HandOff {
  service: Service;
  bars?: string;
  bpm?: number;
}

export interface AppLinks {
  signUp: string;
  signIn: string;
  handOff: (handOff: HandOff) => string;
}

export function readAppUrl(value: string | undefined): URL {
  if (!value) {
    throw new Error(
      "NEXT_PUBLIC_APP_URL is not set. Set it to the studio app's origin (for example https://studio.barz.ai) before building the landing site.",
    );
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      `NEXT_PUBLIC_APP_URL is not a valid URL: "${value}". Use an absolute http(s) URL.`,
    );
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`NEXT_PUBLIC_APP_URL must use http or https, got "${url.protocol}".`);
  }
  return url;
}

export function isValidBpm(bpm: number): boolean {
  return Number.isInteger(bpm) && bpm >= BPM_MIN && bpm <= BPM_MAX;
}

export function createAppLinks(appUrlValue: string | undefined): AppLinks {
  const base = readAppUrl(appUrlValue);
  const at = (path: string) => new URL(base.pathname.replace(/\/$/, "") + path, base);

  return {
    signUp: at(SIGN_UP_PATH).toString(),
    signIn: at(SIGN_IN_PATH).toString(),
    handOff({ service, bars, bpm }) {
      const url = at(SIGN_UP_PATH);
      url.searchParams.set("service", service);
      if (service === "record" && bpm !== undefined && isValidBpm(bpm)) {
        url.searchParams.set("bpm", String(bpm));
      }
      const kept = service === "mix" ? "" : clampBars(bars ?? "").text.trim();
      if (kept) url.searchParams.set("bars", kept);
      return url.toString();
    },
  };
}

export const appLinks = createAppLinks(process.env.NEXT_PUBLIC_APP_URL);
