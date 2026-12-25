/**
 * Build step 2 only: the editor shows the first diagram of a note.
 * The scrolling page in step 3 replaces this file.
 */
import { type Devnote, isDiagram } from "./format";
import type { Scene } from "./messages";

export function firstScene(doc: Devnote): Scene {
  return findDiagram(doc)?.data ?? {};
}

/** Puts the drawing in the first diagram block, adding one if there is none. */
export function withScene(doc: Devnote, scene: Scene): Devnote {
  const target = findDiagram(doc);
  if (!target) {
    const id = crypto.randomUUID();
    const block = { id, type: "diagram" as const, engine: "excalidraw", data: scene };
    return { ...doc, blocks: [...doc.blocks, block] };
  }
  const blocks = doc.blocks.map((block) =>
    block === target ? { ...target, data: { ...target.data, ...scene } } : block,
  );
  return { ...doc, blocks };
}

function findDiagram(doc: Devnote) {
  return doc.blocks.filter(isDiagram).find((block) => block.engine === "excalidraw");
}
