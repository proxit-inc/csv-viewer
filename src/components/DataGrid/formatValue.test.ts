import { describe, expect, it } from "vitest";
import {
  formatNumber,
  formatJson,
  markLineBreaks,
  normalizeLineBreaks,
  splitInvisibles,
} from "./formatValue";

it("marks and normalizes every kind of line break", () => {
  expect(markLineBreaks("a\r\nb\nc\rd")).toBe("a↵b↵c↵d");
  expect(markLineBreaks(undefined)).toBe("");
  expect(normalizeLineBreaks("a\r\nb\nc\rd")).toBe("a\nb\nc\nd");
});

it("marks what can't be seen, and only that", () => {
  const marked = (value?: string) =>
    splitInvisibles(value)
      .map((part) => (typeof part === "string" ? part : `<${part.mark}>`))
      .join("");
  expect(marked("  a b ")).toBe("<··>a b<·>");
  expect(marked("   ")).toBe("<···>");
  expect(marked("a \r\n b")).toBe("a<·>\r\n<·>b");
  expect(marked("山田　太郎\t")).toBe("山田<□>太郎<→>");
  expect(marked("\uFEFFid\u200B\u00A0\0")).toBe("<U+FEFF>id<U+200B><U+00A0><U+0000>");
  expect(marked("👨‍👩‍👧 👩🏽‍🚀 ❤️‍🔥 ｶﾞ é")).toBe("👨‍👩‍👧 👩🏽‍🚀 ❤️‍🔥 ｶﾞ é");
  expect(marked("a\u200Db")).toBe("a<U+200D>b");
  expect(marked("")).toBe("");
  expect(marked(undefined)).toBe("");
});

describe("formatJson", () => {
  it("indents like JSON.stringify", () => {
    const value = { a: [1, { b: null }], "k:,{": 'q"\\[x]', empty: {}, none: [], t: true };
    expect(formatJson(JSON.stringify(value))).toBe(JSON.stringify(value, null, 2));
    expect(formatJson(` ${JSON.stringify(value, null, 7)}\n`)).toBe(JSON.stringify(value, null, 2));
  });

  it("keeps numbers and repeated keys as written", () => {
    expect(formatJson('{"id":12345678901234567890,"id":1.0}')).toBe(
      '{\n  "id": 12345678901234567890,\n  "id": 1.0\n}',
    );
  });

  it("handles long strings, with and without escapes", () => {
    for (const text of ["!".repeat(1_000_000), '\\"'.repeat(500_000)]) {
      expect(formatJson(JSON.stringify([text]))).toBe(JSON.stringify([text], null, 2));
    }
  });

  it("leaves everything else alone", () => {
    for (const value of ["", "12", '"text"', "null", "[draft] note", "{a: 1}"]) {
      expect(formatJson(value)).toBeNull();
    }
    expect(formatJson("[".repeat(5000) + "]".repeat(5000))).toBeNull();
  });
});

it("shows numbers without the noise of floating point", () => {
  expect(formatNumber(0.1 + 0.2)).toBe("0.3");
  expect(formatNumber(1234567.5)).toBe("1,234,567.5");
  expect(formatNumber(-3)).toBe("-3");
  expect(formatNumber(1.5e-9)).toBe("1.5e-9");
  expect(formatNumber(2e20)).toBe("200000000000000000000");
});
