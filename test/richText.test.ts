import { readFileSync } from "node:fs";
import { EditorState, TextSelection } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import { createNote, parseNote } from "../src/format";
import { applyOperation } from "../src/operations";
import { HIGHLIGHTS, type Line, TEXT_COLORS } from "../src/text";
import type { Button } from "../webview/buttons";
import { ON_WHITE } from "../webview/copyText";
import { docToLines, lineNumbers, linesToDoc, plugins, sliceToText, textButtons } from "../webview/richText";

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
  const buttons = textButtons.flat().flatMap((each): Button[] => ("choices" in each ? each.choices : [each]));
  /** Presses a toolbar button for `length` characters from the cursor. */
  const click = (title: string, length = 0) => {
    const { from } = state.selection;
    if (length > 0) state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, from + length)));
    buttons.find((button) => button.title === title)!.run(state, (tr) => { state = state.apply(tr); });
  };
  const type = (text: string) => { state = state.apply(state.tr.insertText(text)); };
  return { press, click, type, lines: () => docToLines(state.doc) };
}

describe("lines in the file", () => {
  it.each<[string, Line[]]>([
    ["plain text with spaces and symbols", ["  a  b\t*c* <d>", "", "1. typed", " "]],
    ["lists", [item("ordered", "a", { start: 3 }), item("bullet", "b", { indent: 1 }), item("bullet", "")]],
    ["formatting", [{ text: ["a ", { text: "b", bold: true, italic: true }, { text: "c", strike: true }] }]],
    ["headings", [{ heading: 1, text: "a" }, { heading: 3, text: ["b ", { text: "c", bold: true }] }]],
    ["colours", [{ text: [{ text: "a", bold: true, color: "red", highlight: "pink" }, { text: "b", highlight: "green" }] }]],
    ["colours of a later version", [{ list: "bullet", text: [{ text: "a", color: "teal" }] }]],
  ])("come back unchanged: %s", (_name, content) => {
    expect(docToLines(linesToDoc(content))).toEqual(content);
  });

  it("raise the version only when a note has formatted lines", () => {
    const block = { id: "a", type: "text", content: [""] };
    const doc = applyOperation(createNote(), { type: "insert", block, after: null });
    const plain = applyOperation(doc, { type: "setContent", id: "a", content: ["x"] });
    const rich = applyOperation(doc, { type: "setContent", id: "a", content: [item("bullet", "x")] });
    expect([plain.version, rich.version]).toEqual([1, 2]);
    expect(parseNote(JSON.stringify(rich)).status).toBe("ok");
    for (const line of [
      { heading: 2, text: "x" },
      { text: [{ text: "x", color: "red" }] },
      { text: ["x", { text: "x", highlight: "yellow" }] },
    ]) {
      const newer = applyOperation(rich, { type: "setContent", id: "a", content: [item("bullet", "x"), line] });
      expect(newer.version).toBe(3);
      expect(parseNote(JSON.stringify(newer)).status).toBe("ok");
    }
  });

  it.each([5, { text: 5 }, { list: "roman", text: "" }, { text: [{ text: "a", bold: "yes" }] }, { list: "bullet", indent: -1, text: "" },
    { heading: 4, text: "" }, { heading: 0, text: "" }, { heading: 1, list: "bullet", text: "" }, { text: [{ text: "a", color: 5 }] }, { text: [{ text: "a", highlight: "" }] }])(
    "are refused when wrong: %j",
    (line) => {
      const doc = { type: "kurukkan-notes", version: 3, blocks: [{ id: "a", type: "text", content: [line] }] };
      expect(parseNote(JSON.stringify(doc)).status).toBe("invalid");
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

describe("headings", () => {
  it("replace a list item, and a list replaces a heading", () => {
    const { click, lines } = editor([item("bullet", "a", { indent: 2 }), "b"]);
    click("Large heading");
    expect(lines()).toEqual([{ heading: 1, text: "a" }, "b"]);
    click("Numbered list");
    expect(lines()).toEqual([item("ordered", "a"), "b"]);
    click("Normal text");
    expect(lines()).toEqual([item("ordered", "a"), "b"]);
  });

  it("end with the line, but can be split", () => {
    const end = editor([{ heading: 2, text: "ab" }], 0, 2);
    end.press("Enter");
    expect(end.lines()).toEqual([{ heading: 2, text: "ab" }, ""]);
    const middle = editor([{ heading: 2, text: "ab" }], 0, 1);
    middle.press("Enter");
    expect(middle.lines()).toEqual([{ heading: 2, text: "a" }, { heading: 2, text: "b" }]);
  });

  it("become normal text with Backspace at the start, or from the menu", () => {
    const { press, click, lines } = editor([{ heading: 1, text: "a" }]);
    press("Backspace");
    expect(lines()).toEqual(["a"]);
    click("Small heading");
    click("Normal text");
    expect(lines()).toEqual(["a"]);
  });
});

describe("colours", () => {
  it("are set, replaced and taken away on the selection", () => {
    const { click, lines } = editor(["abc"]);
    click("Red", 2);
    click("Purple");
    click("Yellow");
    expect(lines()).toEqual([{ text: [{ text: "ab", color: "purple", highlight: "yellow" }, "c"] }]);
    click("Normal colour");
    click("No highlight");
    expect(lines()).toEqual(["abc"]);
  });

  it("apply to what is typed next", () => {
    const { click, type, lines } = editor(["a"], 0, 1);
    click("Orange");
    type("b");
    click("Normal colour");
    type("c");
    expect(lines()).toEqual([{ text: ["a", { text: "b", color: "orange" }, "c"] }]);
  });

  it("can be read on the page, on each other, and on white after copying", () => {
    const css = readFileSync("webview/main.css", "utf8");
    const shades = (name: string) => [...css.matchAll(new RegExp(`--${name}: (#[0-9a-f]{6});`, "g"))].map((found) => found[1]!);
    const light = (shade: string) => {
      const [r, g, b] = [1, 3, 5].map((at) => {
        const part = parseInt(shade.slice(at, at + 2), 16) / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contrast = (one: string, other: string) => {
      const [low, high] = [light(one), light(other)].sort((a, b) => a - b);
      return (high! + 0.05) / (low! + 0.05);
    };
    const pages = [["#1f1f1f", "#2b2b2b"], ["#ffffff", "#f3f3f3"]];
    const texts = ["#cccccc", "#3b3b3b"];
    for (const [theme, page] of pages.entries()) {
      const marks = HIGHLIGHTS.map((name) => shades(`highlight-${name}`)[theme]!);
      const colors = TEXT_COLORS.map((name) => shades(`color-${name}`)[theme]!);
      for (const back of [...page, ...marks]) {
        for (const text of colors) expect(contrast(text, back), `${text} on ${back}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const back of marks) expect(contrast(texts[theme]!, back)).toBeGreaterThanOrEqual(4.5);
    }
    for (const name of TEXT_COLORS) expect(ON_WHITE.color![name]).toBe(shades(`color-${name}`)[1]);
    for (const name of HIGHLIGHTS) expect(ON_WHITE.highlight![name]).toBe(shades(`highlight-${name}`)[1]);
  });
});
