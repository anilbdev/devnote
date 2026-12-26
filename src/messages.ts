/** Messages between the extension and the editor page. */
import type { Note } from "./format";
import type { Operation } from "./operations";
import type { ThemeId } from "./themes";

export type ToPage =
  /** Show this note. Sent on start and whenever the file changes elsewhere, as undo does. */
  | { type: "show"; doc: Note; readOnly: boolean }
  /** Send back any changes that have not been sent yet. */
  | { type: "flush"; request: number }
  /** Change from Edit to View, or back. */
  | { type: "toggleView" }
  /** Sent before the note, and when the user picks another theme. */
  | { type: "theme"; theme: ThemeId };

export type FromPage =
  | { type: "ready" }
  | { type: "edit"; operations: Operation[] }
  | { type: "flushed"; request: number; operations: Operation[] }
  | { type: "copy"; text: string }
  | { type: "undo" }
  | { type: "redo" };
