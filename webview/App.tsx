import { Fragment, lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  type Block,
  type Devnote,
  type DiagramBlock,
  isValidBlock,
  type MarkdownBlock,
  type TextBlock as TextBlockData,
} from "../src/format";
import type { FromPage, ToPage } from "../src/messages";
import { applyOperation, type Operation } from "../src/operations";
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

type Shown = {
  doc: Devnote;
  readOnly: boolean;
  /** Goes up when the file changes outside this page. */
  revision: number;
};

export function App() {
  const [shown, setShown] = useState<Shown>();
  const [openDiagram, setOpenDiagram] = useState<string>();
  const [newBlock, setNewBlock] = useState<string>();
  const drawing = useRef(false);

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
      if (key !== "z" && key !== "y") return;
      // VS Code would also undo when it sees these keys, so they stop here.
      event.stopPropagation();
      // Excalidraw has its own undo, which has already run.
      if (drawing.current) return;
      event.preventDefault();
      vscode.postMessage({ type: key === "y" || event.shiftKey ? "redo" : "undo" });
    };
    // Shortcuts such as undo and close tab must not run ahead of the last typing.
    const onShortcut = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey) outbox.sendPending();
    };
    const onLeave = () => outbox.sendPending();
    const onScroll = () => vscode.setState({ scroll: window.scrollY });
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

  const loaded = shown !== undefined;
  useEffect(() => {
    // VS Code reloads the page when its tab is shown again.
    if (loaded) window.scrollTo(0, vscode.getState()?.scroll ?? 0);
  }, [loaded]);

  const diagram = shown?.doc.blocks.find(
    (block): block is DiagramBlock => openDiagram !== undefined && block.id === openDiagram,
  );
  drawing.current = diagram !== undefined;

  if (!shown) return null;
  const { doc, readOnly, revision } = shown;

  if (diagram) {
    return (
      <div className="drawing">
        <header>
          <button
            type="button"
            onClick={() => {
              outbox.sendPending();
              setOpenDiagram(undefined);
            }}
          >
            ← Back to note
          </button>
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
                  const operation: Operation = { type: "setScene", id: diagram.id, scene };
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

  const add = (kind: "text" | "diagram", after: string | null) => {
    const id = crypto.randomUUID();
    const block: Block =
      kind === "text"
        ? { id, type: "text", content: [""] }
        : { id, type: "diagram", engine: "excalidraw", data: {} };
    setNewBlock(id);
    perform({ type: "insert", block, after });
  };

  const body = (block: Block) => {
    if (isValidBlock(block)) {
      if (block.type === "text") {
        return (
          <TextBlock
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
        return <pre className="source">{(block as MarkdownBlock).content.join("\n")}</pre>;
      }
      if (block.type === "diagram" && block.engine === "excalidraw") {
        const { caption, data } = block as DiagramBlock;
        const shapes = Array.isArray(data.elements) ? data.elements.length : 0;
        return (
          <div className="card">
            <span>
              {caption || "Diagram"} ({shapes === 1 ? "1 shape" : `${shapes} shapes`})
            </span>
            <button type="button" onClick={() => setOpenDiagram(block.id)}>
              Open diagram
            </button>
          </div>
        );
      }
    }
    return <div className="card">This version of Devnote can't show this block. It is kept as it is.</div>;
  };

  return (
    <main className="page">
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
            <section className="block">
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
function AddBlock({ always, onAdd }: { always?: boolean; onAdd(kind: "text" | "diagram"): void }) {
  return (
    <div className={always ? "add always" : "add"}>
      <button type="button" onClick={() => onAdd("text")}>
        + Text
      </button>
      <button type="button" onClick={() => onAdd("diagram")}>
        + Diagram
      </button>
    </div>
  );
}
