import type { CookieOptions } from "express";
import { SESSION_ABSOLUTE_MS } from "./session-expiry.js";

const SECURE_COOKIE_NAME = "__Host-barz_session";
const LOCAL_COOKIE_NAME = "barz_session";

export interface SessionCookie {
  name: string;
  options: CookieOptions;
}

// Name and Secure follow APP_ORIGIN, so a proxy that hides https can't drop them.
export function sessionCookieFor(appOrigin: string): SessionCookie {
  const secure = new URL(appOrigin).protocol === "https:";
  return {
    name: secure ? SECURE_COOKIE_NAME : LOCAL_COOKIE_NAME,
    options: { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: SESSION_ABSOLUTE_MS },
  };
}

export function clearCookieOptions(cookie: SessionCookie): CookieOptions {
  const { httpOnly, secure, sameSite, path } = cookie.options;
  return { httpOnly, secure, sameSite, path };
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (header === undefined) {
    return null;
  }
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator !== -1 && part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
}
