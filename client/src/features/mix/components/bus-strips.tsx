import type { Mix, MixPatch } from "@barz/shared";
import { Label } from "@/shared/ui/label";
import { Switch } from "@/shared/ui/switch";

export function BeatStrip({
  mix,
  onEdit,
}: {
  readonly mix: Mix;
  readonly onEdit: (patch: MixPatch) => void;
}) {
  const { beat } = mix;
  return (
    <section
      aria-label="Beat track"
      className="grid w-60 shrink-0 content-start gap-3 rounded-md border border-line bg-surface p-3"
    >
      <span className="type-label text-ink">Beat</span>
      <div className="flex items-center gap-2">
        <Switch
          id="beat-render-mute"
          checked={beat.mute}
          onCheckedChange={(mute) => {
            onEdit({ beat: { mute } });
          }}
        />
        <Label htmlFor="beat-render-mute">Leave the beat out of the render</Label>
      </div>
    </section>
  );
}
