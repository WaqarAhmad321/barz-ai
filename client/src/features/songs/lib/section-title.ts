import type { Draft, Section, SectionType } from "@barz/shared";

export const SECTION_TYPE_LABELS: Record<SectionType, string> = {
  intro: "Intro",
  verse: "Verse",
  pre_hook: "Pre-hook",
  hook: "Hook",
  chorus: "Chorus",
  bridge: "Bridge",
  outro: "Outro",
  other: "Section",
};

// A blank label shows as the type and its number among sections of that type ("Verse 2").
export function sectionTitle(draft: Draft, section: Section): string {
  if (section.label.trim() !== "") {
    return section.label;
  }
  const sameType = draft.sections.filter((s) => s.type === section.type);
  const name = SECTION_TYPE_LABELS[section.type];
  if (sameType.length < 2) {
    return name;
  }
  return `${name} ${String(sameType.indexOf(section) + 1)}`;
}
