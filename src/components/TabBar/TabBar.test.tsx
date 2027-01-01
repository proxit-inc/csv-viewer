import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TabBar } from "./TabBar";

afterEach(cleanup);

describe("TabBar", () => {
  it("offers the actions for the tab that was right-clicked, not the one in front", () => {
    const onShowInFinder = vi.fn();
    const onClose = vi.fn();
    render(
      <TabBar
        tabs={[
          { id: "a", filename: "a.csv", filePath: "/x/a.csv" },
          { id: "b", filename: "b.csv", filePath: "/y/b.csv" },
        ]}
        activeTabId="a"
        onSwitch={vi.fn()}
        onClose={onClose}
        onAdd={vi.fn()}
        onShowInFinder={onShowInFinder}
      />,
    );
    const openMenu = () => fireEvent.contextMenu(screen.getByText("b.csv"));
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Show in Finder" }));
    expect(onShowInFinder).toHaveBeenCalledExactlyOnceWith("/y/b.csv");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Close tab" }));
    expect(onClose).toHaveBeenCalledExactlyOnceWith("b");
  });
});
