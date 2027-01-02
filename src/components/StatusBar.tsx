import { useEffect, useState } from "react";
import type { CsvTab, SelectionStats } from "../types";
import { formatNumber } from "./DataGrid/formatValue";
import { useText } from "../i18n";

/** A query that is done sooner doesn't say that it is running. */
const RUNNING_DELAY_MS = 300;

interface StatusBarProps {
  activeTab: CsvTab | null;
  selectionStats: SelectionStats | null;
  tabCount: number;
  appVersion: string;
}

export function StatusBar({ activeTab, selectionStats, tabCount, appVersion }: StatusBarProps) {
  const t = useText().status;
  const isRunning = activeTab?.queryStatus.state === "running";
  const [saysRunning, setSaysRunning] = useState(false);
  useEffect(() => {
    if (!isRunning) return;
    const timer = setTimeout(() => setSaysRunning(true), RUNNING_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setSaysRunning(false);
    };
  }, [isRunning]);
  const ready = isRunning && saysRunning ? t.running : t.ready;
  const status = activeTab?.isLoading ? t.loading : activeTab?.metadata ? ready : t.noFile;

  const rowInfo = activeTab?.metadata ? t.totalRows(activeTab.metadata.totalRows) : "";

  const selectionInfo = (stats: SelectionStats) => {
    const info = [t.selected(stats.cells), t.withValue(stats.filled)];
    if (stats.numbers > 0 && stats.sum !== null) {
      info.push(t.sum(formatNumber(stats.sum)));
      info.push(t.average(formatNumber(stats.sum / stats.numbers)));
      // Otherwise it would look like the sum of all of them.
      if (stats.numbers < stats.filled) info.push(t.onlyNumbers(stats.numbers));
    }
    return info;
  };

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
        {selectionStats &&
          selectionInfo(selectionStats).map((text) => (
            <span key={text} className="whitespace-nowrap" style={{ color: "var(--col-text2)" }}>
              {text}
            </span>
          ))}
        <span>{tabCount > 0 ? t.tabs(tabCount) : ""}</span>
        {appVersion && <span>v{appVersion}</span>}
      </div>
    </div>
  );
}
