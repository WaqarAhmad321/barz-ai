// Local demo data (`pnpm --filter @barz/server seed`): each module registers a seeder through
// core.addSeeder, and they run in registration order (auth first), each seeing what the earlier
// ones made. Seeders go through the module's real services and are safe to run twice.
export interface DemoSeed {
  artist: { id: string; email: string } | null;
  song_id: string | null;
  beat_id: string | null;
  take_id: string | null;
}

export type Seeder = (seed: Readonly<DemoSeed>) => Promise<Partial<DemoSeed>>;

export interface SeedRun {
  seed: DemoSeed;
  seeders: string[];
}

export interface SeedRegistry {
  add(module: string, seeder: Seeder): void;
  run(): Promise<SeedRun>;
}

export function createSeedRegistry(): SeedRegistry {
  const seeders: { module: string; seeder: Seeder }[] = [];
  return {
    add(module, seeder) {
      if (seeders.some((entry) => entry.module === module)) {
        throw new Error(`The ${module} module already registered a seeder.`);
      }
      seeders.push({ module, seeder });
    },
    async run() {
      let seed: DemoSeed = { artist: null, song_id: null, beat_id: null, take_id: null };
      for (const { seeder } of seeders) {
        seed = { ...seed, ...(await seeder(seed)) };
      }
      return { seed, seeders: seeders.map((entry) => entry.module) };
    },
  };
}
