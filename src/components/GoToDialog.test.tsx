import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GoToDialog } from "./GoToDialog";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const onGo = vi.fn();
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const go = () => screen.getByRole<HTMLButtonElement>("button", { name: "Go" });
const listed = () => screen.getAllByRole("option").map((o) => o.textContent);

beforeEach(() => {
  // jsdom doesn't implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  render(
    <GoToDialog
      tabId="tab-1"
      columns={["id", "Name", "name", "city"]}
      currentColumn={3}
      onGo={onGo}
      onClose={vi.fn()}
    />,
  );
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("goes to where the row is now, in the column that was selected", async () => {
  invokeMock.mockResolvedValue(7);
  type("Row number", "120");
  fireEvent.click(go());
  await waitFor(() => expect(onGo).toHaveBeenCalledExactlyOnceWith(7, 3));
  expect(invokeMock).toHaveBeenCalledWith("find_row", { tabId: "tab-1", rowNumber: 120 });
});

it("finds columns by part of their name and stays in the row", () => {
  type("Column", "NAM");
  expect(listed()).toEqual(["Name", "name"]);
  fireEvent.change(screen.getByLabelText("Columns"), { target: { value: "2" } });
  fireEvent.click(go());
  expect(onGo).toHaveBeenCalledExactlyOnceWith(null, 2);
  expect(invokeMock).not.toHaveBeenCalled();
});

it("stays open and says so when the row is not shown", async () => {
  invokeMock.mockResolvedValue(null);
  type("Row number", "1200");
  fireEvent.click(go());
  expect(await screen.findByText("Row 1,200 isn't among the rows shown.")).toBeInTheDocument();
  expect(onGo).not.toHaveBeenCalled();
});

it("needs a whole row number and a column that exists", () => {
  for (const wrong of ["0", "-1", "1.5", "x"]) {
    type("Row number", wrong);
    expect(go().disabled).toBe(true);
  }
  type("Row number", "1");
  expect(go().disabled).toBe(false);
  type("Column", "no such column");
  expect(go().disabled).toBe(true);
});
