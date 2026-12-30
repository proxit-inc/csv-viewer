import { expect, it } from "vitest";
import source from "../../src-tauri/src/types.rs?raw";
import { describeError } from "./backendError";
import { ja } from "./ja";

const texts = ja.backendErrors;

it("translates an error by its code, and shows any other as it is", () => {
  const error = { code: "noSuchLine", line: 9, lines: 1200, message: "Can't start at line 9" };
  expect(describeError(error, texts)).toBe("9行目からは読み込めません。ファイルは1,200行です。");
  expect(describeError(error, {})).toBe("Can't start at line 9");
  expect(describeError({ code: "new", message: "Something new" }, texts)).toBe("Something new");
  expect(describeError(new Error("thrown"), texts)).toBe("thrown");
  expect(describeError("text", texts)).toBe("text");
});

it("has a Japanese text for every error of the backend", () => {
  const variants = source.match(/pub enum CsvError \{([\s\S]*?)\n\}/)![1];
  const codes = [...variants.matchAll(/^ {4}([A-Z]\w*)/gm)].map(
    ([, name]) => name[0].toLowerCase() + name.slice(1),
  );
  expect(codes).toContain("tabNotFound");
  expect(Object.keys(texts).sort()).toEqual(codes.sort());
});
