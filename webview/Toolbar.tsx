import { keymap } from "prosemirror-keymap";
import type { EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { ReactNode } from "react";
import type { Button, ButtonGroup } from "./buttons";
import { toggleToolbar } from "./vscode";

/** The keys Microsoft Teams uses too. */
export const toolbarKey = keymap({ "Mod-Shift-x": toggleToolbar });

const isMac = navigator.platform.startsWith("Mac");

export function showKeys(keys: string): string {
  const names: Record<string, string> = isMac ? { Mod: "Cmd", Alt: "Option" } : { Mod: "Ctrl" };
  return keys.split("-").map((key) => names[key] ?? key).join("+");
}

/** Sits above a block, over the space between blocks, so that showing it moves nothing. */
export function Bar({ children }: { children: ReactNode }) {
  return (
    <div className="bar">
      <div
        role="toolbar"
        aria-label="Formatting"
        // The cursor stays in the text when a button is clicked.
        onMouseDown={(event) => {
          if (!(event.target as Element).closest("input, select")) event.preventDefault();
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function Buttons({ view, state, groups }: { view: EditorView; state: EditorState; groups: ButtonGroup[] }) {
  const show = (button: Button) => (
    <button
      key={button.title}
      type="button"
      className={button.look}
      title={button.keys ? `${button.title} (${showKeys(button.keys)})` : button.title}
      aria-label={button.title}
      aria-pressed={button.isOn?.(state)}
      disabled={!button.run(state)}
      onClick={() => {
        button.run(view.state, view.dispatch, view);
        view.focus();
      }}
    >
      {button.icon}
    </button>
  );
  // Such as headings in a table. Left out, so that the bar stays small.
  const usable = groups.filter((group) => group.some((button) => button.run(state)));
  return usable.map((group) => (
    <span className="group" key={group[0]!.title}>
      {group[0]!.label}
      {group.map(show)}
    </span>
  ));
}

export function Toolbar(props: { view: EditorView; state: EditorState; groups: ButtonGroup[] }) {
  return (
    <Bar>
      <Buttons {...props} />
    </Bar>
  );
}
