import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Note, minimalEdit, parseNote, serializeNote } from "../src/format";

const example = readFileSync("examples/login-flow.kkn", "utf8");
const note = (blocks: unknown[], extra = {}) =>
  JSON.stringify({ type: "kurukkan-notes", version: 1, blocks, ...extra });

function open(source: string): Note {
  const result = parseNote(source);
  if (result.status !== "ok") throw new Error(JSON.stringify(result));
  return result.doc;
}

describe("round trip", () => {
  it("opens notes from when the format was called devnote, and keeps their type", () => {
    const old = example.replace('"type": "kurukkan-notes"', '"type": "devnote"');
    expect(old).not.toBe(example);
    expect(serializeNote(open(old), old)).toBe(old);
  });

  it("leaves the example from the spec unchanged", () => {
    expect(serializeNote(open(example), example)).toBe(example);
  });

  it("keeps Windows line endings and a missing final newline", () => {
    const windows = example.trimEnd().replaceAll("\n", "\r\n");
    expect(serializeNote(open(windows), windows)).toBe(windows);
  });

  it("keeps unknown fields and unknown block types", () => {
    const source = note([{ id: "a", type: "table", rows: [[1]] }, { id: "b", type: "text", content: [], x: 1 }], { tags: ["y"] });
    expect(JSON.parse(serializeNote(open(source)))).toEqual(JSON.parse(source));
  });
});

describe("reading", () => {
  it("treats an empty file as a new note", () => {
    expect(open("").blocks).toEqual([]);
  });

  it("opens a newer version without checking its blocks", () => {
    const result = parseNote(note([{ surprising: true }], { version: 99 }));
    expect(result).toMatchObject({ status: "newer", version: 99 });
  });

  it.each([
    ["broken JSON", "{ nope"],
    ["another kind of file", '{"type":"excalidraw","version":2}'],
    ["a list", "[]"],
    ["a version that is not a number", note([], { version: "1" })],
    ["blocks that are not a list", '{"type":"kurukkan-notes","version":1,"blocks":{}}'],
    ["a title that is not text", note([], { title: 5 })],
    ["a block without an id", note([{ type: "text", content: [] }])],
    ["a repeated id", note([{ id: "a", type: "x" }, { id: "a", type: "x" }])],
    ["content that is not lines", note([{ id: "a", type: "text", content: "hello" }])],
    ["a diagram without data", note([{ id: "a", type: "diagram", engine: "excalidraw" }])],
  ])("refuses %s", (_name, source) => {
    expect(parseNote(source).status).toBe("invalid");
  });
});

describe("minimalEdit", () => {
  const apply = (before: string, after: string) => {
    const { start, end, text } = minimalEdit(before, after);
    return before.slice(0, start) + text + before.slice(end);
  };

  it.each([
    ["abc", "abXc"], ["aaa", "aa"], ["aa", "aaa"], ["", "x"], ["x", ""], ["same", "same"],
    ["a\r\nb", "a\r\n\r\nb"], ["a\r\nb", "ab"], ["a\nb", "a\r\nb"],
  ])("turns %j into %j", (before, after) => {
    expect(apply(before, after)).toBe(after);
  });

  it("touches only what changed", () => {
    expect(minimalEdit("one two three", "one 2 three")).toEqual({ start: 4, end: 7, text: "2" });
  });

  it("does not split a Windows line break", () => {
    const { start } = minimalEdit("a\r\nb", "a\r\r\nb");
    expect(start).toBe(1);
  });
});
