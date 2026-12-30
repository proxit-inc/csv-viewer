import type { CsvTab } from "../types";
import { useText } from "../i18n";

interface StatusBarProps {
  activeTab: CsvTab | null;
  tabCount: number;
  appVersion: string;
}

export function StatusBar({ activeTab, tabCount, appVersion }: StatusBarProps) {
  const t = useText().status;
  const status = activeTab?.isLoading ? t.loading : activeTab?.metadata ? t.ready : t.noFile;

  const rowInfo = activeTab?.metadata ? t.totalRows(activeTab.metadata.totalRows) : "";

  return (
    <div
      className="flex items-center justify-between px-3 border-t text-xs shrink-0"
      style={{
        height: "var(--h-statusbar)",
        background: "var(--col-surface2)",
        borderColor: "var(--col-border)",
        color: "var(--col-text3)",
      }}
    >
      <div className="flex items-center gap-3">
        <span>{status}</span>
        {rowInfo && <span>{rowInfo}</span>}
      </div>
      <div className="flex items-center gap-3">
        <span>{tabCount > 0 ? t.tabs(tabCount) : ""}</span>
        {appVersion && <span>v{appVersion}</span>}
      </div>
    </div>
  );
}
