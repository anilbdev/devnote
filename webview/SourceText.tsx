import { useLayoutEffect, useRef } from "react";
import { minimalEdit } from "../src/format";

type Props = {
  content: string[];
  readOnly: boolean;
  /** Called when the user is finished: on Escape, or after filling an empty block by pasting. */
  onDone(): void;
  onChange(content: string[]): void;
};

/** The source of a markdown block. */
export function SourceText(props: Props) {
  const { content, readOnly, onDone, onChange } = props;
  const value = content.join("\n");
  const area = useRef<HTMLTextAreaElement>(null);
  /** What the text area held after the last key press. */
  const typed = useRef(value);

  useLayoutEffect(() => {
    // Focusing would scroll to the cursor, away from the spot that was clicked.
    area.current?.focus({ preventScroll: true });
    area.current?.scrollIntoView({ block: "nearest" });
  }, []);

  useLayoutEffect(() => {
    // Undo changes the text from outside, which would leave the cursor at the end.
    if (value !== typed.current && document.activeElement === area.current) {
      const { start, text } = minimalEdit(typed.current, value);
      area.current?.setSelectionRange(start + text.length, start + text.length);
    }
    typed.current = value;
  }, [value]);

  return (
    <textarea
      ref={area}
      className="text"
      aria-label="Markdown source"
      placeholder="Type or paste markdown here"
      spellCheck={false}
      rows={1}
      value={value}
      readOnly={readOnly}
      onKeyDown={(event) => {
        if (event.key === "Escape") onDone();
      }}
      onChange={(event) => {
        typed.current = event.target.value;
        onChange(event.target.value.split("\n"));
        const { inputType } = event.nativeEvent as InputEvent;
        if (inputType === "insertFromPaste" && value.trim() === "") onDone();
      }}
    />
  );
}
