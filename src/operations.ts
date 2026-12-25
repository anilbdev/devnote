/**
 * Changes to a note. The page applies each one to what it shows, and the
 * extension applies the same one to the file.
 */
import type { Block, Devnote } from "./format";
import type { Line } from "./text";

export type Scene = { [key: string]: unknown };

export type Operation =
  | { type: "setTitle"; title: string }
  | { type: "setContent"; id: string; content: Line[] }
  | { type: "setCaption"; id: string; caption: string }
  /** Replaces all of the drawing. */
  | { type: "setDrawing"; id: string; data: Scene }
  /** `after` is the id of the block above, or null for the top of the page. */
  | { type: "insert"; block: Block; after: string | null }
  | { type: "move"; id: string; by: -1 | 1 }
  | { type: "delete"; id: string };

/** Returns the changed note, or the same object if there is nothing to change. */
export function applyOperation(doc: Devnote, operation: Operation): Devnote {
  if (operation.type === "setTitle") {
    const { type, version, title: _old, ...rest } = doc;
    // An empty title is left out of the file.
    const title = operation.title === "" ? {} : { title: operation.title };
    return { type, version, ...title, ...rest };
  }

  const { blocks } = doc;
  const indexOf = (id: string) => blocks.findIndex((block) => block.id === id);

  if (operation.type === "insert") {
    // A block above that no longer exists puts the new one at the end.
    const above = operation.after === null ? -1 : indexOf(operation.after);
    const at = above === -1 && operation.after !== null ? blocks.length : above + 1;
    return { ...doc, blocks: blocks.toSpliced(at, 0, operation.block) };
  }

  const index = indexOf(operation.id);
  const block = blocks[index];
  if (!block) return doc;

  switch (operation.type) {
    case "setContent":
      return {
        ...doc,
        // Formatted lines came with version 2. A note without any stays readable to version 1.
        version: operation.content.some((line) => typeof line !== "string")
          ? Math.max(doc.version, 2)
          : doc.version,
        blocks: blocks.with(index, { ...block, content: operation.content }),
      };
    case "setDrawing":
      return { ...doc, blocks: blocks.with(index, { ...block, data: operation.data }) };
    case "setCaption": {
      const { data, caption: _old, ...rest } = block;
      // An empty caption is left out of the file.
      const caption = operation.caption === "" ? {} : { caption: operation.caption };
      return { ...doc, blocks: blocks.with(index, { ...rest, ...caption, data }) };
    }
    case "move": {
      const to = index + operation.by;
      if (to < 0 || to >= blocks.length) return doc;
      return { ...doc, blocks: blocks.toSpliced(index, 1).toSpliced(to, 0, block) };
    }
    case "delete":
      return { ...doc, blocks: blocks.toSpliced(index, 1) };
  }
}
