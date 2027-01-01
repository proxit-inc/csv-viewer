import type { ColumnLayout, CsvTab } from "./types";

/** As in the file. One object, so that the grid's columns aren't rebuilt. */
export const PLAIN_LAYOUT: ColumnLayout = { pinned: [], hidden: [] };

/** A query's result with other columns has a layout of its own. */
export const layoutKey = (columns: string[]) => JSON.stringify(columns);

export const layoutOf = (tab: CsvTab, columns: string[]): ColumnLayout =>
  tab.columnLayouts[layoutKey(columns)] ?? PLAIN_LAYOUT;

/** Indexes of the columns on screen, from left to right. */
export const shownColumns = (count: number, { pinned, hidden }: ColumnLayout): number[] => [
  ...pinned,
  ...Array.from({ length: count }, (_, i) => i).filter(
    (i) => !pinned.includes(i) && !hidden.includes(i),
  ),
];

const without = (list: number[], column: number) => list.filter((i) => i !== column);

export const pin = ({ pinned, hidden }: ColumnLayout, column: number): ColumnLayout => ({
  pinned: [...without(pinned, column), column],
  hidden,
});
export const unpin = ({ pinned, hidden }: ColumnLayout, column: number): ColumnLayout => ({
  pinned: without(pinned, column),
  hidden,
});
/** A hidden column isn't pinned, so it comes back to its place in the file. */
export const hide = ({ pinned, hidden }: ColumnLayout, column: number): ColumnLayout => ({
  pinned: without(pinned, column),
  hidden: [...without(hidden, column), column].sort((a, b) => a - b),
});
export const show = ({ pinned, hidden }: ColumnLayout, column: number): ColumnLayout => ({
  pinned,
  hidden: without(hidden, column),
});
