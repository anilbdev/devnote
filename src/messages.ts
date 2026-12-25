/** Messages between the extension and the editor page. */
import type { Devnote } from "./format";
import type { Operation } from "./operations";

export type ToPage =
  /** Show this note. Sent on start and whenever the file changes elsewhere, as undo does. */
  | { type: "show"; doc: Devnote; readOnly: boolean }
  /** Send back any changes that have not been sent yet. */
  | { type: "flush"; request: number };

export type FromPage =
  | { type: "ready" }
  | { type: "edit"; operations: Operation[] }
  | { type: "flushed"; request: number; operations: Operation[] }
  | { type: "undo" }
  | { type: "redo" };
