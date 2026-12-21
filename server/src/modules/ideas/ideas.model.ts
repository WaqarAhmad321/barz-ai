import { Schema, type Connection } from "mongoose";
import { IDEA_LINK_MAX, IDEA_LINKS_MAX, IDEA_SOURCES, IDEA_TEXT_MAX } from "@barz/shared";

export const ideaSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    text: { type: String, required: true, minlength: 1, maxlength: IDEA_TEXT_MAX * 2 },
    links: {
      type: [{ type: String, maxlength: IDEA_LINK_MAX }],
      default: [],
      validate: (links: string[]) => links.length <= IDEA_LINKS_MAX,
    },
    source: { type: String, enum: IDEA_SOURCES, required: true },
    song_id: { type: Schema.Types.ObjectId, default: null },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "ideas", versionKey: false, strict: "throw", autoIndex: false },
);
ideaSchema.index({ owner_id: 1, created_at: -1, _id: -1 });

function compile(db: Connection) {
  return db.model("Idea", ideaSchema);
}
export type IdeaModel = ReturnType<typeof compile>;

const models = new WeakMap<Connection, IdeaModel>();

export function ideaModel(db: Connection): IdeaModel {
  let model = models.get(db);
  if (model === undefined) {
    model = compile(db);
    models.set(db, model);
  }
  return model;
}
