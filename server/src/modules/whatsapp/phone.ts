// Pakistan: a national number such as 0300 1234567 belongs to +92.
const DEFAULT_COUNTRY_CODE = "92";
const PHONE_JID_SUFFIXES: ReadonlySet<string> = new Set(["@c.us", "@s.whatsapp.net"]);
const SEPARATORS = /[\s().-]/g;
const E164_DIGITS = /^[1-9]\d{7,14}$/;
const VISIBLE_TAIL_DIGITS = 4;
const MASK_CHARACTER = "•";

// ITU calling codes: 1 and 7 are one digit, these are two, every other code is three.
const ONE_DIGIT_CODES: ReadonlySet<string> = new Set(["1", "7"]);
const TWO_DIGIT_CODES: ReadonlySet<string> = new Set(
  (
    "20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 " +
    "60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98"
  ).split(" "),
);

// Any common spelling of a phone number to E.164, or null for a group, a hidden-number id or junk.
export function normalisePhone(raw: string): string | null {
  let value = raw.trim().toLowerCase();
  const at = value.indexOf("@");
  if (at !== -1) {
    if (!PHONE_JID_SUFFIXES.has(value.slice(at))) {
      return null;
    }
    // A WhatsApp id can carry a device part: 923001234567:12@c.us.
    value = value.slice(0, at).split(":")[0] ?? "";
  }
  value = value.replace(SEPARATORS, "");
  if (value.startsWith("+")) {
    value = value.slice(1);
  } else if (value.startsWith("00")) {
    value = value.slice(2);
  } else if (value.startsWith("0")) {
    value = DEFAULT_COUNTRY_CODE + value.slice(1);
  }
  return E164_DIGITS.test(value) ? `+${value}` : null;
}

function countryCodeOf(digits: string): string {
  if (ONE_DIGIT_CODES.has(digits.slice(0, 1))) return digits.slice(0, 1);
  if (TWO_DIGIT_CODES.has(digits.slice(0, 2))) return digits.slice(0, 2);
  return digits.slice(0, 3);
}

// +923001234567 → +92•••••••4567: the country code and the last four digits stay readable.
export function maskPhone(e164: string): string {
  const digits = e164.slice(1);
  const code = countryCodeOf(digits);
  const hidden = Math.max(0, digits.length - code.length - VISIBLE_TAIL_DIGITS);
  return `+${code}${MASK_CHARACTER.repeat(hidden)}${digits.slice(code.length + hidden)}`;
}
