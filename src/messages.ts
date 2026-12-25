/** Messages between the extension and the editor page. */

export type Scene = { [key: string]: unknown };

export type ToPage =
  /** Show this drawing. Sent on start and whenever the file changes elsewhere. */
  | { type: "show"; scene: Scene; readOnly: boolean }
  /** Send back any drawing changes that have not been sent yet. */
  | { type: "flush"; request: number };

export type FromPage =
  | { type: "ready" }
  | { type: "edit"; scene: Scene }
  | { type: "flushed"; request: number; scene?: Scene };
