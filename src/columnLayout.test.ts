import { expect, it } from "vitest";
import { hide, pin, PLAIN_LAYOUT, show, shownColumns, unpin } from "./columnLayout";

it("puts pinned columns first, in the order they were pinned, and leaves out hidden ones", () => {
  const layout = hide(pin(pin(PLAIN_LAYOUT, 3), 1), 0);
  expect(shownColumns(5, layout)).toEqual([3, 1, 2, 4]);
  expect(shownColumns(5, unpin(layout, 3))).toEqual([1, 2, 3, 4]);
});

it("brings a hidden column back to its place in the file, also one that was pinned", () => {
  const layout = hide(hide(pin(PLAIN_LAYOUT, 2), 2), 1);
  expect(layout).toEqual({ pinned: [], hidden: [1, 2] });
  expect(shownColumns(4, show(layout, 2))).toEqual([0, 2, 3]);
});
