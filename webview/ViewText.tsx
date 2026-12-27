import { type CSSProperties, type ReactNode, useMemo } from "react";
import type { Line } from "../src/text";
import { lineNumbers, linesToDoc } from "./richText";

const TAGS = { bold: "strong", italic: "em", strike: "s", color: "span", highlight: "mark" } as const;

/** A text block for reading: plain page content, without an editor behind it. */
export function ViewText({ content }: { content: Line[] }) {
  const lines = useMemo(() => {
    const doc = linesToDoc(content);
    const numbers = lineNumbers(doc);
    return doc.children.map((line, index) => {
      const { list, indent, heading } = line.attrs;
      const parts = line.children.map((part, key) =>
        part.marks.reduce<ReactNode>((inside, mark) => {
          const kind = mark.type.name as keyof typeof TAGS;
          const Tag = TAGS[kind];
          return (
            <Tag key={key} {...(mark.attrs.name && { [`data-${kind}`]: mark.attrs.name })}>
              {inside}
            </Tag>
          );
        }, part.text),
      );
      // Real text rather than a style, so that it is there when the text is copied.
      const marker = list && <span className="marker">{list === "ordered" ? `${numbers[index]}. ` : "• "}</span>;
      return (
        <div
          key={index}
          className={list ? "item" : undefined}
          style={list ? ({ "--indent": indent } as CSSProperties) : undefined}
          {...(heading > 0 && { "data-heading": heading, role: "heading", "aria-level": heading })}
        >
          {marker}
          {parts.length > 0 ? parts : <br />}
        </div>
      );
    });
  }, [content]);
  return <div className="text">{lines}</div>;
}
