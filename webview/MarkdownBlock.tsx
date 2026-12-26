import { useEffect, useMemo, useRef, useState } from "react";
import { FormattedMarkdown, type Point } from "./FormattedMarkdown";
import { renderMarkdown } from "./renderMarkdown";
import { SourceText } from "./SourceText";
import { Bar } from "./Toolbar";

type Props = {
  content: string[];
  isView: boolean;
  editing: boolean;
  onEdit(): void;
  onDone(): void;
  onChange(content: string[]): void;
};

/** Shows markdown rendered. A click makes it editable, as it looks or as its source. */
export function MarkdownBlock({ content, isView, editing, onEdit, onDone, onChange }: Props) {
  const source = content.join("\n");
  const html = useMemo(() => (editing ? "" : renderMarkdown(source)), [editing, source]);

  const [showsSource, setShowsSource] = useState(false);
  const clicked = useRef<Point>(undefined);
  /** Where the cursor was, for coming back with Enter. */
  const cursor = useRef<number>(undefined);
  useEffect(() => {
    if (editing) return;
    setShowsSource(false);
    clicked.current = undefined;
  }, [editing]);

  if (editing) {
    const buttons = (
      <>
        <button
          type="button"
          aria-pressed={showsSource}
          title="Show the markdown itself"
          onClick={() => {
            clicked.current = undefined;
            cursor.current = 0;
            setShowsSource(!showsSource);
          }}
        >
          Source
        </button>
        <button type="button" title="Finish editing (Escape)" onClick={onDone}>
          Done
        </button>
      </>
    );
    if (!showsSource) {
      return (
        <FormattedMarkdown
          content={content}
          at={clicked.current}
          cursor={cursor.current}
          onDone={onDone}
          onClose={(last) => {
            cursor.current = last;
          }}
          onChange={onChange}
        >
          {buttons}
        </FormattedMarkdown>
      );
    }
    return (
      <>
        <Bar>
          <span className="group">{buttons}</span>
        </Bar>
        <SourceText content={content} onDone={onDone} onChange={onChange} />
      </>
    );
  }

  const canEdit = !isView;
  return (
    <div
      className={canEdit ? "markdown editable" : "markdown"}
      role="group"
      aria-label={canEdit ? "Markdown block. Press Enter to edit" : "Markdown block"}
      tabIndex={0}
      onClick={(event) => {
        // Following a link or selecting text to copy is not a request to edit.
        const onLink = (event.target as Element).closest("a");
        if (canEdit && !onLink && getSelection()?.isCollapsed !== false) {
          clicked.current = { left: event.clientX, top: event.clientY };
          onEdit();
        }
      }}
      onKeyDown={(event) => {
        if (canEdit && event.key === "Enter" && event.target === event.currentTarget) {
          event.preventDefault();
          onEdit();
        }
      }}
    >
      {html === "" ? (
        <p className="empty">Empty markdown block</p>
      ) : (
        <div dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </div>
  );
}
