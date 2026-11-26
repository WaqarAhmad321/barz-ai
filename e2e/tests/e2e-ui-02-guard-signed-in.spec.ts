import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";

const SONG_ID = "65f1c0ffee0123456789abcd";

test("E2E-UI-02 guest pages send a signed-in artist on", async ({ page, context, request }) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  await page.goto("/sign-in");
  await expect(page).toHaveURL("/");
  await page.goto("/sign-up");
  await expect(page).toHaveURL("/");
  await page.goto("/sign-in?next=/beats");
  await expect(page).toHaveURL("/beats");
});

const NEXT_CHAINS = [
  ["/sign-in?next=%2Fsettings", "/settings/account"],
  [`/sign-in?next=%2Fsongs%2F${SONG_ID}`, `/songs/${SONG_ID}/write`],
] as const;

for (const [signIn, landing] of NEXT_CHAINS) {
  test(`E2E-UI-02 ${signIn} redirects twice and Back still reaches the page before`, async ({
    page,
    context,
    request,
  }) => {
    const session = await openArtistSession(context, request);
    await session.signIn();
    await page.goto("/credits");
    await page.goto(signIn);
    await expect(page).toHaveURL(landing);

    await page.goBack();
    await expect(page).toHaveURL("/credits");
  });
}
