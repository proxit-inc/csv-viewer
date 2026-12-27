import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { SkippedRowsNotice } from "./SkippedRowsNotice";

afterEach(cleanup);

describe("SkippedRowsNotice", () => {
  it("names the line of a single skipped row", () => {
    render(<SkippedRowsNotice count={1} lines={[3]} onDismiss={vi.fn()} />);
    expect(screen.getByText(/1 row could not be read and is not shown \(line 3\)/)).toBeVisible();
  });

  it("counts the rows whose lines are not listed", () => {
    render(<SkippedRowsNotice count={1205} lines={[3, 4, 5, 6, 7]} onDismiss={vi.fn()} />);
    expect(
      screen.getByText(/1,205 rows could not be read .* \(lines 3, 4, 5, 6, 7 and 1,200 more\)/),
    ).toBeVisible();
  });

  it("still warns when no line number is known", () => {
    render(<SkippedRowsNotice count={2} lines={[]} onDismiss={vi.fn()} />);
    expect(screen.getByText(/2 rows could not be read and are not shown\./)).toBeVisible();
  });

  it("fires onDismiss when Dismiss is clicked", () => {
    const onDismiss = vi.fn();
    render(<SkippedRowsNotice count={2} lines={[3, 4]} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onDismiss).toHaveBeenCalled();
  });
});
