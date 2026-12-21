import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { voiceLike } from "./support/audio-files.js";
import { openArtistSession } from "./support/session.js";
import { API, setTheme, writeHeaders } from "./support/stack.js";
import { analysedTake, readyBeat, saveLyrics, songWithBeat } from "./support/takes.js";

const LYRICS = Array.from({ length: 16 }, (_, index) => `Bar ${String(index + 1)} raat ki shift`);
const WIDTHS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
] as const;

// Every rule axe reports, at any impact: the studio's steps are the app's busiest screens.
async function violations(page: Page, where: string): Promise<string[]> {
  const result = await new AxeBuilder({ page }).analyze();
  return result.violations.map(
    (violation) =>
      `${where}: ${violation.id} (${violation.impact ?? "unknown"}) ${violation.nodes
        .map((node) => node.target.join(" "))
        .join(", ")}`,
  );
}

for (const theme of ["dark", "light"] as const) {
  for (const size of WIDTHS) {
    test(`E2E-UI-16 every studio step passes axe (${size.name}, ${theme})`, async ({
      page,
      context,
      request,
    }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width: size.width, height: size.height });
      const session = await openArtistSession(context, request);
      await session.signIn();
      const beatId = await readyBeat(context.request);
      const songId = await songWithBeat(context.request, beatId);
      await saveLyrics(context.request, songId, LYRICS);
      await analysedTake(context.request, songId, beatId, voiceLike(6));
      const mix = await context.request.post(`${API}/songs/${songId}/mix`, {
        headers: writeHeaders(),
        data: {},
      });
      expect(mix.status()).toBe(201);

      await page.goto(`/songs/${songId}/write`);
      await setTheme(page, theme);
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const found: string[] = [];
      const step = async (segment: string) => {
        await page.goto(`/songs/${songId}/${segment}`);
        // The song's own heading, not the sr-only one the studio shows while it opens.
        await expect(page.locator("h1[lang='ur-Latn']")).toBeVisible();
        await expect(
          page.getByRole("status").filter({ hasText: /^(Loading|Opening)/u }),
        ).toHaveCount(0, { timeout: 15_000 });
        found.push(...(await violations(page, segment)));
      };

      await step("write");
      if (size.name === "desktop") {
        await page.getByRole("button", { name: "Co-writer", exact: true }).click();
        await expect(page.getByRole("complementary", { name: "Studio panel" })).toBeVisible();
        found.push(...(await violations(page, "write + co-writer")));
        await page.getByRole("button", { name: /^Timeline/u }).click();
        await expect(page.getByRole("region", { name: "Timeline" })).toBeVisible();
        found.push(...(await violations(page, "write + timeline")));
      } else {
        const rail = page.getByRole("navigation", { name: "Song" });
        await rail.getByRole("button", { name: /^2\/6/u }).click();
        await expect(page.getByRole("dialog", { name: "Song steps" })).toBeVisible();
        found.push(...(await violations(page, "steps sheet")));
        await page.keyboard.press("Escape");
        await page.getByRole("button", { name: "Timeline" }).click();
        await expect(page.getByRole("dialog", { name: "Timeline" })).toBeVisible();
        found.push(...(await violations(page, "timeline sheet")));
        await page.getByRole("button", { name: "Close the timeline" }).click();
      }
      await step("record");
      await step("stems");
      await step("mix");
      await step("release");
      expect(found).toEqual([]);
    });
  }
}
