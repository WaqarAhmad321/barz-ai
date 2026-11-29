const ID_BYTES = 9;

// 12 url-safe characters, inside the contract's 8–36 id pattern.
export function newDraftId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_BYTES));
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_");
}
