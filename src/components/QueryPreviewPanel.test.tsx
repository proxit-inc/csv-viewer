import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import type { PreviewState } from "../types";
import { QueryPreviewPanel } from "./QueryPreviewPanel";

afterEach(cleanup);

const preview = (overrides: Partial<PreviewState>): PreviewState => ({
  requestId: 1,
  columns: [],
  rows: [],
  elapsedMs: 0,
  busy: false,
  error: null,
  ...overrides,
});

describe("QueryPreviewPanel", () => {
  it("shows only the error when no preview has succeeded yet", () => {
    render(<QueryPreviewPanel preview={preview({ error: "bad predicate" })} />);
    expect(screen.getByText("bad predicate")).toBeInTheDocument();
    expect(screen.queryByText("No rows")).not.toBeInTheDocument();
  });

  it("shows nothing once that error is cleared", () => {
    const { container } = render(<QueryPreviewPanel preview={preview({})} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says so when a query matches no rows", () => {
    render(<QueryPreviewPanel preview={preview({ columns: ["id"] })} />);
    expect(screen.getByText("No rows")).toBeInTheDocument();
  });

  it("shows that the connection is busy", () => {
    render(<QueryPreviewPanel preview={preview({ busy: true })} />);
    expect(screen.getByText("Busy…")).toBeInTheDocument();
  });
});
