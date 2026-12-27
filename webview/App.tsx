import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Block, DiagramBlock, Note } from "../src/format";
import { keepUnchanged } from "../src/keepUnchanged";
import type { ToPage } from "../src/messages";
import { applyOperation, type Operation, type Scene } from "../src/operations";
import { type Actions, AddBlock, BlockView } from "./BlockView";
import { onBlockKey, selectSlot, slotOf } from "./blockKeys";
import { handleCopyButtons } from "./copyCode";
import { ModeSwitch } from "./ModeSwitch";
import { drawSelected } from "./near";
import { Outbox } from "./outbox";
import { currentPlace, keepPlace, scrollToPlace } from "./scrollPlace";
import { showTheme } from "./theme";
import { pageState, remember, vscode } from "./vscode";

// Loaded only when a diagram is opened, so that notes open quickly.
const DiagramEditor = lazy(() => import("./DiagramEditor"));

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
  /** The markdown block being edited, or the text block where Enter started typing. */
  const [editing, setEditing] = useState<string>();
  const [wantsView, setWantsView] = useState(() => pageState().isView ?? false);
  const drawing = useRef(false);
  /** The diagram that was open last, to select its block when the page comes back. */
  const lastDiagram = useRef<string>(undefined);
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
      // Closing an editor changes the height of the page. During a click that would move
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

  // Notes from a newer version can only be read.
  const isView = wantsView || shown?.readOnly === true;
  const viewing = useRef(isView);
  viewing.current = isView;

  const showMode = (next: boolean) => {
    // The switch is not there while drawing.
    if (drawing.current || next === viewing.current) return;
    outbox.sendPending();
    // The editor goes away. Its block stays selected.
    selectSlot(slotOf(document.activeElement));
    remember({ isView: next });
    const change = () =>
      flushSync(() => {
        setWantsView(next);
        setEditing(undefined);
        setNewBlock(undefined);
      });
    // Blocks have other heights in the other mode.
    if (window.scrollY === 0) change();
    else keepPlace(change);
  };

  useEffect(() => {
    const onMessage = ({ data }: MessageEvent<ToPage>) => {
      if (data.type === "flush") {
        const operations = outbox.take();
        vscode.postMessage({ type: "flushed", request: data.request, operations });
      } else if (data.type === "toggleView") {
        showMode(!viewing.current);
      } else if (data.type === "theme") {
        showTheme(data.theme);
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
    /** Enter on a selected block. */
    const start = (slot: HTMLElement) => {
      const diagram = slot.querySelector<HTMLElement>("button.preview");
      if (diagram) diagram.click();
      else if (viewing.current || !slot.dataset.id || slot.querySelector(".card")) return false;
      else actions.edit(slot.dataset.id);
      return true;
    };
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        if (drawing.current || !onBlockKey(event, start)) return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // Shortcuts such as undo and close tab must not run ahead of the last typing.
      outbox.sendPending();
      const key = event.key.toLowerCase();
      if (key === "v" && event.shiftKey && !drawing.current) {
        // VS Code switches between View and Edit. The browser would also paste.
        event.preventDefault();
        return;
      }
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
      if (viewing.current) return;
      vscode.postMessage({ type: key === "y" || event.shiftKey ? "redo" : "undo" });
    };
    const onLeave = () => outbox.sendPending();
    const onScroll = () => {
      if (!drawing.current && page.current) remember({ place: currentPlace(page.current) });
    };
    const onCopy = () => {
      if (!viewing.current) return;
      drawSelected();
      // The browser copies text with the colours it has now. Other apps show it on white.
      document.body.dataset.copying = "";
      setTimeout(() => delete document.body.dataset.copying);
    };
    window.addEventListener("message", onMessage);
    document.addEventListener("keydown", onKey);
    window.addEventListener("blur", onLeave);
    window.addEventListener("scrollend", onScroll);
    document.addEventListener("copy", onCopy);
    vscode.postMessage({ type: "ready" });
    return () => {
      window.removeEventListener("message", onMessage);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onLeave);
      window.removeEventListener("scrollend", onScroll);
      document.removeEventListener("copy", onCopy);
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

  // Through VS Code, because the browser only copies while the page has the focus.
  useEffect(() => handleCopyButtons((text) => vscode.postMessage({ type: "copy", text })), []);

  // Pasting outside a text field adds the whole text as one markdown block.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (!shown || isView || drawing.current) return;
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
    (block): block is DiagramBlock => !shown.readOnly && block.id === openDiagram?.id,
  );
  drawing.current = diagram !== undefined;
  if (diagram) lastDiagram.current = diagram.id;

  const showsPage = shown !== undefined && !diagram;
  useEffect(() => {
    // Coming back from a drawing, or from another tab, which makes VS Code reload the page.
    const place = pageState().place;
    if (showsPage && place) scrollToPlace(page.current!, place);
    if (showsPage && lastDiagram.current) {
      selectSlot(page.current!.querySelector<HTMLElement>(`.slot[data-id="${CSS.escape(lastDiagram.current)}"]`));
      lastDiagram.current = undefined;
    }
  }, [showsPage]);

  if (!shown) return null;
  const { doc, readOnly, revision } = shown;
  const title = typeof doc.title === "string" ? doc.title : "";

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
          <button type="button" className="primary" onClick={done}>
            Done
          </button>
          <button type="button" onClick={cancel}>
            Cancel
          </button>
        </header>
        <main>
          <Suspense fallback={<p>Loading…</p>}>
            <DiagramEditor
              key={revision}
              scene={diagram.data}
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
    <main className={isView ? "page view" : "page"} ref={page}>
      <ModeSwitch isView={isView} canEdit={!readOnly} onChange={showMode} />
      {readOnly && (
        <p className="notice">
          This note was made with a newer version of Kurukkan Notes, so you can read it but not change it.
        </p>
      )}
      {isView ? (
        title && <h1 className="title">{title}</h1>
      ) : (
        <input
          className="title"
          aria-label="Title"
          placeholder="Untitled"
          value={title}
          onChange={(event) => type("title", { type: "setTitle", title: event.target.value })}
        />
      )}
      {!isView && doc.blocks.length > 0 && <AddBlock onAdd={(kind) => actions.add(kind, null)} />}
      {doc.blocks.map((block, index) => (
        <BlockView
          // Blocks in newer files may have no id.
          key={block?.id ?? index}
          block={block}
          isView={isView}
          isNew={block?.id !== undefined && block.id === newBlock}
          isEditing={block?.id !== undefined && block.id === editing}
          isFirst={index === 0}
          isLast={index === doc.blocks.length - 1}
          actions={actions}
        />
      ))}
      {!isView && (
        <AddBlock always onAdd={(kind) => actions.add(kind, doc.blocks.at(-1)?.id ?? null)} />
      )}
    </main>
  );
}
