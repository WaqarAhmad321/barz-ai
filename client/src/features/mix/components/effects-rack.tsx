import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import type { MixPresets, MixTrack, TrackPatch } from "@barz/shared";
import { Button } from "@/shared/ui/button";
import {
  butterworthHighPass,
  highShelfBiquad,
  peakingBiquad,
  type Biquad,
} from "../lib/eq-response";
import {
  bells,
  bellsSource,
  movePatch,
  orderIsDefault,
  overridePatch,
  paramSource,
  paramValue,
  resetOrderPatch,
  resetStagePatch,
  stageHasOverrides,
  stageIsOn,
  togglePatch,
  type Bell,
} from "../lib/rack-state";
import {
  BELL_PARAMS,
  BELLS_MAX,
  NEW_BELL,
  TONE_Q,
  chainInOrder,
  isReorderable,
  type ReorderableStage,
  type StageEntry,
} from "../lib/stage-registry";
import { EFFECTS_RACK_ID, stageAnchorId } from "../lib/console-strips";
import { OFFLINE_ONLY_STAGES } from "../live";
import { EffectCard, FamilyLegend, ParamKnob, SourceMarker } from "./effect-card";
import { FrequencyScale, ResponseCurve, TransferCurve } from "./stage-visuals";

const OFFLINE_NOTE = "Live sound skips this one; you hear it in renders and the export.";

type Edit = (patch: TrackPatch | null) => void;

function knobName(entry: StageEntry, label: string): string {
  return `${entry.title} ${label.toLowerCase()}`;
}

function numberOr(value: number | null, fallback: number): number {
  return value ?? fallback;
}

function StageVisual({ entry, track }: { readonly entry: StageEntry; readonly track: MixTrack }) {
  const value = (key: string, fallback = 0) => numberOr(paramValue(track, entry.id, key), fallback);
  switch (entry.visual) {
    case "high-pass":
      return (
        <div className="grid gap-1">
          <ResponseCurve
            filters={butterworthHighPass(value("cutoff_hz", 80))}
            family={entry.family}
            label={`${entry.title} response: 24 dB per octave below ${String(Math.round(value("cutoff_hz", 80)))} Hz`}
          />
          <FrequencyScale />
        </div>
      );
    case "tone": {
      const filters: Biquad[] = [
        peakingBiquad(value("warmth_hz", 200), value("warmth_db"), TONE_Q.warmth),
        peakingBiquad(value("presence_hz", 4000), value("presence_db"), TONE_Q.presence),
        highShelfBiquad(value("air_hz", 10_000), value("air_db"), TONE_Q.air),
      ];
      return (
        <div className="grid gap-1">
          <ResponseCurve
            filters={filters}
            family={entry.family}
            label={`${entry.title} response: warmth ${value("warmth_db").toFixed(1)} dB, presence ${value("presence_db").toFixed(1)} dB, air ${value("air_db").toFixed(1)} dB`}
          />
          <FrequencyScale />
        </div>
      );
    }
    case "compressor":
      return (
        <div className="flex items-center gap-3">
          <TransferCurve
            steps={[
              { thresholdDb: value("peak_threshold_db"), ratio: value("peak_ratio", 1) },
              { thresholdDb: value("leveler_threshold_db"), ratio: value("leveler_ratio", 1) },
            ]}
            family={entry.family}
            label={`${entry.title} transfer curve`}
          />
          <p className="type-label">
            Output against input level. Above each threshold, the level rises by 1 dB for every
            ratio dB in; the dashed line is no compression.
          </p>
        </div>
      );
    default:
      return null;
  }
}

function bellValue(bell: Bell, key: string): number | null {
  const values: Readonly<Record<string, number | undefined>> = bell;
  return values[key] ?? null;
}

function BellsEditor({
  entry,
  track,
  onEdit,
}: {
  readonly entry: StageEntry;
  readonly track: MixTrack;
  readonly onEdit: Edit;
}) {
  const list = bells(track);
  const source = bellsSource(track);
  const save = (next: readonly Bell[]) => {
    onEdit(overridePatch(entry.id, "bells", next));
  };
  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <ResponseCurve
          filters={list.map((bell) => peakingBiquad(bell.freq_hz, bell.gain_db, bell.q))}
          family={entry.family}
          label={
            list.length === 0
              ? `${entry.title} response: flat`
              : `${entry.title} response: ${list.map((bell) => `${bell.gain_db.toFixed(1)} dB at ${String(Math.round(bell.freq_hz))} Hz`).join(", ")}`
          }
        />
        <FrequencyScale />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="type-label">Bells</span>
        <SourceMarker source={source} />
        {source === "override" && (
          <Button
            variant="ghost"
            size="dense"
            onClick={() => {
              onEdit(overridePatch(entry.id, "bells", null));
            }}
          >
            Back to auto bells
          </Button>
        )}
      </div>
      {list.length === 0 && (
        <p className="type-body text-ink-soft">
          No bells. Auto adds one when it hears mud, boxiness or harshness; add one to cut a
          frequency yourself.
        </p>
      )}
      <ol className="grid gap-2">
        {list.map((bell, index) => {
          const number = index + 1;
          return (
            // Bells have no id: a bell is its slot in the list, so the slot number is the key.
            <li
              key={`bell-${String(number)}`}
              className="flex flex-wrap items-start gap-2 rounded-sm border border-line p-2"
            >
              <span className="w-10 pt-1 type-label">Bell {number}</span>
              {BELL_PARAMS.map((spec) => (
                <ParamKnob
                  key={spec.key}
                  spec={spec}
                  name={`Bell ${String(number)} ${spec.label.toLowerCase()}`}
                  value={bellValue(bell, spec.key)}
                  source={null}
                  onChange={(value) => {
                    save(
                      list.map((item, at) =>
                        at === index ? { ...item, [spec.key]: value } : item,
                      ),
                    );
                  }}
                />
              ))}
              <Button
                variant="ghost"
                size="icon-dense"
                aria-label={`Remove bell ${String(number)}`}
                onClick={() => {
                  save(list.filter((_, at) => at !== index));
                }}
              >
                <X aria-hidden />
              </Button>
            </li>
          );
        })}
      </ol>
      {list.length < BELLS_MAX && (
        <Button
          variant="secondary"
          size="dense"
          className="justify-self-start"
          onClick={() => {
            save([...list, NEW_BELL]);
          }}
        >
          <Plus aria-hidden />
          Add bell
        </Button>
      )}
    </div>
  );
}

