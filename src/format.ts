/** The .kkn file format, versions 1 to 3. No VS Code or browser dependencies. */

import { isValidLine, type Line } from "./text";

/** Version 2 added formatted lines in text blocks, and version 3 headings and colours in them. */
export const FORMAT_VERSION = 3;

/** Fields this version does not know about are kept as they are. */
type Extra = { [key: string]: unknown };

export type TextBlock = Extra & { id: string; type: "text"; content: Line[] };
export type MarkdownBlock = Extra & { id: string; type: "markdown"; content: string[] };
export type DiagramBlock = Extra & {
  id: string;
  type: "diagram";
  engine: string;
  caption?: string;
  data: Extra;
};
export type UnknownBlock = Extra & { id: string; type: string };
export type Block = TextBlock | MarkdownBlock | DiagramBlock | UnknownBlock;

export type Note = Extra & {
  /** "devnote" is the first name of the format. Files that have it keep it. */
  type: "kurukkan-notes" | "devnote";
  version: number;
  title?: string;
  blocks: Block[];
};

export type ParseResult =
  | { status: "ok"; doc: Note }
  /** Written by a newer version of the format: show it, never write it. */
  | { status: "newer"; version: number; doc: Note }
  /** Not a readable note: never write it. */
  | { status: "invalid"; error: string };

export function createNote(): Note {
  // The lowest version that covers what is in the note, so that older apps can open it.
  return { type: "kurukkan-notes", version: 1, blocks: [] };
}

/** Whether a block follows the rules of this version. Blocks in newer files may not. */
export function isValidBlock(block: unknown): block is Block {
  return checkBlock(block, new Set()) === undefined;
}

/** Reads a file. An empty file counts as a new, empty note. */
export function parseNote(source: string): ParseResult {
  const text = source.replace(/^\uFEFF/, "");
  if (text.trim() === "") return { status: "ok", doc: createNote() };

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { status: "invalid", error: `This file is not valid JSON. ${(error as Error).message}` };
  }

  if (!isObject(value) || (value.type !== "kurukkan-notes" && value.type !== "devnote")) {
    return invalid('"type" must be "kurukkan-notes".');
  }
  const { version } = value;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return invalid('"version" must be a whole number, 1 or higher.');
  }
  if (!Array.isArray(value.blocks)) return invalid('"blocks" must be a list.');

  // A newer version may have changed the rules for blocks, so they are not checked.
  if (version > FORMAT_VERSION) return { status: "newer", version, doc: value as Note };

  if (value.title !== undefined && typeof value.title !== "string") {
    return invalid('"title" must be text.');
  }
  const ids = new Set<string>();
  for (const [index, block] of value.blocks.entries()) {
    const problem = checkBlock(block, ids);
    if (problem) return invalid(`Block ${index + 1}: ${problem}`);
  }
  return { status: "ok", doc: value as Note };
}

/**
 * Writes a note as two-space JSON. Pass the text being replaced so that its
 * line endings and final newline are kept.
 */
export function serializeNote(doc: Note, previous = ""): string {
  const json = JSON.stringify(doc, null, 2);
  const eol = previous.includes("\r\n") ? "\r\n" : "\n";
  const endsWithNewline = previous.trim() === "" || previous.endsWith("\n");
  return json.replaceAll("\n", eol) + (endsWithNewline ? eol : "");
}

/** The smallest single replacement that turns `before` into `after`. */
export function minimalEdit(before: string, after: string) {
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) start++;
  let tail = 0;
  while (
    tail < shortest - start &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail++;
  }
  // Editors count \r\n as one line break, so an edit must not split the pair.
  const splits = (text: string, at: number) => text[at - 1] === "\r" && text[at] === "\n";
  if (splits(before, start) || splits(after, start)) start--;
  if (tail > 0 && (splits(before, before.length - tail) || splits(after, after.length - tail))) {
    tail--;
  }
  return { start, end: before.length - tail, text: after.slice(start, after.length - tail) };
}

function checkBlock(block: unknown, ids: Set<string>): string | undefined {
  if (!isObject(block)) return "must be an object.";
  if (typeof block.id !== "string" || block.id === "") return '"id" must be non-empty text.';
  if (ids.has(block.id)) return `the id "${block.id}" is used twice.`;
  ids.add(block.id);
  if (typeof block.type !== "string") return '"type" must be text.';

  if (block.type === "text" || block.type === "markdown") {
    const { content } = block;
    const isLine = block.type === "text" ? isValidLine : (line: unknown) => typeof line === "string";
    if (!Array.isArray(content) || !content.every(isLine)) {
      return '"content" must be a list of lines.';
    }
  }
  if (block.type === "diagram") {
    if (typeof block.engine !== "string") return '"engine" must be text.';
    if (!isObject(block.data)) return '"data" must be an object.';
    if (block.caption !== undefined && typeof block.caption !== "string") {
      return '"caption" must be text.';
    }
  }
  return undefined;
}

function invalid(detail: string): ParseResult {
  return { status: "invalid", error: `This is not a valid note. ${detail}` };
}

function isObject(value: unknown): value is Extra {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
