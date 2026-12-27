import { Slice } from "prosemirror-model";
import { EditorState, Selection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { useLayoutEffect, useRef, useState } from "react";
import type { Line } from "../src/text";
import { copySerializer } from "./copyText";
import { replaceChanged } from "./replaceChanged";
import { docToLines, linesToDoc, plugins, sliceToText, textButtons } from "./richText";
import { textToolbarKey, Toolbar } from "./Toolbar";
import { useShowsTextToolbar } from "./vscode";

type Props = {
  content: Line[];
  autoFocus: boolean;
  /** Set when typing starts with Enter. A click needs no help. */
  isEditing: boolean;
  /** Called on Escape. */
  onDone(): void;
  onChange(content: Line[]): void;
};

/** Text with headings, lists, colours, bold, italic and strikethrough. Everything else shows as typed. */
export function TextBlock(props: Props) {
  const { content, autoFocus, isEditing } = props;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  /** The content the editor already shows. */
  const shown = useRef(content);
  /** Whether the cursor has a place to come back to. */
  const hadFocus = useRef(false);
  const showsToolbar = useShowsTextToolbar();
  const [hasFocus, setHasFocus] = useState(false);
  /** The state the toolbar shows. Kept only while there is one, so that typing stays quick. */
  const [state, setState] = useState<EditorState>();
  const hasToolbar = showsToolbar && hasFocus;
  const wantsState = useRef(hasToolbar);
  wantsState.current = hasToolbar;

  useLayoutEffect(() => {
    const editor = new EditorView(host.current!, {
      state: EditorState.create({ doc: linesToDoc(shown.current), plugins: [textToolbarKey, ...plugins] }),
      attributes: {
        class: "text",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Text block",
        spellcheck: "false",
      },
      clipboardTextSerializer: sliceToText,
      clipboardSerializer: copySerializer,
      handlePaste(self, event) {
        // Text copied from a text block keeps its formatting. Other text arrives as typed.
        const clipboard = event.clipboardData;
        if (clipboard?.getData("text/html").includes("data-pm-slice")) return false;
        const text = clipboard?.getData("text/plain");
        if (!text) return true;
        const pasted = linesToDoc(text.split(/\r\n|\r|\n/));
        self.dispatch(self.state.tr.replaceSelection(new Slice(pasted.content, 1, 1)).scrollIntoView());
        return true;
      },
      handleKeyDown(_self, event) {
        if (event.key !== "Escape") return false;
        latest.current.onDone();
        return true;
      },
      dispatchTransaction(transaction) {
        editor.updateState(editor.state.apply(transaction));
        markEmpty(editor);
        if (wantsState.current) setState(editor.state);
        if (!transaction.docChanged || transaction.getMeta("outside")) return;
        shown.current = docToLines(editor.state.doc);
        latest.current.onChange(shown.current);
      },
    });
    markEmpty(editor);
    view.current = editor;
    return () => editor.destroy();
  }, []);

  useLayoutEffect(() => {
    if (!autoFocus) return;
    view.current?.focus();
    host.current?.scrollIntoView({ block: "nearest" });
  }, [autoFocus]);

  useLayoutEffect(() => {
    const editor = view.current;
    if (!isEditing || !editor) return;
    const { tr } = editor.state;
    if (!hadFocus.current) tr.setSelection(Selection.atEnd(tr.doc));
    editor.dom.focus({ preventScroll: true });
    editor.focus();
    editor.dispatch(tr.scrollIntoView());
  }, [isEditing]);

  // Undo and changes to the file come from outside.
  useLayoutEffect(() => {
    if (content === shown.current || !view.current) return;
    shown.current = content;
    replaceChanged(view.current, linesToDoc(content));
  }, [content]);

  return (
    <div
      onFocus={() => {
        setState(view.current?.state);
        hadFocus.current = true;
        setHasFocus(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHasFocus(false);
      }}
    >
      {hasToolbar && view.current && (
        <Toolbar view={view.current} state={state ?? view.current.state} groups={textButtons} />
      )}
      <div ref={host} />
    </div>
  );
}

function markEmpty(view: EditorView) {
  const { doc } = view.state;
  const isEmpty = doc.childCount === 1 && doc.firstChild!.content.size === 0;
  view.dom.toggleAttribute("data-empty", isEmpty && !doc.firstChild!.attrs.list && !doc.firstChild!.attrs.heading);
}
