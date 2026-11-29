import type { Seeder } from "../../core/seed.js";
import type { ProfileService } from "./profile.service.js";

const DEMO_PROFILE = {
  artist_name: "Demo MC",
  bio: "Karachi nights, Lahore beats. Writing in Roman Urdu and English.",
  languages: ["roman_urdu", "english"],
  genres: ["desi_hip_hop", "boom_bap"],
} as const;

export function createProfileSeeder(profiles: ProfileService): Seeder {
  return async (seed) => {
    if (seed.artist === null) {
      return {};
    }
    await profiles.updateProfile(seed.artist.id, {
      ...DEMO_PROFILE,
      languages: [...DEMO_PROFILE.languages],
      genres: [...DEMO_PROFILE.genres],
    });
    return {};
  };
}
