import { FileSpreadsheet } from "lucide-react";
import { useRecentFiles } from "../hooks/useRecentFiles";
import { useText } from "../i18n";

interface EmptyStateProps {
  /** Without a path, asks which file to open. */
  onOpen: (path?: string) => void;
}

export function EmptyState({ onOpen }: EmptyStateProps) {
  const t = useText();
  const recentFiles = useRecentFiles();
  return (
    <div
      className="flex flex-col items-center justify-center flex-1 gap-4 min-h-0"
      style={{ color: "var(--col-text3)" }}
    >
      <FileSpreadsheet size={48} strokeWidth={1} />
      <div className="text-center">
        <p className="text-sm font-medium" style={{ color: "var(--col-text2)" }}>
          {t.emptyState.title}
        </p>
        <p className="text-xs mt-1">{t.emptyState.hint}</p>
      </div>
      <button
        onClick={() => onOpen()}
        className="px-4 py-2 rounded-sm text-sm font-medium text-white transition-colors"
        style={{ background: "var(--col-accent)" }}
        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--col-accent-hover)")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "var(--col-accent)")}
      >
        {t.toolbar.openHint}
      </button>
      {recentFiles.length > 0 && (
        <div className="flex flex-col min-h-0 w-full max-w-md px-4 mt-2">
          <p className="text-xs mb-1 px-2">{t.emptyState.recentFiles}</p>
          <ul className="overflow-auto">
            {recentFiles.map((path) => (
              <li key={path}>
                <button
                  onClick={() => onOpen(path)}
                  title={path}
                  className="flex w-full items-baseline gap-2 px-2 py-1 rounded-sm text-xs text-left hover:bg-(--col-hover)"
                >
                  <span
                    className="shrink-0 max-w-[60%] truncate"
                    style={{ color: "var(--col-text)" }}
                  >
                    {path.split("/").pop()}
                  </span>
                  <span className="truncate">{path.split("/").slice(0, -1).join("/")}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
