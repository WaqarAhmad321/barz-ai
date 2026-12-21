import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { APP_URL } from "../playwright.config";
import { hero, nav, whatsapp, writeSection } from "../src/content/home";
import { createWhatsappLink } from "../src/lib/whatsapp-link";

const LINE_1 = "Gira tha jab, koi na bana mera yaar";
const LINE_2 = "Aaj wohi log kehte, bhai tu toh hai star";
const FIRST_EXAMPLE = `${LINE_1}\n${LINE_2}`;

function signUpUrl(params: Record<string, string>): string {
  const url = new URL("/sign-up", APP_URL);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

async function catchHandOff(page: Page) {
  await page.route(`${APP_URL}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<title>studio</title>" }),
  );
}

async function landedOn(page: Page): Promise<string> {
  await page.waitForURL((url) => url.origin === APP_URL);
  return page.url();
}

function heroForm(page: Page): Locator {
  return page.locator("form").filter({ has: page.getByLabel("Apne bars") });
}

async function typeBars(box: Locator, lines: readonly string[]) {
  await box.click();
  for (const [index, line] of lines.entries()) {
    if (index > 0) await box.press("Enter");
    await box.pressSequentially(line);
  }
}

// Marks cover only the rhyming tail, so the mark for `word` is the one whose text ends the word
// and whose preceding text holds the rest of it.
async function markSlot(scope: Locator, word: string): Promise<string | null> {
  await expect(scope.locator("[data-rhyme-slot]").first()).toBeVisible();
  return scope.evaluate((root, target) => {
    for (const mark of root.querySelectorAll("[data-rhyme-slot]")) {
      const tail = mark.textContent.toLowerCase();
      if (tail === "" || !target.endsWith(tail)) continue;
      const head = target.slice(0, target.length - tail.length);
      const before = (mark.previousSibling?.textContent ?? "").toLowerCase();
      const edge = before.charAt(before.length - head.length - 1);
      if (before.endsWith(head) && !/[\p{L}\p{N}]/u.test(edge)) {
        return mark.getAttribute("data-rhyme-slot");
      }
    }
    return null;
  }, word);
}

async function scrollThrough(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 300) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    window.scrollTo(0, 0);
  });
}

test.describe("J-LAND-01 write and hand off", () => {
  for (const viewport of [
    { width: 390, height: 844, nav: 64 },
    { width: 1440, height: 900, nav: 72 },
  ]) {
    test(`at ${String(viewport.width)}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await catchHandOff(page);
      await page.goto("/");

      const hero = page.locator("main > section").first();
      const heroBox = await hero.boundingBox();
      expect(heroBox?.height ?? 0).toBeGreaterThanOrEqual(viewport.height - viewport.nav - 1);
      await expect(page.getByRole("heading", { level: 2 }).first()).not.toBeInViewport();

      const box = page.getByLabel("Apne bars");
      await box.focus();
      await expect(box).toHaveValue("");
      await expect(heroForm(page).locator(".bar-example")).toBeHidden();

      await typeBars(box, [LINE_1, LINE_2]);
      const mirror = heroForm(page).locator(".bar-mirror");
      const yaar = await markSlot(mirror, "yaar");
      expect(yaar).not.toBeNull();
      expect(await markSlot(mirror, "star")).toBe(yaar);
      await expect(mirror.locator(":scope > div")).toHaveCount(2);
      for (const line of await mirror.locator(":scope > div").all()) {
        await expect(line.locator(".data")).toHaveText(/\d+/);
      }

      await heroForm(page).getByRole("button", { name: "Bars save karo" }).click();
      expect(await landedOn(page)).toBe(signUpUrl({ service: "write", bars: FIRST_EXAMPLE }));
    });
  }
});

