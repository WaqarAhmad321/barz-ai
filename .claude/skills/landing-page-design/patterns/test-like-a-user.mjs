#!/usr/bin/env node
/*
 * Test a landing page like a visitor. Node 22+, no dependencies, any Chromium-based browser.
 *
 * For each width and colour scheme it opens the page in headless Chromium over the DevTools
 * protocol, scrolls the whole page in 300px steps (so every scroll-triggered moment fires),
 * measures sideways overflow, screenshots the first screen and each named section, and collects
 * uncaught exceptions plus console errors and warnings.
 *
 *   node test-like-a-user.mjs http://localhost:3000 \
 *     --widths 360,390,1440 --schemes light,dark \
 *     --sections "Where are you|Watch your|Your turn" --out ./shots [--reduced-motion]
 *
 * Browser: set CHROME_PATH, or it runs `chromium`.
 * Exit code 1 when any run overflows sideways or logs an exception or console error.
 * Run it against a production build (next build && next start), not only the dev server.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

const SCROLL_STEP_PX = 300;
const SCROLL_PAUSE_MS = 120;
const SETTLE_MS = 1500;
const NAV_OFFSET_PX = 96;
const PHONE_MAX_WIDTH = 767;
const BROWSER_START_TIMEOUT_MS = 15000;
const PAGE_LOAD_TIMEOUT_MS = 30000;

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    widths: { type: "string", default: "360,390,1440" },
    schemes: { type: "string", default: "light,dark" },
    sections: { type: "string", default: "" },
    out: { type: "string", default: "./shots" },
    port: { type: "string", default: "9333" },
    "reduced-motion": { type: "boolean", default: false },
  },
});

const url = positionals[0];
if (!url) {
  console.error("Usage: node test-like-a-user.mjs <url> [--widths 360,390,1440] [--schemes light,dark] [--sections \"A|B\"] [--out dir] [--reduced-motion]");
  process.exit(2);
}

const widths = options.widths.split(",").map(Number).filter(Boolean);
const schemes = options.schemes.split(",").map((s) => s.trim()).filter(Boolean);
const sections = options.sections.split("|").map((s) => s.trim()).filter(Boolean);
const port = Number(options.port);
mkdirSync(options.out, { recursive: true });

class Cdp {
  #ws;
  #nextId = 0;
  #pending = new Map();
  #listeners = new Set();

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", () => reject(new Error(`Could not connect to ${wsUrl}`)), { once: true });
    });
    return new Cdp(ws);
  }

  constructor(ws) {
    this.#ws = ws;
    ws.addEventListener("message", (event) => this.#onMessage(JSON.parse(event.data)));
  }

  #onMessage(message) {
    if (message.id === undefined) {
      for (const listener of this.#listeners) listener(message);
      return;
    }
    const pending = this.#pending.get(message.id);
    if (!pending) return;
    this.#pending.delete(message.id);
    if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`));
    else pending.resolve(message.result);
  }

  send(method, params = {}, sessionId) {
    const id = ++this.#nextId;
    this.#ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject, method }));
  }

  on(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  waitFor(method, sessionId, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Timed out waiting for ${method}`));
      }, timeoutMs);
      const off = this.on((message) => {
        if (message.method !== method || message.sessionId !== sessionId) return;
        clearTimeout(timer);
        off();
        resolve(message.params);
      });
    });
  }

  close() {
    this.#ws.close();
  }
}

async function launchBrowser() {
  const profileDir = mkdtempSync(join(tmpdir(), "landing-test-"));
  const browser = spawn(
    process.env.CHROME_PATH ?? "chromium",
    [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  browser.on("error", (error) => {
    console.error(`Could not start the browser (${error.message}). Set CHROME_PATH to a Chromium or Chrome binary.`);
    process.exit(2);
  });

  const deadline = Date.now() + BROWSER_START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      const { webSocketDebuggerUrl } = await response.json();
      return { browser, profileDir, wsUrl: webSocketDebuggerUrl };
    } catch {
      await sleep(200);
    }
  }
  browser.kill();
  throw new Error(`The browser did not open its debugging port ${port} in time.`);
}

async function evaluate(cdp, sessionId, expression) {
  const { result, exceptionDetails } = await cdp.send(
    "Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true },
    sessionId,
  );
  if (exceptionDetails) throw new Error(`Page script failed: ${exceptionDetails.text}`);
  return result.value;
}

async function screenshot(cdp, sessionId, file) {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" }, sessionId);
  writeFileSync(file, Buffer.from(data, "base64"));
}

function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function collectProblems(cdp, sessionId, problems) {
  return cdp.on((message) => {
    if (message.sessionId !== sessionId) return;
    const { method, params } = message;
    if (method === "Runtime.exceptionThrown") {
      const details = params.exceptionDetails;
      problems.push({ level: "exception", text: details.exception?.description ?? details.text });
    } else if (method === "Runtime.consoleAPICalled" && (params.type === "error" || params.type === "warning")) {
      const text = params.args.map((arg) => arg.value ?? arg.description ?? arg.type).join(" ");
      problems.push({ level: params.type, text });
    } else if (method === "Log.entryAdded" && (params.entry.level === "error" || params.entry.level === "warning")) {
      problems.push({ level: params.entry.level, text: `${params.entry.text}${params.entry.url ? ` (${params.entry.url})` : ""}` });
    }
  });
}

const SCROLL_TO_END = `(async () => {
  window.scrollTo(0, 0);
  while (window.scrollY + window.innerHeight < document.documentElement.scrollHeight - 1) {
    const before = window.scrollY;
    window.scrollBy(0, ${SCROLL_STEP_PX});
    await new Promise((r) => setTimeout(r, ${SCROLL_PAUSE_MS}));
    if (window.scrollY === before) break;
  }
  return document.documentElement.scrollHeight;
})()`;

// clientWidth, not innerWidth: in mobile emulation the browser zooms out to fit overflowing content, which grows innerWidth and hides the overflow.
const MEASURE_OVERFLOW = `(() => {
  const viewport = document.documentElement.clientWidth;
  const overflowPx = document.documentElement.scrollWidth - viewport;
  const offenders = overflowPx <= 0 ? [] : [...document.querySelectorAll("body *")]
    .filter((el) => el.getBoundingClientRect().right > viewport + 1)
    .slice(0, 5)
    .map((el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") +
      (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\\s+/).slice(0, 3).join(".") : ""));
  return { overflowPx, offenders };
})()`;

function scrollToHeading(text) {
  return `(() => {
    const want = ${JSON.stringify(text.toLowerCase())};
    const heading = [...document.querySelectorAll("h1, h2, h3")]
      .find((h) => h.textContent.replace(/\\s+/g, " ").trim().toLowerCase().includes(want));
    if (!heading) return false;
    heading.scrollIntoView({ block: "start" });
    window.scrollBy(0, -${NAV_OFFSET_PX});
    return true;
  })()`;
}

async function runOne(cdp, width, scheme) {
  const label = `${scheme}-${width}${options["reduced-motion"] ? "-reduced" : ""}`;
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const problems = [];
  const stopCollecting = collectProblems(cdp, sessionId, problems);

  try {
    await Promise.all(["Page.enable", "Runtime.enable", "Log.enable"].map((m) => cdp.send(m, {}, sessionId)));
    const isPhone = width <= PHONE_MAX_WIDTH;
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width, height: isPhone ? 800 : 900, deviceScaleFactor: isPhone ? 2 : 1, mobile: isPhone },
      sessionId,
    );
    await cdp.send(
      "Emulation.setEmulatedMedia",
      {
        features: [
          { name: "prefers-color-scheme", value: scheme },
          { name: "prefers-reduced-motion", value: options["reduced-motion"] ? "reduce" : "no-preference" },
        ],
      },
      sessionId,
    );

    const loaded = cdp.waitFor("Page.loadEventFired", sessionId, PAGE_LOAD_TIMEOUT_MS);
    await cdp.send("Page.navigate", { url }, sessionId);
    await loaded;
    await sleep(SETTLE_MS);
    await screenshot(cdp, sessionId, join(options.out, `${label}-first-screen.png`));

    const pageHeight = await evaluate(cdp, sessionId, SCROLL_TO_END);
    await sleep(SETTLE_MS);
    const { overflowPx, offenders } = await evaluate(cdp, sessionId, MEASURE_OVERFLOW);

    const missing = [];
    for (const section of sections) {
      const found = await evaluate(cdp, sessionId, scrollToHeading(section));
      if (!found) {
        missing.push(section);
        continue;
      }
      await sleep(SETTLE_MS);
      await screenshot(cdp, sessionId, join(options.out, `${label}-${slug(section)}.png`));
    }

    return { label, pageHeight, overflowPx, offenders, missing, problems };
  } finally {
    stopCollecting();
    await cdp.send("Target.closeTarget", { targetId });
  }
}

const { browser, profileDir, wsUrl } = await launchBrowser();
const cdp = await Cdp.connect(wsUrl);
const results = [];
try {
  for (const scheme of schemes) {
    for (const width of widths) {
      results.push(await runOne(cdp, width, scheme));
    }
  }
} finally {
  cdp.close();
  browser.kill();
  await sleep(300);
  rmSync(profileDir, { recursive: true, force: true });
}

let failed = false;
for (const r of results) {
  const errors = r.problems.filter((p) => p.level !== "warning");
  const warnings = r.problems.filter((p) => p.level === "warning");
  const ok = r.overflowPx <= 0 && errors.length === 0;
  failed ||= !ok;
  console.log(`${ok ? "PASS" : "FAIL"} ${r.label}: height ${r.pageHeight}px, sideways overflow ${Math.max(0, r.overflowPx)}px, ${errors.length} errors, ${warnings.length} warnings`);
  if (r.offenders.length) console.log(`  wider than the screen: ${r.offenders.join(", ")}`);
  if (r.missing.length) console.log(`  no heading found for: ${r.missing.join(" | ")}`);
  for (const p of r.problems) console.log(`  ${p.level}: ${p.text.split("\n")[0]}`);
}
console.log(`Screenshots in ${options.out}`);
process.exit(failed ? 1 : 0);
