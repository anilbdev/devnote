import { describe, expect, it } from "vitest";
import type { Note } from "../src/format";
import { keepUnchanged } from "../src/keepUnchanged";

const note = (data: object): Note => ({
  type: "kurukkan-notes",
  version: 1,
  blocks: [
    { id: "t", type: "text", content: ["hi"] },
    { id: "d", type: "diagram", engine: "excalidraw", data },
  ],
});

describe("keepUnchanged", () => {
  it("keeps the old objects of blocks that are the same", () => {
    const before = note({ a: 1 });
    const after = structuredClone(before);
    (after.blocks[0]!.content as string[])[0] = "changed";
    const kept = keepUnchanged(before, after);
    expect(kept).toEqual(after);
    expect(kept.blocks[1]).toBe(before.blocks[1]);
    expect(kept.blocks[0]).not.toBe(before.blocks[0]);
  });

  it("notices added, removed and undefined parts", () => {
    const before = note({});
    const after = structuredClone(before);
    after.blocks[0]!.colour = "red";
    after.blocks.pop();
    expect(keepUnchanged(before, after)).toEqual(after);
    expect(keepUnchanged(after, before).blocks[0]).toBe(before.blocks[0]);
    expect(keepUnchanged(undefined, after)).toBe(after);
  });
});
