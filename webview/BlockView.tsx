import { memo, useLayoutEffect, useRef, useState } from "react";
import {
  type Block,
  type DiagramBlock as DiagramBlockData,
  isValidBlock,
  type MarkdownBlock as MarkdownBlockData,
  type TextBlock as TextBlockData,
} from "../src/format";
import type { Operation, Scene } from "../src/operations";
import { selectSlot } from "./blockKeys";
import { DiagramBlock } from "./DiagramBlock";
import { MarkdownBlock } from "./MarkdownBlock";
import { watchNear } from "./near";
import { TextBlock } from "./TextBlock";
import { ViewText } from "./ViewText";

export type Kind = "text" | "markdown" | "diagram";

/** What a block can ask the page to do. */
export type Actions = {
  add(kind: Kind, after: string | null): void;
  /** For single actions, such as moving a block. */
  perform(operation: Operation): void;
  /** For typing, which is sent after a short pause. */
  type(target: string, operation: Operation): void;
  /** Starts typing in a text or markdown block. */
  edit(id: string): void;
  stopEditing(id: string): void;
  /** Stops once a click that is under way has ended. */
  stopEditingAfterClick(id: string): void;
  openDiagram(id: string, before: Scene): void;
};

type Props = {
  block: Block;
  isView: boolean;
  isNew: boolean;
  isEditing: boolean;
  isFirst: boolean;
  isLast: boolean;
  /** Must stay the same object, or every block is redrawn on every key. */
  actions: Actions;
};

/** One block with its buttons. Far from the window it is only an empty space of the same height. */
export const BlockView = memo(function BlockView(props: Props) {
  const { block, isView, isNew, isEditing, isFirst, isLast, actions } = props;
  const slot = useRef<HTMLDivElement>(null);
  const height = useRef<number>(undefined);
  const [isNear, setNear] = useState(isNew);
  /** Only a block that was just added takes the cursor, not one that is scrolled back to. */
  const takesFocus = useRef(isNew);

  useLayoutEffect(() => {
    const element = slot.current!;
    return watchNear(element, (near) => {
      if (!near) {
        if (isInUse(element)) return;
        height.current = element.offsetHeight;
        takesFocus.current = false;
      }
      setNear(near);
    });
  }, []);

  // Blocks in newer files may have no id.
  const id = block?.id;
  if (!isNear && !isEditing) {
    height.current ??= guessHeight(block);
    return <div className="slot" ref={slot} tabIndex={-1} data-id={id} style={{ height: height.current }} />;
  }

  const done = () => {
    // The block stays selected, so that the arrow keys go on from here.
    selectSlot(slot.current);
    actions.stopEditing(id);
  };
  return (
    <div className="slot" ref={slot} tabIndex={-1} data-id={id}>
      <section
        className={isNew ? "block new" : "block"}
        onBlur={(event) => {
          // Still in this block, or the whole window lost focus: keep the source open.
          if (event.currentTarget.contains(event.relatedTarget)) return;
          if (event.target === document.activeElement) return;
          actions.stopEditingAfterClick(id);
        }}
      >
        <Body {...props} takesFocus={takesFocus.current} onDone={done} />
        {!isView && (
          <div className="tools">
            <button
              type="button"
              aria-label="Move up"
              title="Move up"
              disabled={isFirst}
              onClick={() => actions.perform({ type: "move", id, by: -1 })}
            >
              ↑
            </button>
            <button
              type="button"
              aria-label="Move down"
              title="Move down"
              disabled={isLast}
              onClick={() => actions.perform({ type: "move", id, by: 1 })}
            >
              ↓
            </button>
            <button
              type="button"
              aria-label="Delete"
              title="Delete"
              onClick={() => actions.perform({ type: "delete", id })}
            >
              ✕
            </button>
          </div>
        )}
      </section>
      {!isView && !isLast && <AddBlock onAdd={(kind) => actions.add(kind, id)} />}
    </div>
  );
});

type BodyProps = Props & { takesFocus: boolean; onDone(): void };

function Body({ block, isView, isEditing, actions, takesFocus, onDone }: BodyProps) {
  if (isValidBlock(block)) {
    const { id } = block;
    if (block.type === "text") {
      const { content } = block as TextBlockData;
      if (isView) return <ViewText content={content} />;
      return (
        <TextBlock
          content={content}
          autoFocus={takesFocus}
          isEditing={isEditing}
          onDone={onDone}
          onChange={(content) => actions.type(id, { type: "setContent", id, content })}
        />
      );
    }
    if (block.type === "markdown") {
      return (
        <MarkdownBlock
          content={(block as MarkdownBlockData).content}
          isView={isView}
          editing={isEditing}
          onEdit={() => actions.edit(id)}
          onDone={onDone}
          onChange={(content) => actions.type(id, { type: "setContent", id, content })}
        />
      );
    }
    if (block.type === "diagram" && block.engine === "excalidraw") {
      const diagram = block as DiagramBlockData;
      return (
        <DiagramBlock
          block={diagram}
          isView={isView}
          onOpen={() => actions.openDiagram(id, diagram.data)}
          onCaption={(caption) => actions.type(`${id} caption`, { type: "setCaption", id, caption })}
        />
      );
    }
  }
  return <div className="card">This version of Kurukkan Notes can't show this block. It is kept as it is.</div>;
}

/** Between blocks it appears on hover. At the end of the page it always shows. */
export function AddBlock({ always, onAdd }: { always?: boolean; onAdd(kind: Kind): void }) {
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

/** Whether removing the block from the page would lose the cursor or part of a selection. */
function isInUse(element: Element) {
  if (element.contains(document.activeElement)) return true;
  const selection = getSelection();
  return selection !== null && !selection.isCollapsed && selection.containsNode(element, true);
}

/** Used until the block has been on screen once. */
function guessHeight(block: Block): number {
  const content = block?.content;
  if (!Array.isArray(content)) return 400;
  const rows = content.reduce(
    (total: number, line) => total + Math.max(1, Math.ceil(JSON.stringify(line).length / 100)),
    0,
  );
  return 52 + rows * 21;
}
