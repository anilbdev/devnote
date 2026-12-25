import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { Block, DiagramBlock, Note } from "../src/format";
import { keepUnchanged } from "../src/keepUnchanged";
import type { FromPage, ToPage } from "../src/messages";
import { applyOperation, type Operation, type Scene } from "../src/operations";
import { type Actions, AddBlock, BlockView } from "./BlockView";
import { Outbox } from "./outbox";
import { currentPlace, type ScrollPlace, scrollToPlace } from "./scrollPlace";

// Loaded only when a diagram is opened, so that notes open quickly.
const DiagramEditor = lazy(() => import("./DiagramEditor"));

declare function acquireVsCodeApi(): {
  postMessage(message: FromPage): void;
  getState(): { place?: ScrollPlace } | undefined;
  setState(state: { place?: ScrollPlace }): void;
};

const vscode = acquireVsCodeApi();
const outbox = new Outbox((operations) => vscode.postMessage({ type: "edit", operations }));

type Shown = {
  doc: Note;
  readOnly: boolean;
  /** Goes up when the file changes outside this page. */
  revision: number;
};

export function App() {
  const [shown, setShown] = useState<Shown>();
  /** The diagram being drawn, with what Cancel should bring back. */
  const [openDiagram, setOpenDiagram] = useState<{ id: string; before: Scene; isNew: boolean }>();
  const [newBlock, setNewBlock] = useState<string>();
  /** The markdown block whose source is showing. */
  const [editing, setEditing] = useState<string>();
  const drawing = useRef(false);
  const pointerDown = useRef(false);
  const page = useRef<HTMLElement>(null);

  const showChange = (operation: Operation) =>
    setShown((last) => last && { ...last, doc: applyOperation(last.doc, operation) });

  // Made once and only from things that never change, so that blocks can skip redrawing.
  const [actions] = useState<Actions>(() => {
    const perform = (operation: Operation) => {
      showChange(operation);
      outbox.send(operation);
    };
    const stopEditing = (id: string) => setEditing((last) => (last === id ? undefined : last));
    return {
      perform,
      type(target, operation) {
        showChange(operation);
        outbox.queue(target, () => operation);
      },
      add(kind, after) {
        const id = crypto.randomUUID();
        const block: Block =
          kind === "diagram"
            ? { id, type: kind, engine: "excalidraw", data: {} }
            : { id, type: kind, content: [""] };
        setNewBlock(id);
        if (kind === "markdown") setEditing(id);
        if (kind === "diagram") setOpenDiagram({ id, before: {}, isNew: true });
        perform({ type: "insert", block, after });
      },
      edit: setEditing,
      stopEditing,
      // Closing a source changes the height of the page. During a click that would move
      // the thing being clicked away from the pointer, so it waits for the click to end.
      stopEditingAfterClick(id) {
        if (!pointerDown.current) stopEditing(id);
        else window.addEventListener("pointerup", () => setTimeout(() => stopEditing(id)), { once: true });
      },
      openDiagram(id, before) {
        setNewBlock(undefined);
        setOpenDiagram({ id, before, isNew: false });
      },
    };
  });
  const { perform, type } = actions;

  useEffect(() => {
    const onMessage = ({ data }: MessageEvent<ToPage>) => {
      if (data.type === "flush") {
        const operations = outbox.take();
        vscode.postMessage({ type: "flushed", request: data.request, operations });
      } else {
        outbox.clear();
        const { doc, readOnly } = data;
        setShown((last) => ({
          doc: keepUnchanged(last?.doc, doc),
          readOnly,
          revision: (last?.revision ?? 0) + 1,
        }));
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      // Shortcuts such as undo and close tab must not run ahead of the last typing.
      outbox.sendPending();
      const key = event.key.toLowerCase();
      const isUndo = key === "z" || key === "y";
      // VS Code acts on every key that gets past this page. Excalidraw has its own undo
      // and shortcuts, which have already run, so VS Code must not act on those too.
      if (drawing.current) {
        if (isUndo || event.defaultPrevented) event.stopPropagation();
        return;
      }
      if (!isUndo) {
        // Such as bold in a text block, which would also open or close the VS Code sidebar.
        if (event.defaultPrevented) event.stopPropagation();
        return;
      }
      event.stopPropagation();
      event.preventDefault();
      vscode.postMessage({ type: key === "y" || event.shiftKey ? "redo" : "undo" });
    };
    const onLeave = () => outbox.sendPending();
    const onScroll = () => {
      if (!drawing.current && page.current) vscode.setState({ place: currentPlace(page.current) });
    };
    window.addEventListener("message", onMessage);
    document.addEventListener("keydown", onKey);
    window.addEventListener("blur", onLeave);
    window.addEventListener("scrollend", onScroll);
    vscode.postMessage({ type: "ready" });
    return () => {
      window.removeEventListener("message", onMessage);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onLeave);
      window.removeEventListener("scrollend", onScroll);
    };
  }, []);

  useEffect(() => {
    const onDown = () => {
      pointerDown.current = true;
    };
    const onUp = () => {
      pointerDown.current = false;
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
    };
  }, []);

  // Pasting outside a text field adds the whole text as one markdown block.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (!shown || shown.readOnly || drawing.current) return;
      if ((event.target as Element).closest?.("textarea, input, [contenteditable=true]")) return;
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (text.trim() === "") return;
      event.preventDefault();
      const id = crypto.randomUUID();
      const block = { id, type: "markdown", content: text.trimEnd().split(/\r\n|\r|\n/) };
      setNewBlock(id);
      perform({ type: "insert", block, after: shown.doc.blocks.at(-1)?.id ?? null });
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  useEffect(() => {
    if (newBlock) page.current?.querySelector(".block.new")?.scrollIntoView({ block: "nearest" });
  }, [newBlock]);

  const diagram = shown?.doc.blocks.find(
    (block): block is DiagramBlock => openDiagram !== undefined && block.id === openDiagram.id,
  );
  drawing.current = diagram !== undefined;

  const showsPage = shown !== undefined && !diagram;
  useEffect(() => {
    // Coming back from a drawing, or from another tab, which makes VS Code reload the page.
    const place = vscode.getState()?.place;
    if (showsPage && place) scrollToPlace(page.current!, place);
  }, [showsPage]);

  if (!shown) return null;
  const { doc, readOnly, revision } = shown;

  if (openDiagram && diagram) {
    const { id, before, isNew } = openDiagram;
    // Drawing goes into the file as it happens, like typing does, so that saving or
    // switching tabs never loses it. Cancel puts back what was there before.
    const done = () => {
      outbox.sendPending();
      setOpenDiagram(undefined);
    };
    const cancel = () => {
      outbox.sendPending();
      if (isNew) perform({ type: "delete", id });
      else perform({ type: "setDrawing", id, data: before });
      setOpenDiagram(undefined);
    };
    return (
      <div className="drawing">
        <header>
          {readOnly ? (
            <button type="button" className="primary" onClick={done}>
              Back to note
            </button>
          ) : (
            <>
              <button type="button" className="primary" onClick={done}>
                Done
              </button>
              <button type="button" onClick={cancel}>
                Cancel
              </button>
            </>
          )}
        </header>
        <main>
          <Suspense fallback={<p>Loading…</p>}>
            <DiagramEditor
              key={revision}
              scene={diagram.data}
              readOnly={readOnly}
              onChange={(take) =>
                outbox.queue(diagram.id, () => {
                  const scene = take();
                  if (!scene) return undefined;
                  const data = { ...diagram.data, ...scene };
                  const operation: Operation = { type: "setDrawing", id: diagram.id, data };
                  showChange(operation);
                  return operation;
                })
              }
            />
          </Suspense>
        </main>
      </div>
    );
  }

  return (
    <main className="page" ref={page}>
      {readOnly && (
        <p className="notice">
          This note was made with a newer version of Kurukkan Notes, so you can read it but not change it.
        </p>
      )}
      <input
        className="title"
        aria-label="Title"
        placeholder="Untitled"
        value={typeof doc.title === "string" ? doc.title : ""}
        readOnly={readOnly}
        onChange={(event) => type("title", { type: "setTitle", title: event.target.value })}
      />
      {!readOnly && doc.blocks.length > 0 && <AddBlock onAdd={(kind) => actions.add(kind, null)} />}
      {doc.blocks.map((block, index) => (
        <BlockView
          // Blocks in newer files may have no id.
          key={block?.id ?? index}
          block={block}
          readOnly={readOnly}
          isNew={block?.id !== undefined && block.id === newBlock}
          isEditing={block?.id !== undefined && block.id === editing}
          isFirst={index === 0}
          isLast={index === doc.blocks.length - 1}
          actions={actions}
        />
      ))}
      {!readOnly && (
        <AddBlock always onAdd={(kind) => actions.add(kind, doc.blocks.at(-1)?.id ?? null)} />
      )}
    </main>
  );
}
