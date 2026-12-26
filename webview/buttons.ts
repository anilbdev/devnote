import type { Command, EditorState } from "prosemirror-state";

export type Button = {
  /** One of the pictures in icons.ts. */
  icon: string;
  title: string;
  /** Such as "Mod-B", where Mod is Cmd on a Mac and Ctrl elsewhere. */
  keys?: string;
  run: Command;
  isOn?(state: EditorState): boolean;
};
export type ButtonGroup = Button[];

export const hasMark = (name: string) => (state: EditorState) => {
  const { from, to, empty, $from } = state.selection;
  const mark = state.schema.marks[name]!;
  return empty ? !!mark.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, mark);
};