function MoveButtons({
  stage,
  title,
  order,
  onEdit,
}: {
  readonly stage: ReorderableStage;
  readonly title: string;
  readonly order: readonly ReorderableStage[];
  readonly onEdit: Edit;
}) {
  const earlier = movePatch(order, stage, -1);
  const later = movePatch(order, stage, 1);
  return (
    <>
      <Button
        variant="ghost"
        size="dense"
        aria-label={`Move ${title} earlier`}
        disabled={earlier === null}
        onClick={() => {
          onEdit(earlier);
        }}
      >
        <ArrowUp aria-hidden />
      </Button>
      <Button
        variant="ghost"
        size="dense"
        aria-label={`Move ${title} later`}
        disabled={later === null}
        onClick={() => {
          onEdit(later);
        }}
      >
        <ArrowDown aria-hidden />
      </Button>
    </>
  );
}

function StageCard({
  entry,
  step,
  track,
  live,
  order,
  macroNames,
  onEdit,
}: {
  readonly entry: StageEntry;
  readonly step: number;
  readonly track: MixTrack;
  readonly live: boolean;
  readonly order: readonly ReorderableStage[];
  readonly macroNames: Readonly<Record<string, string>>;
  readonly onEdit: Edit;
}) {
  const on = stageIsOn(track, entry);
  const offline = live && OFFLINE_ONLY_STAGES.some((stage) => stage === entry.id);
  return (
    <EffectCard
      title={entry.title}
      {...(offline ? { note: OFFLINE_NOTE } : {})}
      {...(isReorderable(entry.id)
        ? {
            actions: (
              <MoveButtons stage={entry.id} title={entry.title} order={order} onEdit={onEdit} />
            ),
          }
        : {})}
      description={entry.description}
      family={entry.family}
      step={step}
      toggle={
        entry.toggle === "locked"
          ? { kind: "locked" }
          : {
              kind: "switch",
              on,
              onChange: (next) => {
                onEdit(togglePatch(entry, next));
              },
            }
      }
      {...(stageHasOverrides(track, entry.id)
        ? {
            onReset: () => {
              onEdit(resetStagePatch(entry.id));
            },
          }
        : {})}
    >
      {entry.visual === "bells" ? (
        <BellsEditor entry={entry} track={track} onEdit={onEdit} />
      ) : (
        <StageVisual entry={entry} track={track} />
      )}
      {entry.params.length > 0 && (
        <div className="flex flex-wrap justify-start gap-x-2 gap-y-3">
          {entry.params.map((spec) => {
            const name = knobName(entry, spec.label);
            const macro = spec.macro === undefined ? undefined : macroNames[spec.macro];
            return (
              <ParamKnob
                key={spec.key}
                spec={spec}
                name={name}
                value={paramValue(track, entry.id, spec.key)}
                source={paramSource(track, entry.id, spec)}
                {...(macro === undefined ? {} : { macro })}
                onChange={(value) => {
                  onEdit(overridePatch(entry.id, spec.key, value));
                }}
                onReset={() => {
                  onEdit(overridePatch(entry.id, spec.key, null));
                }}
              />
            );
          })}
        </div>
      )}
    </EffectCard>
  );
}

// Every stage of the selected track's vocal chain, as a card, in the order it runs.
export function EffectsRack({
  track,
  name,
  presets,
  live,
  onEdit,
}: {
  readonly track: MixTrack;
  readonly name: string;
  readonly live: boolean;
  readonly presets: MixPresets;
  readonly onEdit: (patch: TrackPatch) => void;
}) {
  const macroNames = Object.fromEntries(presets.macros.map((macro) => [macro.id, macro.name]));
  const edit: Edit = (patch) => {
    if (patch !== null) onEdit(patch);
  };
  return (
    <section
      id={EFFECTS_RACK_ID}
      tabIndex={-1}
      aria-labelledby="effects-rack-title"
      className="grid gap-3 outline-none"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h2 id="effects-rack-title" className="type-title">
            Effects rack: {name}
          </h2>
          <p className="type-body text-ink-soft">
            The vocal chain in the order it runs. A marks a value set by auto, M one set by a macro,
            Override one you set.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!orderIsDefault(track.stage_order) && (
            <Button
              variant="secondary"
              size="dense"
              onClick={() => {
                edit(resetOrderPatch());
              }}
            >
              Reset effect order
            </Button>
          )}
          <FamilyLegend />
        </div>
      </div>
      <ol aria-label="Vocal chain" className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {chainInOrder(track.stage_order).map((entry, index) => (
          <li key={entry.id} id={stageAnchorId(entry.id)} tabIndex={-1} className="outline-none">
            <StageCard
              entry={entry}
              step={index + 1}
              track={track}
              live={live}
              order={track.stage_order}
              macroNames={macroNames}
              onEdit={edit}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}
