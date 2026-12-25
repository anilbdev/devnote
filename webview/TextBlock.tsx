import { useLayoutEffect, useRef } from "react";
import { minimalEdit } from "../src/format";

type Props = {
  content: string[];
  readOnly: boolean;
  autoFocus: boolean;
  onChange(content: string[]): void;
};

/** Plain text, shown exactly as typed. */
export function TextBlock({ content, readOnly, autoFocus, onChange }: Props) {
  const value = content.join("\n");
  const area = useRef<HTMLTextAreaElement>(null);
  /** What the text area held after the last key press. */
  const typed = useRef(value);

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
      aria-label="Text block"
      placeholder="Type here"
      spellCheck={false}
      rows={1}
      value={value}
      readOnly={readOnly}
      autoFocus={autoFocus}
      onChange={(event) => {
        typed.current = event.target.value;
        onChange(event.target.value.split("\n"));
      }}
    />
  );
}
