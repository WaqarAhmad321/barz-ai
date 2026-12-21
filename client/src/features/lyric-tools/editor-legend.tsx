import { Switch } from "@/shared/ui/switch";
import { flowStrip, type FlowStrip as Strip } from "./lib/flow-strip";
import { slotColour, useLyricLayer } from "./lyric-layer-context";

const SWITCH_ID = "rhymes-visible";
// A column reaches full height at this many syllables; longer bars are clipped to it.
const FULL_COLUMN_SYLLABLES = 20;
const COLUMN_MAX_PX = 28;
const COLUMN_MIN_PX = 3;

function columnHeight(syllables: number): number {
  const share = Math.min(1, syllables / FULL_COLUMN_SYLLABLES);
  return Math.max(COLUMN_MIN_PX, Math.round(share * COLUMN_MAX_PX));
}

function syllableRange(strip: Strip): string {
  return strip.min_syllables === strip.max_syllables
    ? `${String(strip.min_syllables)} syllables`
    : `${String(strip.min_syllables)}–${String(strip.max_syllables)} syllables`;
}

// The flow strip under the Write heading: one column per written bar, as tall as its syllables,
// coloured by its rhyme family while rhymes show, then the scheme section by section.
function FlowStrip({ strip, coloured }: { strip: Strip; coloured: boolean }) {
  if (strip.bars.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
      <figure
        aria-label={`Syllables per bar, ${syllableRange(strip)}`}
        className="flex h-7 items-end gap-[3px]"
      >
        {strip.bars.map((bar) => (
          <span
            key={bar.id}
            title={`Bar ${String(bar.number)}: ${String(bar.syllables)} syllables`}
            className="w-1.5 rounded-t-xs bg-ink-faint"
            style={{
              height: columnHeight(bar.syllables),
              backgroundColor: coloured ? slotColour(bar.slot) : undefined,
            }}
          />
        ))}
      </figure>
      <p className="flex flex-wrap items-baseline gap-x-3 type-data text-ink-soft">
        <span>{syllableRange(strip)}</span>
        <span>Scheme {strip.scheme.join(" ")}</span>
      </p>
    </div>
  );
}

export function EditorLegend() {
  const layer = useLyricLayer();
  if (layer === null) {
    return null;
  }
  const families = layer.analysis?.families ?? [];
  return (
    <div className="flex flex-col gap-3 border-b border-line pb-4">
      {layer.analysis !== null && (
        <FlowStrip strip={flowStrip(layer.analysis)} coloured={layer.visible} />
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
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
    </div>
  );
}
