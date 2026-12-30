import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DiagnosisNotice } from "./DiagnosisNotice";
import type { Finding } from "../types";

afterEach(cleanup);

const finding = (kind: Finding["kind"], more: Partial<Finding> = {}): Finding => ({
  kind,
  column: 0,
  count: 1,
  lines: [],
  row: 0,
  example: "x",
  ...more,
});

function show({
  skipped = [0, []] as [number, number[]],
  findings = null as Finding[] | null,
  complete = true,
  hasView = false,
} = {}) {
  const onGoTo = vi.fn();
  const onDismiss = vi.fn();
  const { container } = render(
    <DiagnosisNotice
      metadata={{ headers: ["zip", "note"], skippedRows: skipped[0], skippedLines: skipped[1] }}
      diagnosis={findings && { findings, complete }}
      hasView={hasView}
      onGoTo={onGoTo}
      onDismiss={onDismiss}
    />,
  );
  return { onGoTo, onDismiss, container };
}

describe("DiagnosisNotice", () => {
  it("shows nothing for a file without problems", () => {
    expect(show().container).toBeEmptyDOMElement();
    expect(show({ findings: [] }).container).toBeEmptyDOMElement();
  });

  it("names the line of a single skipped row, before the check has finished", () => {
    show({ skipped: [1, [3]] });
    expect(screen.getByText(/1 row could not be read and is not shown \(line 3\)/)).toBeVisible();
    expect(screen.queryByText("Show details")).toBeNull();
  });

  it("counts the rows whose lines are not listed", () => {
    show({ skipped: [1205, [3, 4, 5, 6, 7]] });
    expect(
      screen.getByText(/1,205 rows could not be read .* \(lines 3, 4, 5, 6, 7 and 1,200 more\)/),
    ).toBeVisible();
  });

  it("still warns when no line number is known", () => {
    show({ skipped: [2, []] });
    expect(screen.getByText(/2 rows could not be read and are not shown$/)).toBeVisible();
  });

  it("sums everything up in one bar", () => {
    show({
      skipped: [1, [3]],
      findings: [
        finding("brokenQuotes", { count: 2, lines: [4, 6] }),
        finding("unreadable", { count: 3 }),
        finding("leadingZeros"),
        finding("date", { column: 1 }),
      ],
    });
    screen.getByText(
      "⚠ 1 row could not be read and is not shown (line 3) · 2 quotes are not closed · " +
        "3 values with unreadable characters · Excel could change values in 2 columns",
    );
  });

  it("names the only column that Excel could change", () => {
    show({ findings: [finding("leadingZeros"), finding("longNumber")] });
    screen.getByText("⚠ Excel could change values in “zip”");
  });

  it("lists the findings, and goes to the first value of one", () => {
    const { onGoTo } = show({
      findings: [
        finding("brokenQuotes", { column: null, row: null, count: 1, lines: [50] }),
        finding("leadingZeros", { count: 1200, row: 1499, example: "0012" }),
      ],
    });
    fireEvent.click(screen.getByText("Show details"));
    screen.getByText(/1 value with a quote that is not closed \(line 50\)/);
    screen.getByText(/1,200 values could lose the leading zeros in Excel, such as 0012/);
    fireEvent.click(screen.getByText(/Go to row/));
    expect(onGoTo).toHaveBeenCalledWith(1499, 0);
  });

  it("says what a jump clears and what wasn't checked", () => {
    show({ findings: [finding("date")], hasView: true, complete: false });
    fireEvent.click(screen.getByText("Show details"));
    screen.getByText(/too large to check every column.*Going to a row clears the filter/);
  });

  it("fires onDismiss when Dismiss is clicked", () => {
    const { onDismiss } = show({ skipped: [2, [3, 4]] });
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onDismiss).toHaveBeenCalled();
  });
});
