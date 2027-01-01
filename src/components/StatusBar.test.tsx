import { afterEach, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { StatusBar } from "./StatusBar";
import type { SelectionStats } from "../types";

afterEach(cleanup);

const shown = (selectionStats: SelectionStats | null) =>
  [
    ...render(
      <StatusBar activeTab={null} selectionStats={selectionStats} tabCount={0} appVersion="" />,
    ).container.querySelectorAll("span"),
  ]
    .map((s) => s.textContent)
    .filter((text) => text && text !== "No file");

it("adds up selected numbers", () => {
  expect(shown({ cells: 4, filled: 3, numbers: 3, sum: 0.1 + 0.2 })).toEqual([
    "4 cells selected",
    "Count: 3",
    "Sum: 0.3",
    "Average: 0.1",
  ]);
});

it("says so when only some of the values are numbers", () => {
  expect(shown({ cells: 4, filled: 4, numbers: 1, sum: 5 })).toContain("(1 number)");
});

it("has no sum without numbers, or for one that is too large", () => {
  expect(shown({ cells: 2, filled: 2, numbers: 0, sum: 0 })).toEqual([
    "2 cells selected",
    "Count: 2",
  ]);
  cleanup();
  expect(shown({ cells: 2, filled: 2, numbers: 2, sum: null })).toHaveLength(2);
});
