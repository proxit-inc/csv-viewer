import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ColumnStats as Stats } from "../../types";
import { Button, Buttons, Dialog } from "../Dialog";
import { errorText, useText } from "../../i18n";
import { formatNumber } from "./formatValue";

interface ColumnStatsProps {
  tabId: string;
  column: string;
  onClose: () => void;
}

/** Nothing for none, and never 0.0% for some or 100.0% for not quite all. */
const percent = (part: number, all: number) => {
  if (part === 0) return "";
  const value = (part / all) * 100;
  if (value < 0.1) return " (<0.1%)";
  if (part < all && value > 99.9) return " (>99.9%)";
  return ` (${value.toFixed(1)}%)`;
};

/** What is in a column of the current view. */
export function ColumnStats({ tabId, column, onClose }: ColumnStatsProps) {
  const text = useText();
  const t = text.stats;
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    invoke<Stats>("column_stats", { tabId, column })
      .then((result) => !cancelled && setStats(result))
      .catch((err) => !cancelled && setError(errorText(err)));
    return () => {
      cancelled = true;
    };
  }, [tabId, column]);

  const lines: [string, string][] = stats
    ? [
        [t.rows, formatNumber(stats.rows)],
        [t.empty, formatNumber(stats.empty) + percent(stats.empty, stats.rows)],
        [t.distinct, formatNumber(stats.distinct)],
        ...(stats.min !== null && stats.max !== null
          ? ([
              [t.min, stats.min],
              [t.max, stats.max],
            ] as [string, string][])
          : []),
        ...(stats.sum !== null ? [[t.sum, formatNumber(stats.sum)] as [string, string]] : []),
        ...(stats.average !== null
          ? [[t.average, formatNumber(stats.average)] as [string, string]]
          : []),
      ]
    : [];

  return (
    <Dialog label={t.title} onDismiss={onClose} onClosed={onClose}>
      <h2 className="mb-3 truncate text-sm font-semibold" title={column}>
        {t.titleFor(column)}
      </h2>
      {error && <p style={{ color: "var(--col-error)" }}>{error}</p>}
      {!stats && !error && <p style={{ color: "var(--col-text3)" }}>{text.menu.counting}</p>}
      {stats && (
        <>
          <dl className="grid grid-cols-[130px_1fr] gap-y-1">
            {lines.map(([label, value]) => (
              <div key={label} className="contents">
                <dt style={{ color: "var(--col-text2)" }}>{label}</dt>
                <dd className="truncate" style={{ fontFamily: "var(--font-mono)" }} title={value}>
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {stats.top.length > 0 && (
            <>
              <h3 className="mb-1 mt-4 font-semibold">{t.top}</h3>
              <ol>
                {stats.top.map(({ value, count }) => (
                  <li key={value} className="flex justify-between gap-4 py-0.5">
                    <span className="truncate" title={value}>
                      {value === "" ? text.emptyValue : value}
                    </span>
                    <span className="shrink-0" style={{ color: "var(--col-text2)" }}>
                      {formatNumber(count) + percent(count, stats.rows)}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}
        </>
      )}
      <Buttons>
        <Button onClick={onClose}>{t.close}</Button>
      </Buttons>
    </Dialog>
  );
}
