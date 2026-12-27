import { keymap } from "prosemirror-keymap";
import type { EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { type ButtonHTMLAttributes, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { Button, ButtonGroup, Menu } from "./buttons";
import { toggleTextToolbar, toggleToolbar } from "./vscode";

/** The keys Microsoft Teams uses too. */
export const toolbarKey = keymap({ "Mod-Shift-x": toggleToolbar });
export const textToolbarKey = keymap({ "Mod-Shift-x": toggleTextToolbar });

const isMac = navigator.platform.startsWith("Mac");

export function showKeys(keys: string): string {
  const names: Record<string, string> = isMac ? { Mod: "Cmd", Alt: "Option" } : { Mod: "Ctrl" };
  return keys.split("-").map((key) => names[key] ?? key).join("+");
}

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon: string;
  /** Shown when the pointer rests on the button, because the picture alone may not be clear. */
  title: string;
  /** Such as "Mod-B". Added to the title. */
  keys?: string;
};

export function IconButton({ icon, title, keys, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      title={keys ? `${title} (${showKeys(keys)})` : title}
      aria-label={title}
      {...rest}
      dangerouslySetInnerHTML={{ __html: icon }}
    />
  );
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

type ButtonsProps = { view: EditorView; state: EditorState; groups: ButtonGroup[] };

export function Buttons({ view, state, groups }: ButtonsProps) {
  const show = (button: Button | Menu) =>
    "choices" in button ? (
      <MenuButton key={button.title} menu={button} view={view} state={state} />
    ) : (
      <ActionButton key={button.title} button={button} view={view} state={state} />
    );
  // Such as headings in a table. Left out, so that the bar stays small.
  const usable = groups.filter((group) => group.some((button) => "choices" in button || button.run(state)));
  return usable.map((group) => (
    <span className="group" key={group[0]!.title}>
      {group.map(show)}
    </span>
  ));
}

function ActionButton({ button, view, state }: { button: Button; view: EditorView; state: EditorState }) {
  return (
    <IconButton
      icon={button.icon}
      className={button.className}
      title={button.title}
      keys={button.keys}
      aria-pressed={button.isOn?.(state)}
      disabled={!button.run(state)}
      onClick={() => {
        button.run(view.state, view.dispatch, view);
        view.focus();
      }}
    />
  );
}

/** Shows its choices below it. Picking one, Escape or a click elsewhere closes them. */
function MenuButton({ menu, view, state }: { menu: Menu; view: EditorView; state: EditorState }) {
  const [isOpen, setOpen] = useState(false);
  const choices = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!isOpen) return;
    const all = choices.current!;
    all.querySelector<HTMLElement>('[aria-pressed="true"], button')?.focus();
  }, [isOpen]);
  return (
    <span className="menu">
      <IconButton
        icon={menu.icon}
        title={menu.title}
        aria-pressed={menu.isOn(state)}
        aria-expanded={isOpen}
        onClick={() => {
          setOpen(!isOpen);
          if (isOpen) view.focus();
        }}
      />
      {isOpen && (
        <span
          className="popup"
          role="group"
          aria-label={menu.title}
          ref={choices}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
          }}
          onKeyDown={(event) => {
            const { key } = event;
            if (key === "Escape") {
              // Closes only this, not the block.
              event.preventDefault();
              view.focus();
              return;
            }
            const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[key];
            if (!step) return;
            event.preventDefault();
            const buttons = [...event.currentTarget.querySelectorAll("button")];
            const from = buttons.indexOf(document.activeElement as HTMLButtonElement);
            buttons.at((from + step) % buttons.length)?.focus();
          }}
        >
          {menu.choices.map((button) => (
            <ActionButton key={button.title} button={button} view={view} state={state} />
          ))}
        </span>
      )}
    </span>
  );
}

export function Toolbar(props: ButtonsProps) {
  return (
    <Bar>
      <Buttons {...props} />
    </Bar>
  );
}
