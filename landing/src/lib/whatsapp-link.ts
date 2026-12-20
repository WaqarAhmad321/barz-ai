const SEPARATORS = /[\s+\-().]/g;
const PHONE_DIGITS = /^\d{8,15}$/;
const INTERNATIONAL_PREFIX = "00";

export function createWhatsappLink(number: string | undefined, text: string): string | null {
  if (!number) return null;
  const stripped = number.replace(SEPARATORS, "");
  const digits = stripped.startsWith(INTERNATIONAL_PREFIX)
    ? stripped.slice(INTERNATIONAL_PREFIX.length)
    : stripped;
  if (!PHONE_DIGITS.test(digits)) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
