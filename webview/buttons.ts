import type { Command, EditorState } from "prosemirror-state";

export type Button = {
  icon: string;
  /** A word shown before the button, for a group where the icons alone say too little. */
  label?: string;
  title: string;
  /** Such as "Mod-B", where Mod is Cmd on a Mac and Ctrl elsewhere. */
  keys?: string;
  /** Shows the icon the way the button makes text look. */
  look?: "bold" | "italic" | "strike" | "code";
  run: Command;
  isOn?(state: EditorState): boolean;
};
export type ButtonGroup = Button[];

export const hasMark = (name: string) => (state: EditorState) => {
  const { from, to, empty, $from } = state.selection;
  const mark = state.schema.marks[name]!;
  return empty ? !!mark.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, mark);
};
