import type { TakeAnalysis } from "@barz/shared";
import { barNote, barTitle, classInfo } from "../lib/delivery";

// The delivery map as a table: what screen readers get, one toggle away for everyone.
export function DeliveryTable({
  analysis,
  onOpen,
}: {
  readonly analysis: TakeAnalysis;
  readonly onOpen: (index: number) => void;
}) {
  return (
    <table className="w-full type-body">
      <caption className="sr-only">Delivery by bar</caption>
      <thead>
        <tr className="text-left type-label text-ink-soft">
          <th scope="col" className="py-1">
            Bar
          </th>
          <th scope="col">Timing</th>
          <th scope="col">Average offset</th>
          <th scope="col">Note</th>
        </tr>
      </thead>
      <tbody>
        {analysis.bars.map((bar, index) => (
          <tr key={`${bar.ref}:${String(bar.occurrence)}`} className="border-t border-line">
            <th scope="row" className="py-1 text-left font-normal">
              <button
                type="button"
                className="underline-offset-2 hover:underline"
                onClick={() => {
                  onOpen(index);
                }}
              >
                {barTitle(bar, index)}
              </button>
            </th>
            <td>{classInfo(bar.bar_class).label}</td>
            <td className="type-data">
              {bar.mean_rel_ms === null ? "–" : `${String(Math.round(bar.mean_rel_ms))} ms`}
            </td>
            <td className="text-ink-soft">{barNote(bar)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
