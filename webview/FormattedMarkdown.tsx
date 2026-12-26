import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { FORMAT, LINK, TABLE } from "./icons";
import { docToMarkdown, markdownToDoc, takeSource } from "./markdownDoc";
import {
  currentCode,
  currentLink,
  flattenCells,
  insertTable,
  inTable,
  markdownButtons,
  paste,
  plugins,
  setCodeLanguage,
  setLink,
  tableButtons,
} from "./markdownEditor";
import { replaceChanged } from "./replaceChanged";
import { Bar, Buttons, IconButton, toolbarKey } from "./Toolbar";
import { toggleToolbar, useShowsToolbar } from "./vscode";

/** Where the block was clicked, in the window. */
export type Point = { left: number; top: number };

type Props = {
  content: string[];
  /** Puts the cursor there. */
  at: Point | undefined;
  /** Where the cursor goes without a click. Without either, it goes to the end. */
  cursor: number | undefined;
  /** Buttons that every way of editing has. */
  children: ReactNode;
  onDone(): void;
  /** Tells where the cursor was when the editor closed. */
  onClose(cursor: number): void;
  onChange(content: string[]): void;
};

const LANGUAGES = "bash c cpp csharp css diff dockerfile go html java javascript json kotlin markdown php powershell python ruby rust sql swift typescript yaml".split(" ");
const MOST_ROWS = 8;
const MOST_COLUMNS = 8;

/** Edits markdown the way it looks, without showing any markdown. */
export function FormattedMarkdown(props: Props) {
  const { content, at, cursor, children } = props;
  const source = content.join("\n");
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  /** The markdown the editor already shows. */
  const shown = useRef(source);
  const [view, setView] = useState<EditorView>();
  const [state, setState] = useState<EditorState>();
  const [popup, setPopup] = useState<"table" | "link">();
  const showsToolbar = useShowsToolbar();

  useLayoutEffect(() => {
    const change = (markdown: string) => {
      if (markdown === shown.current) return;
      shown.current = markdown;
      latest.current.onChange(markdown.split("\n"));
    };
    const editor = new EditorView(host.current!, {
      state: EditorState.create({ doc: markdownToDoc(shown.current), plugins: [toolbarKey, ...plugins] }),
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Markdown text",
        "data-placeholder": "Type here, or paste markdown",
        spellcheck: "false",
      },
      transformPastedHTML: flattenCells,
      handlePaste: (self, event) =>
        paste(self, event, (markdown) => {
          change(markdown);
          latest.current.onDone();
        }),
      handleKeyDown(_self, event) {
        if (event.key !== "Escape") return false;
        latest.current.onDone();
        return true;
      },
      handleDOMEvents: {
        click(_self, event) {
          // VS Code opens every link that is clicked. Here a click only places the cursor.
          if ((event.target as Element).closest("a") && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            event.stopPropagation();
          }
          return false;
        },
      },
      dispatchTransaction(transaction) {
        editor.updateState(editor.state.apply(transaction));
        markEmpty(editor);
        setState(editor.state);
        if (transaction.docChanged && !transaction.getMeta("outside")) change(docToMarkdown(editor.state.doc));
      },
    });
    markEmpty(editor);
    const clicked = at && editor.posAtCoords(at);
    const { doc } = editor.state;
    // The empty line that the editor keeps below a list or table is not part of the text.
    const last = doc.lastChild!;
    const spare = doc.childCount > 1 && last.isTextblock && last.content.size === 0 ? last.nodeSize : 0;
    const end = doc.content.size - spare;
    // From the end, look back for a place to type.
    const place = clicked
      ? TextSelection.near(doc.resolve(clicked.pos))
      : TextSelection.near(doc.resolve(Math.min(cursor ?? end, doc.content.size)), cursor === undefined ? -1 : 1);
    editor.dispatch(editor.state.tr.setSelection(place));
    // Focusing would scroll to the cursor, away from the spot that was clicked.
    editor.dom.focus({ preventScroll: true });
    editor.focus();
    if (!at) {
      host.current!.scrollIntoView({ block: "nearest" });
      editor.dispatch(editor.state.tr.scrollIntoView());
    }
    setView(editor);
    return () => {
      latest.current.onClose(editor.state.selection.head);
      editor.destroy();
    };
  }, []);

  // Undo and changes to the file come from outside.
  useLayoutEffect(() => {
    if (!view || source === shown.current) return;
    shown.current = source;
    const next = markdownToDoc(source);
    replaceChanged(view, next);
    if (view.state.doc.eq(next)) takeSource(view.state.doc, next);
  }, [view, source]);

  const back = () => {
    setPopup(undefined);
    view?.focus();
  };
  const code = state && currentCode(state);
  return (
    <>
      <Bar>
        {view && state && (
          <>
            <span className="group">
              <IconButton
                icon={FORMAT}
                title={showsToolbar ? "Hide formatting" : "Show formatting"}
                keys="Mod-Shift-X"
                aria-expanded={showsToolbar}
                onClick={toggleToolbar}
              />
              {!inTable(state) && (
                <IconButton
                  icon={TABLE}
                  title="Add a table"
                  aria-expanded={popup === "table"}
                  onClick={() => setPopup(popup === "table" ? undefined : "table")}
                />
              )}
              {children}
            </span>
            {showsToolbar && (
              <>
                <Buttons view={view} state={state} groups={markdownButtons} />
                <span className="group">
                  <IconButton
                    icon={LINK}
                    title={currentLink(state) === undefined ? "Add a link" : "Change the link"}
                    aria-expanded={popup === "link"}
                    aria-pressed={currentLink(state) !== undefined}
                    disabled={!setLink("")(state)}
                    onClick={() => setPopup(popup === "link" ? undefined : "link")}
                  />
                </span>
              </>
            )}
            {code && (
              <select
                aria-label="Language"
                value={code.attrs.params}
                onChange={(event) => {
                  setCodeLanguage(event.target.value)(view.state, view.dispatch);
                  view.focus();
                }}
              >
                <option value="">Guess language</option>
                {code.attrs.params && !LANGUAGES.includes(code.attrs.params) && <option>{code.attrs.params}</option>}
                {LANGUAGES.map((language) => (
                  <option key={language}>{language}</option>
                ))}
              </select>
            )}
            {inTable(state) && <Buttons view={view} state={state} groups={tableButtons} />}
            {popup === "table" && (
              <TableSize
                onCancel={back}
                onPick={(rows, columns) => {
                  insertTable(rows, columns)(view.state, view.dispatch);
                  back();
                }}
              />
            )}
            {popup === "link" && (
              <LinkAddress
                address={currentLink(state) ?? ""}
                onCancel={back}
                onPick={(address) => {
                  setLink(address)(view.state, view.dispatch);
                  back();
                }}
              />
            )}
          </>
        )}
      </Bar>
      <div className="markdown" ref={host} />
    </>
  );
}

