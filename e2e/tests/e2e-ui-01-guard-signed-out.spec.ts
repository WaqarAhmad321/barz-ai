import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";

const SONG_ID = "65f1c0ffee0123456789abcd";
const DEEP_LINK = `/songs/${SONG_ID}/history?x=1`;
const SIGN_IN_WITH_NEXT = `/sign-in?next=%2Fsongs%2F${SONG_ID}%2Fhistory%3Fx%3D1`;

test("E2E-UI-01 a deep link signed out goes through sign-in and back", async ({
  page,
  context,
  request,
}) => {
  const session = await openArtistSession(context, request);
  await page.goto("/credits");
  await page.goto(DEEP_LINK);
  await expect(page).toHaveURL(SIGN_IN_WITH_NEXT);

  await page.goBack();
  await expect(page).toHaveURL("/credits");
  await page.goForward();
  await expect(page).toHaveURL(SIGN_IN_WITH_NEXT);

  await session.signInThroughPage(page);
  await expect(page).toHaveURL(DEEP_LINK);
});

const REDIRECT_CHAINS = [
  ["/settings", "/sign-in?next=%2Fsettings%2Faccount"],
  [`/songs/${SONG_ID}`, `/sign-in?next=%2Fsongs%2F${SONG_ID}%2Fwrite`],
] as const;

for (const [deepLink, signIn] of REDIRECT_CHAINS) {
  test(`E2E-UI-01 ${deepLink} redirects twice and Back still reaches the page before`, async ({
    page,
    context,
    request,
  }) => {
    await openArtistSession(context, request);
    await page.goto("/credits");
    await page.goto(deepLink);
    await expect(page).toHaveURL(signIn);

    await page.goBack();
    await expect(page).toHaveURL("/credits");
  });
}
