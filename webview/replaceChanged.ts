import type { Node } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

/** Changes only the part that differs, and leaves the cursor there. The transaction is marked "outside". */
export function replaceChanged(view: EditorView, next: Node) {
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
