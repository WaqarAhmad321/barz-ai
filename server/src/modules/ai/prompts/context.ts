import type { Brief, Draft, SongBeat, SongStatus } from "@barz/shared";
import type { LyricsAnalysis } from "@barz/shared/engine";

const FULL_DRAFT_BARS = 120;
const PITCH_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const FORMAL_SHARE = 0.15;

export interface ContextInput {
  readonly artist: { name: string | null; languages: readonly string[]; genres: readonly string[] };
  readonly song: { title: string; status: SongStatus; brief: Brief; beat: SongBeat | null };
  readonly draft: Draft;
  readonly analysis: LyricsAnalysis;
  readonly selection?: { section_id: string; bar_ids: readonly string[] } | null;
  readonly focus_section_id?: string | null;
  readonly recent_outcomes?: readonly string[];
}

// Refs the model sees (B12, S3) and the ids they stand for; ids never reach the model.
export interface RefMap {
  readonly barRef: ReadonlyMap<string, string>;
  readonly sectionRef: ReadonlyMap<string, string>;
  readonly bars: ReadonlyMap<string, { section_id: string; bar_id: string }>;
  readonly sections: ReadonlyMap<string, string>;
}

export interface SongContext {
  readonly text: string;
  readonly refs: RefMap;
}

// The artist's text can't close the block or open a new one.
function safe(text: string): string {
  return text.replaceAll("<", "‹").replaceAll(">", "›");
}

function sectionName(type: string, label: string, ordinal: number): string {
  if (label.trim() !== "") {
    return label;
  }
  const name = type.replace("_", "-");
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${String(ordinal)}`;
}

export function buildRefs(draft: Draft): RefMap {
  const barRef = new Map<string, string>();
  const sectionRef = new Map<string, string>();
  const bars = new Map<string, { section_id: string; bar_id: string }>();
  const sections = new Map<string, string>();
  let barNumber = 0;
  draft.sections.forEach((section, index) => {
    const sRef = `S${String(index + 1)}`;
    sectionRef.set(section.id, sRef);
    sections.set(sRef, section.id);
    for (const bar of section.bars) {
      barNumber += 1;
      const bRef = `B${String(barNumber)}`;
      barRef.set(bar.id, bRef);
      bars.set(bRef, { section_id: section.id, bar_id: bar.id });
    }
  });
  return { barRef, sectionRef, bars, sections };
}

function briefLines(brief: Brief): string[] {
  const lines: string[] = [];
  if (brief.theme !== null) lines.push(`Theme: ${safe(brief.theme)}`);
  if (brief.moods.length > 0) lines.push(`Moods: ${brief.moods.join(", ")}`);
  if (brief.tone !== null) lines.push(`Tone: ${safe(brief.tone)}`);
  if (brief.story !== null) lines.push(`Story: ${safe(brief.story)}`);
  if (brief.notes !== null) lines.push(`Notes: ${safe(brief.notes)}`);
  if (brief.bpm_min !== null || brief.bpm_max !== null) {
    lines.push(`Target BPM: ${String(brief.bpm_min ?? "?")}–${String(brief.bpm_max ?? "?")}`);
  }
  lines.push(
    `Languages: ${brief.language_mix.languages.join(", ")} (${brief.language_mix.balance.replace("_", " ")})`,
  );
  return lines;
}

// Deterministic for the same input, so identical songs build identical prompts.
export function buildSongContext(input: ContextInput): SongContext {
  const { draft, analysis } = input;
  const refs = buildRefs(draft);
  const lines: string[] = ["<song_context>"];
  const { artist, song } = input;
  if (artist.name !== null) {
    lines.push(`Artist: ${safe(artist.name)}`);
  }
  if (artist.languages.length > 0) lines.push(`Artist languages: ${artist.languages.join(", ")}`);
  if (artist.genres.length > 0) lines.push(`Genres: ${artist.genres.join(", ")}`);
  lines.push(`Song: "${safe(song.title)}" (status: ${song.status})`);
  lines.push(...briefLines(song.brief));
  if (song.beat !== null) {
    const bpm = song.beat.bpm === null ? "unknown BPM" : `${String(Math.round(song.beat.bpm))} BPM`;
    const key =
      song.beat.key === null
        ? ""
        : `, key ${PITCH_NAMES[song.beat.key.pitch_class] ?? "?"} ${song.beat.key.mode}`;
    lines.push(`Beat: ${bpm}${key}`);
  }
  const mix = analysis.language_mix;
  lines.push(
    `Measured language mix: English ${String(Math.round(mix.en_pct))}%, Roman Urdu ${String(Math.round(mix.ru_pct))}%, Urdu script ${String(Math.round(mix.ur_pct))}%`,
  );

  const totalBars = draft.sections.reduce((sum, section) => sum + section.bars.length, 0);
  const focus = input.focus_section_id ?? input.selection?.section_id ?? null;
  const focusIndex = draft.sections.findIndex((section) => section.id === focus);
  const ordinals = new Map<string, number>();
  if (totalBars === 0) {
    lines.push("The draft is empty.");
  }
  analysis.sections.forEach((section, index) => {
    const ordinal = (ordinals.get(section.type) ?? 0) + 1;
    ordinals.set(section.type, ordinal);
    const sRef = refs.sectionRef.get(section.id) ?? `S${String(index + 1)}`;
    const register = section.formal_share >= FORMAL_SHARE ? "poetic" : "conversational";
    const label = draft.sections.find((candidate) => candidate.id === section.id)?.label ?? "";
    const header = `${sRef} ${sectionName(section.type, label, ordinal)} (scheme ${section.scheme.letters.map((l) => l ?? "-").join("")}, ${section.scheme.pattern}, register ${register})`;
    const near = focusIndex < 0 || Math.abs(index - focusIndex) <= 1;
    if (totalBars > FULL_DRAFT_BARS && !near) {
      lines.push(`${header}: ${String(section.bars.length)} bars, not shown`);
      return;
    }
    lines.push(header);
    for (const bar of section.bars) {
      const bRef = refs.barRef.get(bar.id) ?? "B?";
      if (bar.text.trim() === "") {
        lines.push(`${bRef} (empty)`);
        continue;
      }
      const parts = [`${String(bar.syllables.count)} syl`];
      if (bar.pace !== null) parts.push(`${bar.pace.per_beat.toFixed(1)}/beat`);
      if (bar.end !== null) parts.push(`end "${safe(bar.end.text)}"`);
      if (bar.letter !== null) parts.push(bar.letter);
      if (bar.radif !== null) parts.push(`refrain "${safe(bar.radif.text)}"`);
      lines.push(`${bRef} [${parts.join(", ")}] ${safe(bar.text)}`);
    }
  });
  if (input.selection !== undefined && input.selection !== null) {
    const selected = input.selection.bar_ids.map((id) => refs.barRef.get(id) ?? "?");
    lines.push(`The artist selected ${selected.join(", ")}.`);
  }
  for (const outcome of input.recent_outcomes ?? []) {
    lines.push(`Recent suggestion: ${safe(outcome)}`);
  }
  lines.push("</song_context>");
  return { text: lines.join("\n"), refs };
}
