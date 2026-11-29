import { Types } from "mongoose";
import { objectId } from "@barz/shared";

export function toObjectIdOrNull(id: string): Types.ObjectId | null {
  return objectId.safeParse(id).success ? new Types.ObjectId(id) : null;
}

export function toOwnerObjectId(ownerId: string): Types.ObjectId {
  const id = toObjectIdOrNull(ownerId);
  if (id === null) {
    throw new Error("Owner ids are 24-character hex strings.");
  }
  return id;
}
