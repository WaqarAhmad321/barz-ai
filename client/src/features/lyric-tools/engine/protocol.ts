import type {
  DraftSectionInput,
  FinderOptions,
  FinderResult,
  LyricsAnalysis,
} from "@barz/shared/engine";

export type EngineRequest =
  | {
      readonly id: number;
      readonly kind: "analyze";
      readonly sections: readonly DraftSectionInput[];
      readonly bpm: number | null;
    }
  | {
      readonly id: number;
      readonly kind: "rhymes";
      readonly query: string;
      readonly options: FinderOptions;
    };

export type EngineResponse =
  | { readonly id: number; readonly kind: "analyze"; readonly analysis: LyricsAnalysis }
  | { readonly id: number; readonly kind: "rhymes"; readonly result: FinderResult }
  | { readonly id: number; readonly kind: "error"; readonly message: string };

export interface EngineStatus {
  readonly kind: "status";
  readonly data: "packs" | "rules";
}