test.describe("J-LAND-02 without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("content shows, the example is marked and the form submits", async ({ page }) => {
    await catchHandOff(page);
    await page.goto("/");
    for (const heading of await page.getByRole("heading").all())
      await expect(heading).toBeVisible();
    await expect(page.getByText(hero.line)).toBeVisible();
    if ((await page.locator(`#${writeSection.id}`).count()) > 0) {
      await expect(page.getByText(writeSection.line)).toBeVisible();
      await expect(page.locator("[data-finder-group]")).toHaveCount(3);
      await expect(page.locator("[data-finder-group] [data-rhyme-slot]").first()).toBeVisible();
      await expect(page.getByText(/^'yaar' ki rhymes: /)).toBeAttached();
    }

    const example = heroForm(page).locator(".bar-example");
    await expect(example).toBeVisible();
    await expect(example).toContainText("Qalam se kaati raatein, siyahi mein ghuli jawani");
    await expect(example.locator("[data-rhyme-slot]").first()).toBeVisible();

    await page.getByLabel("Apne bars").fill(FIRST_EXAMPLE);
    await heroForm(page).getByRole("button", { name: "Bars save karo" }).click();
    const url = new URL(await landedOn(page));
    expect(url.pathname).toBe("/sign-up");
    expect(url.searchParams.get("service")).toBe("write");
    expect(url.searchParams.get("bars")?.replace(/\r\n/g, "\n")).toBe(FIRST_EXAMPLE);
  });
});

test("J-LAND-03 the Record tab keeps the bars", async ({ page }) => {
  await catchHandOff(page);
  await page.goto("/");
  await typeBars(page.getByLabel("Apne bars"), [LINE_1, LINE_2]);

  const writeTab = page.getByRole("tab", { name: "Write" });
  const recordTab = page.getByRole("tab", { name: "Record" });
  const panelBox = page.locator("[role=tabpanel]").first().locator("..");
  const writeHeight = (await panelBox.boundingBox())?.height;
  await writeTab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(recordTab).toBeFocused();
  await expect(recordTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel", { name: "Record" })).toBeVisible();
  await expect(page.getByRole("tabpanel", { name: "Write" })).toBeHidden();
  // The hero box keeps one height across tabs, so the page below doesn't jump.
  expect((await panelBox.boundingBox())?.height).toBe(writeHeight);

  // The BPM comes from the taps' own event times, so compare against those, not the test's clock.
  await page.evaluate(() => {
    const stamps: number[] = [];
    Object.assign(window, { tapStamps: stamps });
    document.addEventListener(
      "click",
      (event) => {
        if (
          event.target instanceof Element &&
          event.target.closest("button")?.textContent === "Tap"
        ) {
          stamps.push(event.timeStamp);
        }
      },
      { capture: true },
    );
  });
  const tap = page.getByRole("button", { name: /Tap/ });
  for (let count = 0; count < 4; count += 1) {
    await tap.click();
    await page.waitForTimeout(650);
  }
  const stamps = await page.evaluate(() =>
    "tapStamps" in window && Array.isArray(window.tapStamps) ? window.tapStamps.map(Number) : [],
  );
  expect(stamps).toHaveLength(4);
  const averageMs = ((stamps.at(-1) ?? 0) - (stamps[0] ?? 0)) / 3;
  const expected = Math.min(200, Math.max(60, Math.round(60_000 / averageMs)));
  await expect(page.getByLabel("Beat ka BPM")).toHaveValue(String(expected));

  await page.getByLabel("Beat ka BPM").fill("92");
  for (const number of [1, 2]) {
    await expect(
      page.getByText(new RegExp(`^Bar ${String(number)} · \\d+ syllables · [\\d.]+ har beat$`)),
    ).toBeVisible();
  }

  await recordTab.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByLabel("Apne bars")).toHaveValue(FIRST_EXAMPLE);
  await page.keyboard.press("End");
  await expect(recordTab).toHaveAttribute("aria-selected", "true");

  await page.getByRole("button", { name: "Record karo" }).click();
  expect(await landedOn(page)).toBe(
    signUpUrl({ service: "record", bpm: "92", bars: FIRST_EXAMPLE }),
  );
});

