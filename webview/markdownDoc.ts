/**
 * Markdown as a document that can be edited formatted, and back. The file keeps markdown.
 * Every top-level part remembers the source it came from, and that source is written again
 * unless the part was edited. So an edit changes only the lines it touches.
 */
import MarkdownIt, { type Token } from "markdown-it";
import {
  defaultMarkdownParser,
  defaultMarkdownSerializer,
  MarkdownParser,
  MarkdownSerializer,
  type MarkdownSerializerState,
  schema as commonmark,
} from "prosemirror-markdown";
import { type DOMOutputSpec, type Node, Schema } from "prosemirror-model";
import { tableNodes } from "prosemirror-tables";
import { isBareCode } from "./highlight";
import { MARKDOWN_OPTIONS, unwrap } from "./renderMarkdown";

const base = commonmark.spec.nodes;
const tables = tableNodes({
  tableGroup: "block",
  // Markdown has room for one line of text in a cell.
  cellContent: "inline*",
  cellAttributes: {
    align: {
      default: null,
      getFromDOM: (cell) => /^(left|right|center)$/.exec(cell.style.textAlign)?.[0] ?? null,
      setDOMAttr: (align, attrs) => {
        if (align) attrs.style = `text-align: ${align}`;
      },
    },
  },
});

/** Markdown has no merged cells, so cells pasted from elsewhere become single ones. */
function singleCell(tag: "td" | "th") {
  const spec = tables[tag === "td" ? "table_cell" : "table_header"];
  const [rule] = spec.parseDOM!;
  const getAttrs = (cell: HTMLElement) => ({
    ...(rule as { getAttrs(cell: HTMLElement): object }).getAttrs(cell),
    colspan: 1,
    rowspan: 1,
    colwidth: null,
  });
  return { ...spec, parseDOM: [{ tag, getAttrs }] };
}

export const schema = new Schema({
  nodes: base
    .update("doc", { content: "(block | source)+" })
    .update("bullet_list", { ...base.get("bullet_list")!, attrs: { tight: { default: true } } })
    .update("ordered_list", {
      ...base.get("ordered_list")!,
      attrs: { order: { default: 1 }, tight: { default: true } },
    })
    .update("horizontal_rule", { ...base.get("horizontal_rule")!, toDOM: (): DOMOutputSpec => ["hr"] })
    // Lines stay lines when a code block becomes text, or text becomes code.
    .update("hard_break", { ...base.get("hard_break")!, linebreakReplacement: true })
    .update("image", {
      ...base.get("image")!,
      // As in the preview, a picture on a website shows as its name, because notes load nothing.
      toDOM: ({ attrs }): DOMOutputSpec =>
        attrs.src.startsWith("data:")
          ? ["img", attrs]
          : ["span", { class: "far-image", title: attrs.src }, attrs.alt || "Image"],
    })
    .append({
      table: tables.table,
      table_row: tables.table_row,
      table_cell: singleCell("td"),
      table_header: singleCell("th"),
      /** Markdown that could not be written back the same, so its source is edited instead. */
      source: {
        content: "text*",
        marks: "",
        code: true,
        defining: true,
        isolating: true,
        toDOM: (): DOMOutputSpec => ["pre", { class: "source", title: "Markdown source" }, 0],
        parseDOM: [{ tag: "pre.source", preserveWhitespace: "full" as const, priority: 60 }],
      },
    }),
  marks: commonmark.spec.marks.addToEnd("strike", {
    toDOM: () => ["s", 0],
    parseDOM: [{ tag: "s" }, { tag: "del" }, { tag: "strike" }],
  }),
});

const markdown = new MarkdownIt(MARKDOWN_OPTIONS);
/** The tokens the parser reads next. Parts of a document are given to it one by one. */
let feed: Token[] = [];
const cell = (block: string) => ({
  block,
  getAttrs: (token: Token) => ({
    align: /text-align:\s*(\w+)/.exec(String(token.attrGet("style")))?.[1] ?? null,
  }),
});
const parser = new MarkdownParser(schema, { parse: () => feed } as unknown as ReturnType<typeof MarkdownIt>, {
  ...defaultMarkdownParser.tokens,
  table: { block: "table" },
  thead: { ignore: true },
  tbody: { ignore: true },
  tr: { block: "table_row" },
  th: cell("table_header"),
  td: cell("table_cell"),
  s: { mark: "strike" },
});

const parseTokens = (tokens: Token[]) => {
  feed = tokens;
  return parser.parse("").children;
};

/** The parts of the serializer's state that its types leave out. */
type WriterState = MarkdownSerializerState & { out: string; delim: string; closed: Node | null };

/** Spaces at the start of a line could turn it into code. */
function withoutIndent(node: Node): Node {
  const spaces = /^\s*/.exec(node.firstChild?.text ?? "")![0].length;
  return spaces > 0 ? node.cut(spaces) : node;
}

function cellText(state: WriterState, node: Node): string {
  const { out, delim } = state;
  state.out = state.delim = "";
  state.renderInline(node, false);
  const text = state.out;
  Object.assign(state, { out, delim });
  return text.replace(/\\?\n/g, " ").replaceAll("|", "\\|").trim();
}

const LINE_BELOW: Record<string, string> = { left: ":--", right: "--:", center: ":-:" };

