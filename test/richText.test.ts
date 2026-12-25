import { EditorState, TextSelection } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import { createDevnote, parseDevnote } from "../src/format";
import { applyOperation } from "../src/operations";
import type { Line } from "../src/text";
import { docToLines, lineNumbers, linesToDoc, plugins, sliceToText } from "../webview/richText";

const item = (list: "bullet" | "ordered", text: string, extra = {}): Line => ({ list, ...extra, text });

/** An editor without a window, with the cursor at `offset` in line `index`. */
function editor(content: Line[], index = 0, offset = 0) {
  let state = EditorState.create({ doc: linesToDoc(content), plugins });
  let position = 1 + offset;
  for (let before = 0; before < index; before++) position += state.doc.child(before).nodeSize;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, position)));
  const press = (key: string) => {
    const [name, shiftKey] = key.startsWith("Shift-") ? [key.slice(6), true] : [key, false];
    const event = { key: name, shiftKey, ctrlKey: false, altKey: false, metaKey: false };
    const view = { get state() { return state; }, dispatch: (tr: never) => { state = state.apply(tr); } };
    return plugins.some((plugin) => plugin.props.handleKeyDown?.call(plugin, view as never, event as never));
  };
  return { press, lines: () => docToLines(state.doc) };
}

describe("lines in the file", () => {
  it.each<[string, Line[]]>([
    ["plain text with spaces and symbols", ["  a  b\t*c* <d>", "", "1. typed", " "]],
    ["lists", [item("ordered", "a", { start: 3 }), item("bullet", "b", { indent: 1 }), item("bullet", "")]],
    ["formatting", [{ text: ["a ", { text: "b", bold: true, italic: true }, { text: "c", strike: true }] }]],
  ])("come back unchanged: %s", (_name, content) => {
    expect(docToLines(linesToDoc(content))).toEqual(content);
  });

  it("raise the version only when a note has formatted lines", () => {
    const block = { id: "a", type: "text", content: [""] };
    const doc = applyOperation(createDevnote(), { type: "insert", block, after: null });
    const plain = applyOperation(doc, { type: "setContent", id: "a", content: ["x"] });
    const rich = applyOperation(doc, { type: "setContent", id: "a", content: [item("bullet", "x")] });
    expect([plain.version, rich.version]).toEqual([1, 2]);
    expect(parseDevnote(JSON.stringify(rich)).status).toBe("ok");
  });

  it.each([5, { text: 5 }, { list: "roman", text: "" }, { text: [{ text: "a", bold: "yes" }] }, { list: "bullet", indent: -1, text: "" }])(
    "are refused when wrong: %j",
    (line) => {
      const doc = { type: "devnote", version: 2, blocks: [{ id: "a", type: "text", content: [line] }] };
      expect(parseDevnote(JSON.stringify(doc)).status).toBe("invalid");
    },
  );
});

describe("numbers", () => {
  it("count per indent, and start again after other lines", () => {
    const doc = linesToDoc([
      item("ordered", "a", { start: 2 }),
      item("ordered", "b", { indent: 1 }),
      item("bullet", "c", { indent: 2 }),
      item("ordered", "d", { indent: 1 }),
      item("ordered", "e"),
      item("ordered", "f", { indent: 1 }),
      "plain",
      item("ordered", "g"),
    ]);
    expect(lineNumbers(doc)).toEqual([2, 1, undefined, 2, 3, 1, undefined, 1]);
  });

  it("are included when copying to other apps", () => {
    const doc = linesToDoc([item("ordered", "a"), item("bullet", "b", { indent: 1 }), "c"]);
    expect(sliceToText(doc.slice(0, doc.content.size))).toBe("1. a\n   - b\nc");
  });
});

describe("keys in a list", () => {
  it("Enter adds an item, and splits one in the middle", () => {
    const { press, lines } = editor([item("ordered", "ab", { start: 4 })], 0, 1);
    press("Enter");
    expect(lines()).toEqual([item("ordered", "a", { start: 4 }), item("ordered", "b")]);
  });

  it("Enter on an empty item steps out", () => {
    const { press, lines } = editor([item("bullet", "", { indent: 1 })]);
    press("Enter");
    expect(lines()).toEqual([item("bullet", "")]);
    press("Enter");
    expect(lines()).toEqual([""]);
  });

  it("Tab and Shift-Tab indent, but only in a list", () => {
    const { press, lines } = editor([item("bullet", "a")]);
    expect(press("Tab")).toBe(true);
    expect(lines()).toEqual([item("bullet", "a", { indent: 1 })]);
    expect(press("Shift-Tab")).toBe(true);
    expect(lines()).toEqual([item("bullet", "a")]);
    expect(editor(["a"]).press("Tab")).toBe(false);
  });

  it("Backspace at the start turns an item into plain text", () => {
    const { press, lines } = editor([item("bullet", "a")]);
    press("Backspace");
    expect(lines()).toEqual(["a"]);
  });
});
