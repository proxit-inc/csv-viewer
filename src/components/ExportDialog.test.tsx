import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ExportDialog, defaultPath } from "./ExportDialog";
import type { ExportOptions } from "../types";

const { invokeMock, saveMock } = vi.hoisted(() => ({ invokeMock: vi.fn(), saveMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  Channel: class {
    onmessage?: (rows: number) => void;
  },
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: saveMock }));

const onClose = vi.fn();
function Dialog({ shownColumns = [0, 1, 2] }: { shownColumns?: number[] }) {
  const [options, setOptions] = useState<ExportOptions>({
    format: "csv",
    encoding: "utf8",
    quoteAll: false,
    crlf: false,
    split: false,
    rowsPerFile: "100000",
  });
  return (
    <ExportDialog
      target={{
        tabId: "tab-1",
        generation: 3,
        filePath: "/data/sales.2026.csv",
        columns: ["id", "name", "city"],
        totalRows: 3,
        selectedColumns: [1, 2],
        shownColumns,
        missing: null,
      }}
      options={options}
      onOptionsChange={setOptions}
      onClose={onClose}
    />
  );
}
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const request = () => invokeMock.mock.calls.find(([c]) => c === "export_csv")![1].request;

beforeEach(() => {
  // jsdom doesn't implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  saveMock.mockResolvedValue("/data/out.csv");
  invokeMock.mockResolvedValue({ status: "done", rows: 3, files: ["out.csv"] });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("suggests a name next to the original", () => {
  expect(defaultPath("/data/sales.2026.csv", "tsv")).toBe("/data/sales.2026-export.tsv");
  expect(defaultPath("/my.data/noext", "csv")).toBe("/my.data/noext-export.csv");
});

it("sends the choices and says what was written", async () => {
  render(<Dialog />);
  fireEvent.click(screen.getByText("Use Excel settings"));
  choose("Quotes", "all");
  choose("Columns", "selected");
  fireEvent.click(screen.getByText("Export…"));
  await screen.findByText("Exported 3 rows to out.csv.");
  expect(request()).toEqual({
    generation: 3,
    path: "/data/out.csv",
    columns: [1, 2],
    format: "csv",
    encoding: "utf8Bom",
    quoteAll: true,
    crlf: true,
    rowsPerFile: null,
    replaceUnmappable: false,
  });
});

it("needs a whole number of rows per file", () => {
  render(<Dialog />);
  fireEvent.click(screen.getByLabelText("Several files"));
  for (const [value, isAllowed] of [
    ["0", false],
    ["", false],
    ["1.5", false],
    ["20", true],
  ] as const) {
    choose("Rows per file", value);
    expect(screen.getByText<HTMLButtonElement>("Export…").disabled).toBe(!isAllowed);
  }
});

it("does nothing when no file is chosen", async () => {
  saveMock.mockResolvedValue(null);
  render(<Dialog />);
  fireEvent.click(screen.getByText("Export…"));
  await waitFor(() => expect(saveMock).toHaveBeenCalled());
  expect(invokeMock).not.toHaveBeenCalled();
});

it("shows an error and lets the user try again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  invokeMock.mockRejectedValue("Can't export: out.csv is open in a tab");
  render(<Dialog />);
  fireEvent.click(screen.getByText("Export…"));
  await screen.findByText("Can't export: out.csv is open in a tab");
  screen.getByText("Export…");
});

it("leaves hidden columns out, unless all are chosen", async () => {
  render(<Dialog shownColumns={[0, 2]} />);
  expect(screen.getByText("Shown (2), without 1 hidden")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Export…"));
  await screen.findByText("Exported 3 rows to out.csv.");
  expect(request().columns).toEqual([0, 2]);
  cleanup();
  invokeMock.mockClear();
  render(<Dialog shownColumns={[0, 2]} />);
  choose("Columns", "all");
  fireEvent.click(screen.getByText("Export…"));
  await screen.findByText("Exported 3 rows to out.csv.");
  expect(request().columns).toBeNull();
});
