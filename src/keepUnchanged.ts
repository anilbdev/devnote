import type { Devnote } from "./format";

/** Puts back the old object for each block that is the same, so that only changed blocks are redrawn. */
export function keepUnchanged(before: Devnote | undefined, after: Devnote): Devnote {
  if (!before) return after;
  const old = new Map(before.blocks.map((block) => [block?.id, block]));
  return {
    ...after,
    blocks: after.blocks.map((block) => {
      const same = old.get(block?.id);
      return same !== undefined && isEqual(same, block) ? same : block;
    }),
  };
}

function isEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && isEqual(a[key as never], b[key as never]))
  );
}