test("J-LAND-07 closing hand-off", async ({ page }) => {
  await catchHandOff(page);
  await page.goto("/");
  const closing = page.locator("section").filter({ hasText: "Agla bar tumhara." });
  await closing.scrollIntoViewIfNeeded();
  const box = closing.getByLabel("Apna pehla bar");
  await expect(box).toHaveAttribute("placeholder", "Pehla bar yahan likho");
  await typeBars(box, [LINE_1]);
  await closing.getByRole("button", { name: "Bars save karo" }).click();
  expect(await landedOn(page)).toBe(signUpUrl({ service: "write", bars: LINE_1 }));
});

test.describe("J-LAND-08 nav", () => {
  test("Studio kholo and Log in open the app", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await catchHandOff(page);
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("link", { name: "Studio kholo" }).click();
    expect(await landedOn(page)).toBe(`${APP_URL}/sign-up`);
    await page.goto("/");
    await nav.getByRole("link", { name: "Log in" }).click();
    expect(await landedOn(page)).toBe(`${APP_URL}/sign-in`);
  });

  test("section links scroll to their section with a constant nav height", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const header = page.locator("header").first();
    const before = (await header.boundingBox())?.height;
    expect(before).toBe(72);
    const links = page
      .getByRole("navigation", { name: "Main" })
      .locator('a[href^="#"]:not([href="#top"])');
    for (const link of await links.all()) {
      const target = (await link.getAttribute("href")) ?? "";
      await link.click();
      await expect(page.locator(target)).toBeInViewport();
      expect((await header.boundingBox())?.height).toBe(before);
    }
    await page.mouse.wheel(0, 1500);
    await expect.poll(async () => (await header.boundingBox())?.height).toBe(before);
  });
});

test.describe("J-LAND-09 theme", () => {
  test.use({ colorScheme: "dark" });

  test("follows the device, remembers the switch, and forgets it with storage", async ({
    page,
  }) => {
    const background = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    await page.goto("/");
    expect(await background()).toBe("rgb(14, 15, 18)");

    await page.getByRole("button", { name: "Light ya dark" }).click();
    expect(await background()).toBe("rgb(244, 245, 247)");

    await page.reload();
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
    expect(await background()).toBe("rgb(244, 245, 247)");

    await page.evaluate(() => {
      localStorage.clear();
    });
    await page.reload();
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeUndefined();
    expect(await background()).toBe("rgb(14, 15, 18)");
  });

  test("a saved light choice applies before first paint", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("theme", "light");
    });
    await page.goto("/", { waitUntil: "commit" });
    await page.waitForSelector("body", { state: "attached" });
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
  });
});

test.describe("J-LAND-10 reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("nothing moves and the hero shows the first example still", async ({ page }) => {
    const snapshot = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("main *")].map((element) => {
          const style = getComputedStyle(element);
          return `${style.opacity}|${style.transform}|${style.clipPath}|${String(element.textContent.length)}`;
        }),
      );
    await page.goto("/");
    await page.waitForTimeout(300);
    const before = await snapshot();
    await scrollThrough(page);
    await page.waitForTimeout(3000);
    expect(await snapshot()).toEqual(before);

    const example = heroForm(page).locator(".bar-example");
    await expect(example).toHaveText(/Qalam se kaati raatein.*har bar meri nishani/u);
    expect(await markSlot(example, "jawani")).not.toBeNull();
  });
});

