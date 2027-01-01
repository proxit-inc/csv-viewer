import type { ICellRendererParams } from "ag-grid-community";
import { markLineBreaks, splitInvisibles } from "./formatValue";

/** A value with a mark for each character that can't be seen. */
export function InvisiblesCell({ value }: ICellRendererParams) {
  return splitInvisibles(value).map((part, i) =>
    typeof part === "string" ? (
      markLineBreaks(part)
    ) : (
      <span key={i} title={part.name} style={{ color: "var(--col-warning)" }}>
        {part.mark}
      </span>
    ),
  );
}
