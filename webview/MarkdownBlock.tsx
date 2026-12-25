import { useMemo } from "react";
import { renderMarkdown } from "./renderMarkdown";
import { SourceText } from "./SourceText";

type Props = {
  content: string[];
  readOnly: boolean;
  editing: boolean;
  onEdit(): void;
  onDone(): void;
  onChange(content: string[]): void;
};

/** Shows markdown rendered. A click shows its source for editing. */
export function MarkdownBlock({ content, readOnly, editing, onEdit, onDone, onChange }: Props) {
  const source = content.join("\n");
  const html = useMemo(() => (editing ? "" : renderMarkdown(source)), [editing, source]);

  if (editing) {
    return (
      <>
        <div className="mode">
          <button type="button" onClick={onDone}>
            Preview
          </button>
        </div>
        <SourceText content={content} readOnly={readOnly} onDone={onDone} onChange={onChange} />
      </>
    );
  }

  const canEdit = !readOnly;
  return (
    <div
      className={canEdit ? "markdown editable" : "markdown"}
      role="group"
      aria-label={canEdit ? "Markdown block. Press Enter to edit" : "Markdown block"}
      tabIndex={0}
      onClick={(event) => {
        // Following a link or selecting text to copy is not a request to edit.
        const onLink = (event.target as Element).closest("a");
        if (canEdit && !onLink && getSelection()?.isCollapsed !== false) onEdit();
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
