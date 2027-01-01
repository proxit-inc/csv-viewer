import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useOpenRequests } from "./useOpenRequests";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

beforeEach(() => invokeMock.mockReset().mockResolvedValue(["/from-finder.csv"]));

it("opens the file that started the app after the tabs of the last run", async () => {
  const opened: string[] = [];
  renderHook(() =>
    useOpenRequests(
      (path) => opened.push(path),
      async () => void opened.push("last tabs"),
    ),
  );
  await waitFor(() => expect(opened).toEqual(["last tabs", "/from-finder.csv"]));
});

it("still opens it when the last tabs can't be read", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const open = vi.fn();
  renderHook(() => useOpenRequests(open, () => Promise.reject(new Error("no"))));
  await waitFor(() => expect(open).toHaveBeenCalledWith("/from-finder.csv"));
});
