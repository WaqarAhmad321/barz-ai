import type { RateLimitPolicy } from "../../core/rate-limit/window.js";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const policy = (name: string, limit: number, window_ms: number): RateLimitPolicy => ({
  name,
  limit,
  window_ms,
});

export const AUTH_POLICIES = {
  signup_ip: policy("signup_ip", 20, HOUR_MS),
  signup_email_notice: policy("signup_email_notice", 3, HOUR_MS),
  login_ip: policy("login_ip", 50, 15 * MINUTE_MS),
  login_email_ip: policy("login_email_ip", 10, 15 * MINUTE_MS),
  login_email: policy("login_email", 30, HOUR_MS),
  verify_token_ip: policy("verify_token_ip", 20, 15 * MINUTE_MS),
  verify_resend_cooldown: policy("verify_resend_cooldown", 1, MINUTE_MS),
  verify_resend_daily: policy("verify_resend_daily", 5, DAY_MS),
  reset_request_ip: policy("reset_request_ip", 10, HOUR_MS),
  reset_request_email: policy("reset_request_email", 3, HOUR_MS),
  reset_confirm_ip: policy("reset_confirm_ip", 10, 15 * MINUTE_MS),
  password_recheck: policy("password_recheck", 5, 15 * MINUTE_MS),
} as const;
