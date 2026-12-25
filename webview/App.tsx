import { Fragment, lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  type Block,
  type Devnote,
  type DiagramBlock as DiagramBlockData,
  isValidBlock,
  type MarkdownBlock as MarkdownBlockData,
  type TextBlock as TextBlockData,
} from "../src/format";
import type { FromPage, ToPage } from "../src/messages";
import { applyOperation, type Operation, type Scene } from "../src/operations";
import { DiagramBlock } from "./DiagramBlock";
import { MarkdownBlock } from "./MarkdownBlock";
import { Outbox } from "./outbox";
import { TextBlock } from "./TextBlock";

// Loaded only when a diagram is opened, so that notes open quickly.
const DiagramEditor = lazy(() => import("./DiagramEditor"));

declare function acquireVsCodeApi(): {
  postMessage(message: FromPage): void;
  getState(): { scroll: number } | undefined;
  setState(state: { scroll: number }): void;
};

const vscode = acquireVsCodeApi();
const outbox = new Outbox((operations) => vscode.postMessage({ type: "edit", operations }));

type Kind = "text" | "markdown" | "diagram";

type Shown = {
  doc: Devnote;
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

  const showChange = (operation: Operation) =>
    setShown((last) => last && { ...last, doc: applyOperation(last.doc, operation) });

  /** For single actions, such as adding a block. */
  const perform = (operation: Operation) => {
    showChange(operation);
    outbox.send(operation);
  };

  /** For typing, which is sent after a short pause. */
  const type = (target: string, operation: Operation) => {
    showChange(operation);
    outbox.queue(target, () => operation);
  };

  useEffect(() => {
    const onMessage = ({ data }: MessageEvent<ToPage>) => {
      if (data.type === "flush") {
        const operations = outbox.take();
        vscode.postMessage({ type: "flushed", request: data.request, operations });
      } else {
        outbox.clear();
        const { doc, readOnly } = data;
        setShown((last) => ({ doc, readOnly, revision: (last?.revision ?? 0) + 1 }));
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      const key = event.key.toLowerCase();
      const isUndo = key === "z" || key === "y";
      // VS Code acts on every key that gets past this page. Excalidraw has its own undo
      // and shortcuts, which have already run, so VS Code must not act on those too.
      if (drawing.current) {
        if (isUndo || event.defaultPrevented) event.stopPropagation();
        return;
      }
      if (!isUndo) return;
      event.stopPropagation();
      event.preventDefault();
      vscode.postMessage({ type: key === "y" || event.shiftKey ? "redo" : "undo" });
    };
    // Shortcuts such as undo and close tab must not run ahead of the last typing.
    const onShortcut = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey) outbox.sendPending();
    };
    const onLeave = () => outbox.sendPending();
    const onScroll = () => {
      if (!drawing.current) vscode.setState({ scroll: window.scrollY });
    };
    window.addEventListener("message", onMessage);
    document.addEventListener("keydown", onKey);
    document.addEventListener("keydown", onShortcut, true);
    window.addEventListener("blur", onLeave);
    window.addEventListener("scrollend", onScroll);
    vscode.postMessage({ type: "ready" });
    return () => {
      window.removeEventListener("message", onMessage);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("keydown", onShortcut, true);
      window.removeEventListener("blur", onLeave);
      window.removeEventListener("scrollend", onScroll);
    };
  }, []);

  // Closing a source changes the height of the page. During a click that would move
  // the thing being clicked away from the pointer, so it waits for the click to end.
  const stopEditing = (id: string) => {
    const close = () => setEditing((last) => (last === id ? undefined : last));
    if (pointerDown.current) window.addEventListener("pointerup", () => setTimeout(close), { once: true });
    else close();
  };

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
      if ((event.target as Element).closest?.("textarea, input")) return;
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

  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    if (newBlock) page.current?.querySelector(".block.new")?.scrollIntoView({ block: "nearest" });
  }, [newBlock]);

  const diagram = shown?.doc.blocks.find(
    (block): block is DiagramBlockData => openDiagram !== undefined && block.id === openDiagram.id,
  );
  drawing.current = diagram !== undefined;

  const showsPage = shown !== undefined && !diagram;
  useEffect(() => {
    // Coming back from a drawing, or from another tab, which makes VS Code reload the page.
    if (showsPage) window.scrollTo(0, vscode.getState()?.scroll ?? 0);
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

  const add = (kind: Kind, after: string | null) => {
    const id = crypto.randomUUID();
    const block: Block =
      kind === "diagram"
        ? { id, type: kind, engine: "excalidraw", data: {} }
        : { id, type: kind, content: [""] };
    setNewBlock(id);
    if (kind === "markdown") setEditing(id);
    if (kind === "diagram") setOpenDiagram({ id, before: {}, isNew: true });
    perform({ type: "insert", block, after });
  };

  const body = (block: Block) => {
    if (isValidBlock(block)) {
      if (block.type === "text") {
        return (
          <TextBlock
            label="Text block"
            placeholder="Type here"
            content={(block as TextBlockData).content}
            readOnly={readOnly}
            autoFocus={block.id === newBlock}
            onChange={(content) =>
              type(block.id, { type: "setContent", id: block.id, content })
            }
          />
        );
      }
      if (block.type === "markdown") {
        return (
          <MarkdownBlock
            content={(block as MarkdownBlockData).content}
            readOnly={readOnly}
            editing={block.id === editing}
            onEdit={() => setEditing(block.id)}
            onDone={() => setEditing(undefined)}
            onChange={(content) =>
              type(block.id, { type: "setContent", id: block.id, content })
            }
          />
        );
      }
      if (block.type === "diagram" && block.engine === "excalidraw") {
        const diagramBlock = block as DiagramBlockData;
        return (
          <DiagramBlock
            block={diagramBlock}
            readOnly={readOnly}
            onOpen={() => setOpenDiagram({ id: block.id, before: diagramBlock.data, isNew: false })}
            onCaption={(caption) =>
              type(`${block.id} caption`, { type: "setCaption", id: block.id, caption })
            }
          />
        );
      }
    }
    return <div className="card">This version of Devnote can't show this block. It is kept as it is.</div>;
  };

  return (
    <main className="page" ref={page}>
      {readOnly && (
        <p className="notice">
          This note was made with a newer version of Devnote, so you can read it but not change it.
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
      {!readOnly && doc.blocks.length > 0 && <AddBlock onAdd={(kind) => add(kind, null)} />}
      {doc.blocks.map((block, index) => {
        const last = index === doc.blocks.length - 1;
        return (
          // Blocks in newer files may have no id.
          <Fragment key={block?.id ?? index}>
            <section
              className={block?.id !== undefined && block.id === newBlock ? "block new" : "block"}
              onBlur={(event) => {
                // Still in this block, or the whole window lost focus: keep the source open.
                if (event.currentTarget.contains(event.relatedTarget)) return;
                if (event.target === document.activeElement) return;
                stopEditing(block.id);
              }}
            >
              {body(block)}
              {!readOnly && (
                <div className="tools">
                  <button
                    type="button"
                    aria-label="Move up"
                    title="Move up"
                    disabled={index === 0}
                    onClick={() => perform({ type: "move", id: block.id, by: -1 })}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label="Move down"
                    title="Move down"
                    disabled={last}
                    onClick={() => perform({ type: "move", id: block.id, by: 1 })}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    aria-label="Delete"
                    title="Delete"
                    onClick={() => perform({ type: "delete", id: block.id })}
                  >
                    ✕
                  </button>
                </div>
              )}
            </section>
            {!readOnly && !last && <AddBlock onAdd={(kind) => add(kind, block.id)} />}
          </Fragment>
        );
      })}
      {!readOnly && (
        <AddBlock always onAdd={(kind) => add(kind, doc.blocks.at(-1)?.id ?? null)} />
      )}
    </main>
  );
}

/** Between blocks it appears on hover. At the end of the page it always shows. */
function AddBlock({ always, onAdd }: { always?: boolean; onAdd(kind: Kind): void }) {
  return (
    <div className={always ? "add always" : "add"}>
      <button type="button" onClick={() => onAdd("text")}>
        + Text
      </button>
      <button type="button" onClick={() => onAdd("markdown")}>
        + Markdown
      </button>
      <button type="button" onClick={() => onAdd("diagram")}>
        + Diagram
      </button>
    </div>
  );
}
