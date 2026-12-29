import { describe, expect, it } from "vitest";
import { excludePredicate, filterPredicate, valueLabel } from "./filterPredicate";

describe("filter conditions", () => {
  it("compares with the value as it is", () => {
    expect(filterPredicate("city", "100%_x")).toBe(`"city" = '100%_x'`);
    expect(excludePredicate("city", "Tokyo")).toBe(`"city" IS DISTINCT FROM 'Tokyo'`);
  });

  it("escapes quotes in the column and the value", () => {
    expect(filterPredicate('a"b', "O'Brien")).toBe(`"a""b" = 'O''Brien'`);
    expect(filterPredicate("c", "x' OR 1=1 --")).toBe(`"c" = 'x'' OR 1=1 --'`);
  });

  it("keeps a value with line breaks on one line", () => {
    expect(filterPredicate("c", "it's\r\na\\n")).toBe(`"c" = E'it''s\\r\\na\\\\n'`);
    expect(filterPredicate("c", "a\\n")).toBe(`"c" = 'a\\n'`);
  });

  it("treats empty and missing cells alike", () => {
    expect(filterPredicate("c", "")).toBe(`coalesce("c"::VARCHAR, '') = ''`);
    expect(excludePredicate("c", "")).toBe(`coalesce("c"::VARCHAR, '') <> ''`);
  });

  it("shortens long values in the menu", () => {
    expect(valueLabel("")).toBe("empty");
    expect(valueLabel("東京")).toBe('"東京"');
    expect(valueLabel("x".repeat(31))).toBe(`"${"x".repeat(30)}…"`);
  });
});
