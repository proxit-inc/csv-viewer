const ident = (column: string) => `"${column.replace(/"/g, '""')}"`;

function literal(value: string): string {
  const quoted = value.replace(/'/g, "''");
  if (!/[\r\n]/.test(value)) return `'${quoted}'`;
  // The search bar is a single line and would drop the line breaks.
  const escaped = quoted.replace(/\\/g, "\\\\").replace(/\r/g, "\\r").replace(/\n/g, "\\n");
  return `E'${escaped}'`;
}

// Empty and missing cells look the same in the grid, so "" means both. The
// cast is for query results: '' isn't a valid number or date.
const orEmpty = (column: string) => `coalesce(${ident(column)}::VARCHAR, '')`;

/** A `where` condition for the rows that show `value` in `column`. */
export const filterPredicate = (column: string, value: string) =>
  value === "" ? `${orEmpty(column)} = ''` : `${ident(column)} = ${literal(value)}`;

/** The opposite. A plain `<>` would also drop the rows with a missing value. */
export const excludePredicate = (column: string, value: string) =>
  value === "" ? `${orEmpty(column)} <> ''` : `${ident(column)} IS DISTINCT FROM ${literal(value)}`;

const MAX_LABEL_LENGTH = 30;

export function valueLabel(value: string): string {
  if (value === "") return "empty";
  const chars = [...value];
  return chars.length > MAX_LABEL_LENGTH
    ? `"${chars.slice(0, MAX_LABEL_LENGTH).join("")}…"`
    : `"${value}"`;
}
