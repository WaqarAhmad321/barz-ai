import { expect, test, type Page } from "@playwright/test";
import { mailedToken, PASSWORD, uniqueEmail } from "./support/stack.js";

const NEW_PASSWORD = "verse-two-hook-77";
const CHANGED_PASSWORD = "third-verse-hook-91";

async function signInThroughForm(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

async function signOutThroughMenu(page: Page): Promise<void> {
  await page.getByRole("button", { name: /account menu/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in");
}

test("E2E-AUTH-01 sign up, verify, sign in, reset, change password and delete the account", async ({
  page,
}) => {
  const email = uniqueEmail();

  await page.goto("/sign-up");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/verify-email");
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  const verifyToken = await mailedToken(email, "verify_email");
  await page.goto(`/verify-email#token=${verifyToken}`);
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
  await expect(page).toHaveURL("/verify-email");
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(page).toHaveURL("/onboarding");

  await page.getByLabel("Artist name").fill("Raat Ka Raja");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page).toHaveURL("/");

  await signOutThroughMenu(page);
  await signInThroughForm(page, email, PASSWORD);
  await expect(page).toHaveURL("/");
  await signOutThroughMenu(page);

  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password-1");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("Email or password is incorrect")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();

  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("If an account exists for that email")).toBeVisible();

  const resetToken = await mailedToken(email, "reset_password");
  await page.goto(`/reset-password#token=${resetToken}`);
  await expect(page).toHaveURL("/reset-password");
  await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("Confirm new password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page).toHaveURL("/sign-in");
  await expect(page.getByText("Password changed. Sign in with your new password.")).toBeVisible();

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");

  await page.goto("/settings/account");
  await page.getByLabel("Current password").fill(NEW_PASSWORD);
  await page.getByLabel("New password", { exact: true }).fill(CHANGED_PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed. Other devices were signed out.")).toBeVisible();

  await page.getByRole("button", { name: "Delete account" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("button", { name: "Delete my account" })).toBeDisabled();
  await dialog.getByLabel("Your password", { exact: true }).fill("wrong-password-123");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(dialog.getByText("That password isn't right. Try again.")).toBeVisible();
  await dialog.getByLabel("Your password", { exact: true }).fill(CHANGED_PASSWORD);
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL("/sign-in");
  await expect(page.getByText("Your account is being deleted")).toBeVisible();

  await signInThroughForm(page, email, CHANGED_PASSWORD);
  await expect(page.getByText("Email or password is incorrect")).toBeVisible();
});