test.describe("J-LAND-11 phone", () => {
  for (const width of [360, 390]) {
    test(`at ${String(width)}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/");
      await scrollThrough(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);

      const menuButton = page.getByRole("button", { name: "Menu kholo" });
      await menuButton.click();
      await expect(page.locator("#phone-menu")).toBeVisible();
      expect(await page.evaluate(() => document.querySelector("main")?.inert)).toBe(true);
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe(
        "hidden",
      );

      await page.keyboard.press("Escape");
      await expect(page.locator("#phone-menu")).toBeHidden();
      await expect(page.getByRole("button", { name: "Menu kholo" })).toBeFocused();
      expect(await page.evaluate(() => document.querySelector("main")?.inert)).toBe(false);

      await page.getByRole("button", { name: "Menu kholo" }).click();
      await page.setViewportSize({ width: 1024, height: 800 });
      await expect(page.locator("#phone-menu")).toBeHidden();
      expect(await page.evaluate(() => document.querySelector("main")?.inert)).toBe(false);
    });
  }
});

test("J-LAND-12 bars limit", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await catchHandOff(page);
  await page.goto("/");
  const pasted = Array.from(
    { length: 6 },
    (_, index) => `${String(index)} ${"bar ".repeat(25)}`,
  ).join("\n");
  expect(pasted.length).toBeGreaterThanOrEqual(600);
  const box = page.getByLabel("Apne bars");
  await box.focus();
  await page.evaluate((text) => navigator.clipboard.writeText(text), pasted);
  await page.keyboard.press("ControlOrMeta+V");
  const kept = await box.inputValue();
  expect(kept.split("\n").length).toBeLessThanOrEqual(4);
  expect(kept.length).toBeLessThanOrEqual(400);
  await expect(heroForm(page).getByRole("status")).toHaveText(/4 bars aur 400 characters/);

  await heroForm(page).getByRole("button", { name: "Bars save karo" }).click();
  const bars = new URL(await landedOn(page)).searchParams.get("bars") ?? "";
  expect(bars.split("\n").length).toBeLessThanOrEqual(4);
  expect(bars.length).toBeLessThanOrEqual(400);
});

test.describe("E2E-16 landing site", () => {
  test("loads without console errors, passes axe and carries its metadata", async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto("/");
    await scrollThrough(page);
    await page.waitForTimeout(1500);
    expect(problems).toEqual([]);

    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter(
      (violation) => violation.impact === "serious" || violation.impact === "critical",
    );
    expect(serious.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);

    await expect(page).toHaveTitle(/BARZ AI/);
    expect(await page.locator("html").getAttribute("lang")).toBe("ur-Latn");
    for (const selector of [
      'meta[name="description"]',
      'meta[property="og:title"]',
      'meta[property="og:description"]',
      'meta[property="og:image"]',
      'meta[name="twitter:card"]',
      'link[rel="icon"]',
    ]) {
      await expect(page.locator(selector).first()).toHaveCount(1);
    }
    const sitemap = await page.request.get("/sitemap.xml");
    expect(sitemap.ok()).toBe(true);
    expect(await sitemap.text()).toContain("/credits");
  });

  test("the credits page lists the fonts and is linked from the footer", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("contentinfo").getByRole("link", { name: "Credits" }).click();
    await expect(page).toHaveURL(/\/credits$/);
    await expect(page.getByRole("heading", { level: 1, name: "Credits" })).toBeVisible();
    await expect(page.getByText("Archivo", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("Noto Nastaliq Urdu").first()).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(
      results.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      ),
    ).toEqual([]);
  });

  test("sets no cookies and stores nothing but the theme", async ({ page, context }) => {
    await page.goto("/");
    await typeBars(page.getByLabel("Apne bars"), [LINE_1]);
    await page.getByRole("button", { name: "Light ya dark" }).click();
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(["theme"]);
    expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
  });
});

// NEXT_PUBLIC_ variables are inlined by `next build`, so the build that serves these journeys and
// this spec must see the same value.
test.describe("J-LAND-15 WhatsApp us", () => {
  const expected = createWhatsappLink(process.env.NEXT_PUBLIC_WHATSAPP_NUMBER, whatsapp.greeting);

  test("the nav and the footer link to the number, or show no link without one", async ({
    page,
  }) => {
    await page.goto("/");
    const links = page.getByRole("link", { name: nav.whatsapp });
    if (expected === null) {
      await expect(links).toHaveCount(0);
      return;
    }
    const navLink = page.getByRole("navigation", { name: nav.label }).getByRole("link", {
      name: nav.whatsapp,
    });
    const footerLink = page.getByRole("contentinfo").getByRole("link", { name: nav.whatsapp });
    for (const link of [navLink, footerLink]) {
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("href", expected);
      await expect(link).toHaveAttribute("rel", /noopener/);
      await expect(link).toHaveAttribute("target", "_blank");
    }
  });
});
