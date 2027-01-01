import { AlertTriangle, X } from "lucide-react";
import { useText } from "../../i18n";

interface TabProps {
  id: string;
  filename: string;
  filePath: string;
  isActive: boolean;
  errorMessage?: string | null;
  onSwitch: () => void;
  onClose: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}

export function Tab({
  filename,
  filePath,
  isActive,
  errorMessage,
  onSwitch,
  onClose,
  onContextMenu,
}: TabProps) {
  const t = useText().tabs;
  return (
    <div
      onClick={onSwitch}
      onContextMenu={onContextMenu}
      title={filePath}
      className="group relative flex items-center gap-1 px-3 cursor-pointer select-none shrink-0"
      style={{
        height: isActive ? "var(--h-tab)" : "calc(var(--h-tab) - 2px)",
        maxWidth: 200,
        minWidth: 80,
        background: isActive ? "var(--col-bg)" : "var(--col-surface2)",
        borderLeft: "1px solid var(--col-border)",
        borderRight: "1px solid var(--col-border)",
        borderTop: isActive ? "2px solid var(--col-accent)" : "2px solid transparent",
        marginBottom: isActive ? 0 : 2,
        alignSelf: "flex-end",
      }}
    >
      <span
        className="flex-1 truncate text-xs"
        style={{ color: isActive ? "var(--col-text)" : "var(--col-text2)" }}
      >
        {filename}
      </span>
      {errorMessage && (
        <span title={errorMessage} className="flex items-center shrink-0">
          <AlertTriangle
            size={10}
            role="img"
            aria-label={t.connectionError}
            style={{ color: "var(--col-warning)" }}
          />
        </span>
      )}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="flex items-center justify-center w-4 h-4 rounded-sm hover:bg-(--col-hover) opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
        style={{ color: "var(--col-text2)" }}
        title={t.close}
      >
        <X size={10} />
      </button>
    </div>
  );
}
