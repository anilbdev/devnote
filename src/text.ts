/** The lines of a text block. */

/** Part of a line. Plain text is a string; formatted text is an object. */
export type Run =
  | string
  | {
      text: string;
      bold?: true;
      italic?: true;
      strike?: true;
      /** One of TEXT_COLORS. Any other name is kept, and shows as normal text. */
      color?: string;
      /** One of HIGHLIGHTS. Any other name is kept, and shows as normal text. */
      highlight?: string;
    };

/** Names rather than exact colours, so that each VS Code theme can have a shade that is easy to read. */
export const TEXT_COLORS = ["red", "orange", "green", "blue", "purple"] as const;
export const HIGHLIGHTS = ["yellow", "green", "blue", "pink"] as const;

/** A line that is a heading or a list item, or has formatting in it. */
export type FormattedLine = {
  /** From 1, the largest, to 3. A heading is never a list item. */
  heading?: number;
  list?: "bullet" | "ordered";
  /** How far a list item is indented. Left out when it is 0. */
  indent?: number;
  /** The number an ordered list starts with. Left out when it is 1. */
  start?: number;
  text: string | Run[];
};

export type Line = string | FormattedLine;

export const MAX_INDENT = 8;
export const MAX_HEADING = 3;

/** The lowest version of the format that has everything in these lines. */
export function versionOf(lines: Line[]): number {
  let version = 1;
  for (const line of lines) {
    if (typeof line === "string") continue;
    if (line.heading) return 3;
    if (Array.isArray(line.text) && line.text.some((run) => typeof run !== "string" && (run.color || run.highlight))) {
      return 3;
    }
    version = 2;
  }
  return version;
}

export function isValidLine(line: unknown): line is Line {
  if (typeof line === "string") return true;
  if (!isObject(line)) return false;
  const { heading, list, indent, start, text } = line;
  return (
    (heading === undefined || (isCount(heading) && heading >= 1 && heading <= MAX_HEADING && list === undefined)) &&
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
    [run.bold, run.italic, run.strike].every((mark) => mark === undefined || mark === true) &&
    [run.color, run.highlight].every((name) => name === undefined || (typeof name === "string" && name !== ""))
  );
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isObject(value: unknown): value is { [key: string]: unknown } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
