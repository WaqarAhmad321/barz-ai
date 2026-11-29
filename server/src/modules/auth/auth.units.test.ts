import { describe, expect, it } from "vitest";
import { deviceLabel, boundedUserAgent, USER_AGENT_MAX_LENGTH } from "./device-label.js";
import { emailRateKey, normalizeEmail } from "./emails.js";
import {
  COMMON_PASSWORD_MESSAGE,
  PASSWORD_IS_EMAIL_MESSAGE,
  passwordProblems,
} from "./passwords.js";
import { clearCookieOptions, readCookie, sessionCookieFor } from "./session-cookie.js";
import {
  isSessionLive,
  needsTouch,
  newSessionTimes,
  SESSION_ABSOLUTE_MS,
  SESSION_IDLE_MS,
  slidingExpiry,
} from "./session-expiry.js";
import { decodeSessionCursor, encodeSessionCursor } from "./sessions.service.js";
import { hashWellFormedToken, issueToken, sha256Hex } from "./tokens.js";

const NOW = new Date("2026-11-27T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;

describe("password policy", () => {
  it("refuses common passwords in any case and the email or its local part", () => {
    expect(passwordProblems("Password123", "a@example.com")).toEqual([COMMON_PASSWORD_MESSAGE]);
    expect(passwordProblems("QWERTYUIOP", "a@example.com")).toEqual([COMMON_PASSWORD_MESSAGE]);
    expect(passwordProblems("Rapper.Khan", "rapper.khan@example.com")).toEqual([
      PASSWORD_IS_EMAIL_MESSAGE,
    ]);
    expect(passwordProblems("bars-over-beats-42", "a@example.com")).toEqual([]);
  });
});

describe("email normalisation", () => {
  it("trims, applies NFKC and lower-cases, keeping dots and +tags", () => {
    expect(normalizeEmail("  Ali.Raza+Bars@Example.COM ")).toBe("ali.raza+bars@example.com");
    expect(normalizeEmail("ＡＬＩ@example.com")).toBe("ali@example.com");
    expect(emailRateKey("ali@example.com")).toBe(sha256Hex("ali@example.com"));
  });
});

describe("tokens", () => {
  it("issues 43-character base64url tokens and stores only their SHA-256", () => {
    const { token, token_hash } = issueToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashWellFormedToken(token)).toBe(token_hash);
    expect(issueToken().token).not.toBe(token);
  });

  it("treats malformed tokens as unknown", () => {
    expect(hashWellFormedToken("short")).toBeNull();
    expect(hashWellFormedToken(`${"a".repeat(42)}=`)).toBeNull();
  });
});

describe("session expiry", () => {
  it("slides 30 idle days and never passes 90 days from sign-in", () => {
    const times = newSessionTimes(NOW);
    expect(times.expires_at.getTime() - NOW.getTime()).toBe(SESSION_IDLE_MS);
    expect(times.absolute_expires_at.getTime() - NOW.getTime()).toBe(SESSION_ABSOLUTE_MS);
    const late = new Date(NOW.getTime() + 80 * 24 * HOUR);
    expect(slidingExpiry(late, times.absolute_expires_at)).toEqual(times.absolute_expires_at);
    expect(isSessionLive(times, new Date(NOW.getTime() + SESSION_IDLE_MS))).toBe(false);
    expect(isSessionLive(times, NOW)).toBe(true);
  });

  it("writes at most once an hour", () => {
    expect(needsTouch(NOW, new Date(NOW.getTime() + HOUR - 1))).toBe(false);
    expect(needsTouch(NOW, new Date(NOW.getTime() + HOUR))).toBe(true);
  });
});

describe("session cookie", () => {
  it("uses __Host- and Secure for https, the plain name on http", () => {
    const secure = sessionCookieFor("https://studio.barz.app");
    expect(secure.name).toBe("__Host-barz_session");
    expect(secure.options).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_ABSOLUTE_MS,
    });
    expect(sessionCookieFor("http://localhost:5173")).toMatchObject({
      name: "barz_session",
      options: { secure: false },
    });
    expect(clearCookieOptions(secure)).not.toHaveProperty("maxAge");
  });

  it("reads one cookie out of a header", () => {
    expect(readCookie("a=1; barz_session=abc; b=2", "barz_session")).toBe("abc");
    expect(readCookie("barz_session_x=1", "barz_session")).toBeNull();
    expect(readCookie(undefined, "barz_session")).toBeNull();
  });
});

describe("device labels", () => {
  it("names browser and system, bounded", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
      ),
    ).toBe("Chrome on Windows");
    expect(deviceLabel(undefined)).toBe("Unknown device");
    expect(deviceLabel("   ")).toBe("Unknown device");
    expect(boundedUserAgent("x".repeat(400))).toHaveLength(USER_AGENT_MAX_LENGTH);
  });
});

describe("session cursor", () => {
  it("round-trips and rejects anything else", () => {
    const cursor = { last_used_at: NOW, id: "65f1c0ffee0123456789abcd" };
    expect(decodeSessionCursor(encodeSessionCursor(cursor))).toEqual(cursor);
    expect(decodeSessionCursor("bm9wZQ")).toBeNull();
  });
});
