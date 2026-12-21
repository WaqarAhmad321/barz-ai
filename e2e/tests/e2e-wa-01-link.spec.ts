import { expect, test, type APIRequestContext } from "@playwright/test";
import { openArtistSession } from "./support/session.js";
import { SETUP_API } from "./support/stack.js";

// The same token docker-compose.e2e.yml and playwright.config.ts give the server.
const INTEGRATION_TOKEN = "e2e-integration-token-0123456789abcdef";
const PHONE_DIGITS = 10_000_000;

function randomPhone(): string {
  return `9230${String(Math.floor(Math.random() * PHONE_DIGITS)).padStart(7, "0")}`;
}

// Stands in for n8n: the same call it makes for every WhatsApp message.
async function sendFromPhone(
  request: APIRequestContext,
  phone: string,
  messageId: string,
  text: string,
): Promise<void> {
  const response = await request.post(`${SETUP_API}/integrations/whatsapp/messages`, {
    headers: { "X-Integration-Token": INTEGRATION_TOKEN },
    data: { message_id: messageId, from: phone, text },
  });
  expect(response.status()).toBe(200);
}

test("E2E-WA-01 link a phone, capture an idea and a song from the bot, then unlink", async ({
  page,
  context,
  request,
}) => {
  const session = await openArtistSession(context, request);
  await session.signIn();
  const phone = randomPhone();
  const runId = `e2e-wa-${String(Date.now())}`;

  await page.goto("/settings/account");
  await page
    .getByRole("navigation", { name: "Settings" })
    .getByRole("link", { name: "WhatsApp" })
    .click();
  await expect(page).toHaveURL(/\/settings\/whatsapp$/);
  await expect(page.getByText("Connect WhatsApp")).toBeVisible();

  await page.getByRole("button", { name: "Get a code" }).click();
  const codeText = await page.getByLabel(/^Code \d+/).textContent();
  const code = (codeText ?? "").trim();
  expect(code).toMatch(/^\d{6,}$/);

  await sendFromPhone(request, phone, `${runId}-link`, `link ${code}`);
  await expect(page.getByText("WhatsApp connected")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(new RegExp(`\\+92•+${phone.slice(-4)}`))).toBeVisible();

  await sendFromPhone(request, phone, `${runId}-idea`, "idea Monsoon on Tariq Road");
  await sendFromPhone(
    request,
    phone,
    `${runId}-new`,
    "new Shehar Ki Raat: khaali platform / raat ki train",
  );

  await page.goto("/ideas");
  await expect(
    page.getByRole("list", { name: "Your ideas" }).getByText("Monsoon on Tariq Road"),
  ).toBeVisible();

  await page.goto("/");
  await expect(page.getByText("Shehar Ki Raat").first()).toBeVisible();

  await page.goto("/settings/whatsapp");
  await page.getByRole("button", { name: "Unlink" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Unlink" }).click();
  await expect(page.getByText("Connect WhatsApp")).toBeVisible();
  await expect(page.getByRole("button", { name: "Get a code" })).toBeVisible();
});
