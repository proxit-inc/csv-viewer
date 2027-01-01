import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { StatusBar } from "../components/StatusBar";
import { setLanguage } from ".";

afterEach(() => act(() => setLanguage("en")));

it("changes the language of what is on screen", () => {
  render(<StatusBar activeTab={null} selectionStats={null} tabCount={2} appVersion="" />);
  expect(screen.getByText("No file")).toBeInTheDocument();
  expect(screen.getByText("2 tabs")).toBeInTheDocument();
  act(() => setLanguage("ja"));
  expect(screen.getByText("ファイルなし")).toBeInTheDocument();
  expect(screen.getByText("2個のタブ")).toBeInTheDocument();
  expect(document.documentElement.lang).toBe("ja");
});
