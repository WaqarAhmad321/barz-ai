import { expect, test } from "@playwright/test";
import { bar, signedInWithSong, waitForSaved } from "./support/songs.js";

test("E2E-LYR-01 rhyming bars light up in one family colour with a legend", async ({
  page,
  context,
  request,
}) => {
  await signedInWithSong(page, context, request);
  await bar(page, 1).click();
  await page.keyboard.type("Gira tha jab, koi na bana mera yaar");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Aaj wohi log kehte, bhai tu toh hai star");
  await waitForSaved(page);

  await expect(page.getByText("Loading rhyme dictionary…")).toBeHidden({ timeout: 15_000 });
  const marks = page.locator("[data-rhyme-family]");
  await expect(marks).toHaveCount(2, { timeout: 10_000 });
  const families = await marks.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-rhyme-family")),
  );
  expect(new Set(families).size).toBe(1);
  await expect(marks.first()).toHaveText("aar");
  // The layer's text is transparent, so an unresolved colour would leave the underline invisible.
  const underline = await marks
    .first()
    .evaluate((node) => getComputedStyle(node).textDecorationColor);
  expect(underline).not.toBe("rgba(0, 0, 0, 0)");
  await expect(
    page.getByRole("list", { name: "Rhyme families" }).getByText("A", { exact: true }),
  ).toBeVisible();

  await page.getByLabel("Rhymes").click();
  await expect(marks).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Rhymes")).not.toBeChecked();
  await page.getByLabel("Rhymes").click();
  await expect(marks).toHaveCount(2, { timeout: 10_000 });
});

test("E2E-LYR-02 the flow panel shows the scheme and the finder inserts a rhyme", async ({
  page,
  context,
  request,
}) => {
  await signedInWithSong(page, context, request);
  await page.setViewportSize({ width: 1440, height: 900 });
  await bar(page, 1).click();
  await page.keyboard.type("Raat ki baat hai, dil mein jeet");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Beat pe chalta, main hoon");
  await waitForSaved(page);

  await page.getByRole("button", { name: "Flow" }).click();
  const panel = page.getByRole("complementary", { name: "Studio panel" });
  await expect(panel.getByRole("tab", { name: "Flow" })).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByRole("list", { name: /bars$/ })).toBeVisible({ timeout: 10_000 });

  await panel.getByRole("tab", { name: "Rhymes" }).click();
  await panel.getByLabel("Find rhymes for").fill("jeet");
  const results = panel.getByRole("list", { name: "Rhymes" });
  await expect(results.getByRole("button", { name: /^street/ })).toBeVisible({ timeout: 15_000 });

  await bar(page, 2).click();
  await page.keyboard.press("End");
  await panel.getByRole("button", { name: /^street/ }).click();
  await expect(bar(page, 2)).toHaveValue("Beat pe chalta, main hoon street");
  await waitForSaved(page);
});