/** A grid of squares, where the one that is picked is the last cell of the table. */
function TableSize({ onPick, onCancel }: { onPick(rows: number, columns: number): void; onCancel(): void }) {
  const [size, setSize] = useState({ rows: 3, columns: 3 });
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => grid.current?.focus(), []);
  const { rows, columns } = size;
  const change = (down: number, right: number) =>
    setSize({
      rows: Math.max(1, Math.min(MOST_ROWS, rows + down)),
      columns: Math.max(1, Math.min(MOST_COLUMNS, columns + right)),
    });
  return (
    <div
      className="popup table-size"
      ref={grid}
      tabIndex={-1}
      role="group"
      aria-label={`Table size: ${rows} rows and ${columns} columns. Change it with the arrow keys`}
      onKeyDown={(event) => {
        const steps: Record<string, () => void> = {
          ArrowUp: () => change(-1, 0),
          ArrowDown: () => change(1, 0),
          ArrowLeft: () => change(0, -1),
          ArrowRight: () => change(0, 1),
          Enter: () => onPick(rows, columns),
          Escape: onCancel,
        };
        const step = steps[event.key];
        if (!step) return;
        event.preventDefault();
        step();
      }}
    >
      <div className="squares" style={{ gridTemplateColumns: `repeat(${MOST_COLUMNS}, 1fr)` }}>
        {Array.from({ length: MOST_ROWS * MOST_COLUMNS }, (_, index) => {
          const row = Math.floor(index / MOST_COLUMNS) + 1;
          const column = (index % MOST_COLUMNS) + 1;
          return (
            <span
              key={index}
              data-size={`${row}x${column}`}
              className={row <= rows && column <= columns ? "picked" : undefined}
              onMouseEnter={() => setSize({ rows: row, columns: column })}
              onClick={() => onPick(row, column)}
            />
          );
        })}
      </div>
      {rows} × {columns}
    </div>
  );
}

function LinkAddress(props: { address: string; onPick(address: string): void; onCancel(): void }) {
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => input.current?.select(), []);
  return (
    <form
      className="popup"
      onSubmit={(event) => {
        event.preventDefault();
        props.onPick(input.current!.value.trim());
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Closes only this, not the block.
        event.preventDefault();
        props.onCancel();
      }}
    >
      <input ref={input} aria-label="Address" placeholder="https://" defaultValue={props.address} />
      <button type="submit">OK</button>
      {props.address && (
        <button type="button" onClick={() => props.onPick("")}>
          Remove
        </button>
      )}
    </form>
  );
}

function markEmpty(view: EditorView) {
  const { doc } = view.state;
  const isEmpty = doc.childCount === 1 && doc.firstChild!.content.size === 0;
  view.dom.toggleAttribute("data-empty", isEmpty && doc.firstChild!.type.name === "paragraph");
}
