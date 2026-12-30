import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ReadOptionsDialog } from "./ReadOptionsDialog";
import { DEFAULT_READ_OPTIONS } from "../types";
import type { FileMetadata, ReadOptions } from "../types";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const onReload = vi.fn();
const show = (current: Partial<ReadOptions> = {}, losesView = false) =>
  render(
    <ReadOptionsDialog
      metadata={{ filename: "a.csv", encoding: "UTF-8", delimiter: "," } as FileMetadata}
      current={{ ...DEFAULT_READ_OPTIONS, ...current }}
      losesView={losesView}
      onReload={onReload}
      onClose={vi.fn()}
    />,
  );
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const reload = () => screen.getByText<HTMLButtonElement>("Reload");

beforeEach(() => {
  // jsdom doesn't implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  invokeMock.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("starts from how the file was read and changes only what is chosen", () => {
  show({ encoding: "gbk", delimiter: ":" });
  expect(screen.getByLabelText<HTMLInputElement>("Other delimiter").value).toBe(":");
  type("Delimiter", "\t");
  type("Start at line", "3");
  fireEvent.click(screen.getByLabelText("Header"));
  fireEvent.click(reload());
  expect(onReload).toHaveBeenCalledWith({
    encoding: "gbk",
    delimiter: "\t",
    header: false,
    firstLine: 3,
  });
});

it("refuses a delimiter that isn't one character and a line that doesn't exist", () => {
  show();
  type("Delimiter", "other");
  for (const [value, isAllowed] of [
    ["", false],
    ["::", false],
    ['"', false],
    ["、", true],
  ] as const) {
    type("Other delimiter", value);
    expect(reload().disabled).toBe(!isAllowed);
  }
  for (const line of ["0", "1.5", ""]) {
    type("Start at line", line);
    expect(reload().disabled).toBe(true);
  }
});

it("warns only when there is a view to lose", () => {
  show();
  expect(screen.queryByText(/Reloading clears/)).toBeNull();
  cleanup();
  show({}, true);
  screen.getByText(/Reloading clears/);
});

it("shows and saves the default encoding without reloading", async () => {
  invokeMock.mockResolvedValue("euc-jp");
  show();
  const select = screen.getByLabelText<HTMLSelectElement>("Read it as");
  await waitFor(() => expect(select.value).toBe("euc-jp"));
  type("Read it as", "shift_jis");
  expect(invokeMock).toHaveBeenLastCalledWith("set_default_encoding", { encoding: "shift_jis" });
  expect(onReload).not.toHaveBeenCalled();
});
