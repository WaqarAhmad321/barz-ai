import { ValidationError } from "../../core/http/errors.js";

const OBJECT_ID = /^[0-9a-f]{24}$/u;

export function encodeCursor(id: string): string {
  return Buffer.from(id, "utf8").toString("base64url");
}

export function decodeCursor(cursor: string | undefined): string | null {
  if (cursor === undefined) {
    return null;
  }
  const id = Buffer.from(cursor, "base64url").toString("utf8");
  if (!OBJECT_ID.test(id)) {
    throw new ValidationError({ cursor: ["Must be a cursor returned by a previous page."] });
  }
  return id;
}
