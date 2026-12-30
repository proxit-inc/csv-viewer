import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { RowDetail } from "./RowDetail";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const answers: Record<number, (range: unknown) => void> = {};
const range = (value: string, rowIds: number[] | null = null) => ({
  rows: [[value, ""]],
  totalRows: 9,
  generation: 0,
  rowIds,
});
const pane = (row: number | null) => (
  <RowDetail
    tabId="tab-1"
    generation={0}
    columns={["note", "other"]}
    target={row === null ? null : { row, column: 0 }}
    onClose={vi.fn()}
  />
);

beforeEach(() => {
  invokeMock.mockImplementation(
    (_: string, { startRow }: { startRow: number }) =>
      new Promise((resolve) => (answers[startRow] = resolve)),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("asks for a row, then shows it with its number in the file", async () => {
  const { rerender } = render(pane(null));
  screen.getByText("Click a row to see its values here.");
  expect(invokeMock).not.toHaveBeenCalled();
  rerender(pane(2));
  answers[2](range("hello", [41]));
  await screen.findByText("Row 42");
  screen.getByText("hello");
  screen.getByText("(empty)");
});

it("ignores a slow answer for a row that is no longer selected", async () => {
  const { rerender } = render(pane(1));
  rerender(pane(2));
  answers[2](range("second"));
  await screen.findByText("second");
  answers[1](range("first"));
  await Promise.resolve();
  expect(screen.queryByText("first")).toBeNull();
});

it("says why a row can't be shown", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  invokeMock.mockRejectedValue({ code: "connection", message: "lost" });
  render(pane(0));
  await screen.findByText("Can't show this row: lost");
});
