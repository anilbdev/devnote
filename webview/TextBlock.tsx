import { useLayoutEffect, useRef } from "react";
import { minimalEdit } from "../src/format";

type Props = {
  label: string;
  placeholder: string;
  content: string[];
  readOnly: boolean;
  autoFocus: boolean;
  onEscape?(): void;
  onChange(content: string[]): void;
};

/** Plain text, shown exactly as typed. */
export function TextBlock(props: Props) {
  const { label, placeholder, content, readOnly, autoFocus, onEscape, onChange } = props;
  const value = content.join("\n");
  const area = useRef<HTMLTextAreaElement>(null);
  /** What the text area held after the last key press. */
  const typed = useRef(value);

  useLayoutEffect(() => {
    if (!autoFocus) return;
    // Focusing would scroll to the cursor, away from the spot that was clicked.
    area.current?.focus({ preventScroll: true });
    area.current?.scrollIntoView({ block: "nearest" });
  }, [autoFocus]);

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
      aria-label={label}
      placeholder={placeholder}
      spellCheck={false}
      rows={1}
      value={value}
      readOnly={readOnly}
      onKeyDown={(event) => {
        if (event.key === "Escape") onEscape?.();
      }}
      onChange={(event) => {
        typed.current = event.target.value;
        onChange(event.target.value.split("\n"));
      }}
    />
  );
}
