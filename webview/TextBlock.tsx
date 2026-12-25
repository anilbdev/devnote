import { type Node, Slice } from "prosemirror-model";
import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { useLayoutEffect, useRef } from "react";
import type { Line } from "../src/text";
import { docToLines, linesToDoc, plugins, sliceToText } from "./richText";

type Props = {
  content: Line[];
  readOnly: boolean;
  autoFocus: boolean;
  onChange(content: Line[]): void;
};

/** Text with lists, bold, italic and strikethrough. Everything else shows as typed. */
export function TextBlock(props: Props) {
  const { content, readOnly, autoFocus } = props;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  /** The content the editor already shows. */
  const shown = useRef(content);

  useLayoutEffect(() => {
    const editor = new EditorView(host.current!, {
      state: EditorState.create({ doc: linesToDoc(shown.current), plugins }),
      editable: () => !latest.current.readOnly,
      attributes: {
        class: "text",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Text block",
        spellcheck: "false",
      },
      clipboardTextSerializer: sliceToText,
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
      dispatchTransaction(transaction) {
        editor.updateState(editor.state.apply(transaction));
        markEmpty(editor);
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

  // Undo and changes to the file come from outside.
  useLayoutEffect(() => {
    if (content === shown.current || !view.current) return;
    shown.current = content;
    replaceChanged(view.current, linesToDoc(content));
  }, [content]);

  return <div ref={host} />;
}

/** Changes only the part that differs, and leaves the cursor there. */
function replaceChanged(view: EditorView, next: Node) {
  const { doc, tr } = view.state;
  const start = doc.content.findDiffStart(next.content);
  if (start === null) return;
  let { a, b } = doc.content.findDiffEnd(next.content)!;
  // Repeated text can make the two ends overlap.
  const overlap = start - Math.min(a, b);
  if (overlap > 0) {
    a += overlap;
    b += overlap;
  }
  tr.replace(start, a, next.slice(start, b)).setMeta("outside", true);
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(b, tr.doc.content.size)), -1));
  view.dispatch(tr);
}

function markEmpty(view: EditorView) {
  const { doc } = view.state;
  const isEmpty = doc.childCount === 1 && doc.firstChild!.content.size === 0;
  view.dom.toggleAttribute("data-empty", isEmpty && !doc.firstChild!.attrs.list);
}
