/** The lines of a text block. */

/** Part of a line. Plain text is a string; formatted text is an object. */
export type Run = string | { text: string; bold?: true; italic?: true; strike?: true };

/** A line that is a list item or has formatting in it. */
export type FormattedLine = {
  list?: "bullet" | "ordered";
  /** How far a list item is indented. Left out when it is 0. */
  indent?: number;
  /** The number an ordered list starts with. Left out when it is 1. */
  start?: number;
  text: string | Run[];
};

export type Line = string | FormattedLine;

export const MAX_INDENT = 8;

export function isValidLine(line: unknown): line is Line {
  if (typeof line === "string") return true;
  if (!isObject(line)) return false;
  const { list, indent, start, text } = line;
  return (
    (list === undefined || list === "bullet" || list === "ordered") &&
    (indent === undefined || isCount(indent)) &&
    (start === undefined || isCount(start)) &&
    (typeof text === "string" || (Array.isArray(text) && text.every(isValidRun)))
  );
}

function isValidRun(run: unknown) {
  if (typeof run === "string") return true;
  return (
    isObject(run) &&
    typeof run.text === "string" &&
    [run.bold, run.italic, run.strike].every((mark) => mark === undefined || mark === true)
  );
}

function isCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isObject(value: unknown): value is { [key: string]: unknown } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