const nodes = defaultMarkdownSerializer.nodes;
const serializer = new MarkdownSerializer(
  {
    ...nodes,
    paragraph: (state, node, parent, index) => nodes.paragraph!(state, withoutIndent(node), parent, index),
    heading(state, node) {
      state.write(`${"#".repeat(node.attrs.level)} `);
      state.renderInline(withoutIndent(node), false);
      state.closeBlock(node);
    },
    bullet_list(state, node) {
      state.renderList(node, "  ", () => "- ");
    },
    table(state, node) {
      const row = (cells: string[]) => `| ${cells.join(" | ")} |`;
      const lines = node.children.map((each) =>
        row(each.children.map((child) => cellText(state as WriterState, child))),
      );
      const columns = node.firstChild!.children.map(({ attrs }) => LINE_BELOW[attrs.align] ?? "---");
      lines.splice(1, 0, row(columns));
      lines.forEach((line, index) => {
        if (index > 0) state.ensureNewLine();
        state.write(line);
      });
      state.closeBlock(node);
    },
    source(state, node) {
      state.text(node.textContent, false);
      state.closeBlock(node);
    },
  },
  {
    ...defaultMarkdownSerializer.marks,
    strike: { open: "~~", close: "~~", mixable: true, expelEnclosingWhitespace: true },
  },
  // What the serializer forgets: "&amp;", "2)" as the start of a list, and "===" as a heading.
  { escapeExtraCharacters: /&(?=#?\w+;)|(?<=^\s*\d+)\)(?=\s|$)|(?<=^\s*)=(?==*\s*$)/g },
);

type Origin = {
  /** Its lines, and the blank lines above it. */
  text: string;
  gap: string[];
  before: Node | undefined;
};
const origins = new WeakMap<Node, Origin>();

function write(node: Node): string {
  return serializer.serialize(schema.node("doc", null, [node])).replace(/\n+$/, "");
}

const isBlank = (line: string | undefined) => line === undefined || line.trim() === "";
const sourceNode = (text: string) => schema.node("source", null, text ? [schema.text(text)] : []);
const isEmptyParagraph = (node: Node) => node.type.name === "paragraph" && node.content.size === 0;

/** Such as "[](#place)", which marks a place and would be dropped, because no text carries the link. */
const hasEmptyLink = ({ children }: Token) =>
  !!children?.some(({ type }, index) => type === "link_open" && children[index + 1]?.type === "link_close");

/** Reading the written part again must give the same, or editing it would damage it. */
function survives(node: Node): boolean {
  const again = parseTokens(markdown.parse(write(node), {}));
  return again.length === 1 && again[0]!.eq(node);
}

export function markdownToDoc(source: string): Node {
  if (isBareCode(source)) {
    const code = schema.node("code_block", null, [schema.text(source)]);
    origins.set(code, { text: source, gap: [], before: undefined });
    return withLastLine([code]);
  }
  const text = unwrap(source);
  const lines = text.split("\n");
  const tokens = markdown.parse(text, {});
  const parts: Node[] = [];
  /** The first line that no part holds yet. */
  let next = 0;
  let gap: string[] = [];

  const add = (node: Node, end: number) => {
    origins.set(node, { text: lines.slice(next, end).join("\n"), gap, before: parts.at(-1) });
    parts.push(node);
    next = end;
    gap = [];
  };
  /** Lines between parts are blank, or hold addresses for links elsewhere in the text. */
  const skipTo = (line: number) => {
    while (next < line) {
      if (isBlank(lines[next])) {
        gap.push(lines[next]!);
        next++;
        continue;
      }
      let end = next + 1;
      while (end < line && !isBlank(lines[end])) end++;
      add(sourceNode(lines.slice(next, end).join("\n")), end);
    }
  };

  let from = 0;
  tokens.forEach((token, index) => {
    if (token.level !== 0 || token.nesting === 1) return;
    const part = tokens.slice(from, index + 1);
    from = index + 1;
    const [start, last] = part[0]!.map!;
    skipTo(start);
    let end = last;
    if (token.type !== "fence") while (end > start + 1 && isBlank(lines[end - 1])) end--;
    const [node, ...others] = parseTokens(part);
    const isSafe = node && others.length === 0 && !part.some(hasEmptyLink) && survives(node);
    add(isSafe ? node : sourceNode(lines.slice(start, end).join("\n")), end);
  });
  skipTo(lines.length);
  return withLastLine(parts);
}

/** There is always a line to type on at the end, also below a table or code. */
function withLastLine(parts: Node[]): Node {
  if (parts.at(-1)?.type.name !== "paragraph") parts.push(schema.node("paragraph"));
  return schema.node("doc", null, parts);
}

export function docToMarkdown(doc: Node): string {
  let result = "";
  let before: Node | undefined;
  for (const node of doc.children) {
    // Markdown has no empty paragraphs.
    if (isEmptyParagraph(node)) continue;
    let origin = origins.get(node);
    if (!origin) {
      origin = { text: write(node), gap: [""], before: undefined };
      origins.set(node, origin);
    }
    const { text, gap } = origin;
    // Text that sat right below something else may only stay there while both are the same.
    const isPlaced = gap.length > 0 || (before && origin.before === before);
    if (before) result += `\n${(isPlaced ? gap : [""]).map((line) => `${line}\n`).join("")}`;
    result += text;
    before = node;
  }
  return result;
}

/** After `doc` was made equal to `next`, its parts are written like those of `next`. */
export function takeSource(doc: Node, next: Node) {
  next.children.forEach((from, index) => {
    const origin = origins.get(from);
    if (!origin) return;
    const before = origin.before && doc.maybeChild(next.children.indexOf(origin.before));
    origins.set(doc.child(index), { ...origin, before: before ?? undefined });
  });
}

/** Whether the note already had these two parts below each other. */
export const wereTogether = (above: Node, below: Node) => origins.get(below)?.before === above;
