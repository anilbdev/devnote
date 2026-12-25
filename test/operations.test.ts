import { describe, expect, it } from "vitest";
import { type Devnote, parseDevnote, serializeDevnote } from "../src/format";
import { applyOperation, type Operation } from "../src/operations";

const text = (id: string) => ({ id, type: "text", content: [id] });
const note = (...ids: string[]): Devnote => ({ type: "devnote", version: 1, blocks: ids.map(text) });
const order = (doc: Devnote) => doc.blocks.map((block) => block.id).join("");

describe("applyOperation", () => {
  it.each<[string, Operation, string]>([
    ["inserts at the top", { type: "insert", block: text("x"), after: null }, "xabc"],
    ["inserts below a block", { type: "insert", block: text("x"), after: "a" }, "axbc"],
    ["inserts at the end if the block above is gone", { type: "insert", block: text("x"), after: "?" }, "abcx"],
    ["moves up", { type: "move", id: "b", by: -1 }, "bac"],
    ["moves down", { type: "move", id: "b", by: 1 }, "acb"],
    ["does not move past the top", { type: "move", id: "a", by: -1 }, "abc"],
    ["does not move past the end", { type: "move", id: "c", by: 1 }, "abc"],
    ["deletes", { type: "delete", id: "b" }, "ac"],
    ["ignores a block that is gone", { type: "delete", id: "?" }, "abc"],
  ])("%s", (_name, operation, expected) => {
    const before = note("a", "b", "c");
    expect(order(applyOperation(before, operation))).toBe(expected);
    expect(order(before)).toBe("abc");
  });

  it("changes content and keeps unknown fields", () => {
    const doc = note("a");
    doc.blocks[0]!.colour = "red";
    const after = applyOperation(doc, { type: "setContent", id: "a", content: ["1", "2"] });
    expect(after.blocks[0]).toEqual({ id: "a", type: "text", content: ["1", "2"], colour: "red" });
  });

  describe("on a diagram", () => {
    const drawing = { id: "d", type: "diagram", engine: "excalidraw", caption: "C", data: { x: 1 } };
    const doc = { ...note(), blocks: [drawing] };

    it("replaces the drawing and keeps the rest", () => {
      const after = applyOperation(doc, { type: "setDrawing", id: "d", data: { elements: [] } });
      expect(after.blocks[0]).toEqual({ ...drawing, data: { elements: [] } });
    });

    it("changes the caption and leaves out an empty one", () => {
      const renamed = applyOperation(doc, { type: "setCaption", id: "d", caption: "New" });
      expect(renamed.blocks[0]).toEqual({ ...drawing, caption: "New" });
      const cleared = applyOperation(doc, { type: "setCaption", id: "d", caption: "" });
      expect(cleared.blocks[0]).not.toHaveProperty("caption");
    });
  });

  it("puts the title before the blocks and leaves out an empty one", () => {
    const titled = applyOperation({ ...note("a"), tags: 1 }, { type: "setTitle", title: "T" });
    expect(Object.keys(titled)).toEqual(["type", "version", "title", "blocks", "tags"]);
    expect(applyOperation(titled, { type: "setTitle", title: "" })).not.toHaveProperty("title");
  });

  it("gives a file that can be read again", () => {
    const after = applyOperation(note(), { type: "insert", block: text("x"), after: null });
    expect(parseDevnote(serializeDevnote(after)).status).toBe("ok");
  });
});
