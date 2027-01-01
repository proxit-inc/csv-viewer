import type { FileMetadata, ReadOptions } from "../types";
import { useText } from "../i18n";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

interface FileInfoBarProps {
  metadata: FileMetadata;
  filePath: string;
  readOptions: ReadOptions;
  onReadOptions: () => void;
  onShowInFinder: () => void;
}

export function FileInfoBar({
  metadata,
  filePath,
  readOptions,
  onReadOptions,
  onShowInFinder,
}: FileInfoBarProps) {
  const t = useText();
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
      <span>{t.rows(metadata.totalRows)}</span>
      <Sep />
      <span>{t.fileInfo.columns(metadata.totalColumns)}</span>
      <Sep />
      <span>{metadata.encoding}</span>
      <Sep />
      <span>{t.delimiters[metadata.delimiter] ?? metadata.delimiter}</span>
      <Sep />
      <span>{formatBytes(metadata.fileSize)}</span>
      {!readOptions.header && (
        <>
          <Sep />
          <span>{t.fileInfo.noHeader}</span>
        </>
      )}
      <button
        onClick={onShowInFinder}
        className="ml-auto truncate hover:underline"
        style={{ minWidth: 80 }}
        title={`${t.tabs.showInFinder}\n${filePath}`}
      >
        {filePath.slice(0, filePath.lastIndexOf("/")) || "/"}
      </button>
      <button onClick={onReadOptions} className="underline" title={t.fileInfo.optionsHint}>
        {t.fileInfo.options}
      </button>
    </div>
  );
}

function Sep() {
  return <span style={{ color: "var(--col-border2)" }}>•</span>;
}
