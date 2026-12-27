import { NoticeBar } from "./NoticeBar";

interface SkippedRowsNoticeProps {
  count: number;
  /// Line numbers of the first few skipped rows.
  lines: number[];
  onDismiss: () => void;
}

export function SkippedRowsNotice({ count, lines, onDismiss }: SkippedRowsNoticeProps) {
  const rows = count === 1 ? "1 row" : `${count.toLocaleString()} rows`;
  const more = count - lines.length;
  const where = lines.length
    ? ` (line${count === 1 ? "" : "s"} ${lines.join(", ")}` +
      (more > 0 ? ` and ${more.toLocaleString()} more)` : ")")
    : "";
  return (
    <NoticeBar
      tone="warning"
      message={`⚠ ${rows} could not be read and ${count === 1 ? "is" : "are"} not shown${where}. Check the number of columns and the quotes.`}
      onDismiss={onDismiss}
    />
  );
}
