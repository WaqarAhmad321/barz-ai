import { Switch } from "@/shared/ui/switch";
import { slotColour, useLyricLayer } from "./lyric-layer-context";

const SWITCH_ID = "rhymes-visible";

export function EditorLegend() {
  const layer = useLyricLayer();
  if (layer === null) {
    return null;
  }
  const families = layer.analysis?.families ?? [];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line pb-3">
      <label htmlFor={SWITCH_ID} className="flex items-center gap-2 type-label text-ink-soft">
        <Switch id={SWITCH_ID} checked={layer.visible} onCheckedChange={layer.setVisible} />
        Rhymes
      </label>
      {layer.visible && (
        <ul aria-label="Rhyme families" className="flex flex-wrap gap-x-3 gap-y-1">
          {families.map((family) => (
            <li key={family.id} className="flex items-center gap-1.5 type-label text-ink">
              <span
                aria-hidden
                className="size-2.5 rounded-full border border-line"
                style={{ backgroundColor: slotColour(family.slot) }}
              />
              <span className="font-semibold">{family.letter}</span>
              <span className="text-ink-soft">{family.label}</span>
            </li>
          ))}
        </ul>
      )}
      {layer.data === "rules" && (
        <span className="type-label text-ink-faint">Loading rhyme dictionary…</span>
      )}
    </div>
  );
}
