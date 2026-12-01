import { Schema, type Connection } from "mongoose";
import {
  ARTIST_NAME_MAX,
  BIO_MAX,
  CUSTOM_GENRES_MAX,
  CUSTOM_LANGUAGES_MAX,
  GENRE_IDS,
  GENRES_TOTAL_MAX,
  LANGUAGES_TOTAL_MAX,
  SONG_LANGUAGES,
} from "@barz/shared";

const CUSTOM_ENTRY_MAX = 30;

const arrayMax = (max: number) => ({
  validator: (values: readonly unknown[]) => values.length <= max,
  message: `At most ${String(max)} entries.`,
});

const profileSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, required: true },
    artist_name: { type: String, default: null, minlength: 1, maxlength: ARTIST_NAME_MAX },
    bio: { type: String, default: "", maxlength: BIO_MAX },
    genres: {
      type: [{ type: String, enum: GENRE_IDS }],
      default: [],
      validate: arrayMax(GENRES_TOTAL_MAX),
    },
    custom_genres: {
      type: [{ type: String, maxlength: CUSTOM_ENTRY_MAX }],
      default: [],
      validate: arrayMax(CUSTOM_GENRES_MAX),
    },
    languages: {
      type: [{ type: String, enum: SONG_LANGUAGES }],
      default: [],
      validate: arrayMax(LANGUAGES_TOTAL_MAX),
    },
    custom_languages: {
      type: [{ type: String, maxlength: CUSTOM_ENTRY_MAX }],
      default: [],
      validate: arrayMax(CUSTOM_LANGUAGES_MAX),
    },
    avatar_file_id: { type: Schema.Types.ObjectId, default: null },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "profiles", versionKey: false, strict: "throw", autoIndex: false },
);
profileSchema.index({ user_id: 1 }, { unique: true });

function compile(db: Connection) {
  return db.model("Profile", profileSchema);
}
export type ProfileModel = ReturnType<typeof compile>;

const models = new WeakMap<Connection, ProfileModel>();

export function profileModel(db: Connection): ProfileModel {
  let model = models.get(db);
  if (model === undefined) {
    model = compile(db);
    models.set(db, model);
  }
  return model;
}
