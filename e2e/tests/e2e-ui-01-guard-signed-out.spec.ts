import { expect, test } from "@playwright/test";
import { openArtistSession } from "./support/session.js";

const DEEP_LINK = "/songs/65f1c0ffee0123456789abcd/history?x=1";
const SIGN_IN_WITH_NEXT = "/sign-in?next=%2Fsongs%2F65f1c0ffee0123456789abcd%2Fhistory%3Fx%3D1";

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
