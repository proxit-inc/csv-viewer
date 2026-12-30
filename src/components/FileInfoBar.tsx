import { DELIMITER_NAMES } from "../types";
import type { FileMetadata, ReadOptions } from "../types";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

interface FileInfoBarProps {
  metadata: FileMetadata;
  readOptions: ReadOptions;
  onReadOptions: () => void;
}

export function FileInfoBar({ metadata, readOptions, onReadOptions }: FileInfoBarProps) {
  return (
    <div
      className="flex items-center gap-3 px-3 border-b text-xs overflow-x-auto"
      style={{
        height: "var(--h-fileinfo)",
        background: "var(--col-surface)",
        borderColor: "var(--col-border)",
        color: "var(--col-text2)",
        scrollbarWidth: "none",
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ color: "var(--col-text)" }} className="font-medium">
        {metadata.filename}
      </span>
      <Sep />
      <span>{metadata.totalRows.toLocaleString()} rows</span>
      <Sep />
      <span>{metadata.totalColumns} columns</span>
      <Sep />
      <span>{metadata.encoding}</span>
      <Sep />
      <span>{DELIMITER_NAMES[metadata.delimiter] ?? metadata.delimiter}</span>
      <Sep />
      <span>{formatBytes(metadata.fileSize)}</span>
      {!readOptions.header && (
        <>
          <Sep />
          <span>No header</span>
        </>
      )}
      <button
        onClick={onReadOptions}
        className="ml-auto underline"
        title="Encoding, delimiter, header and first line of this file"
      >
        Reading options…
      </button>
    </div>
  );
}

function Sep() {
  return <span style={{ color: "var(--col-border2)" }}>•</span>;
}
