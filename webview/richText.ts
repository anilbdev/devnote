/**
 * The text block editor's document: a flat list of lines, just like the file.
 * A list item is a line with a `list` attribute, so there is no nesting to convert.
 */
import { baseKeymap, chainCommands, toggleMark } from "prosemirror-commands";
import { InputRule, inputRules, undoInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { type Mark, type Node, Schema, type Slice } from "prosemirror-model";
import { type Command, type EditorState, Plugin, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { type Button, type ButtonGroup, hasMark } from "./buttons";
import * as icons from "./icons";
import { type FormattedLine, HIGHLIGHTS, type Line, MAX_HEADING, MAX_INDENT, type Run, TEXT_COLORS } from "../src/text";

/** A heading of 0 is normal text. Headings are never in a list. */
type Attrs = { list: "bullet" | "ordered" | null; indent: number; start: number; heading: number };

const PLAIN: Attrs = { list: null, indent: 0, start: 1, heading: 0 };
const attrsOf = (node: Node) => node.attrs as Attrs;

/** How a line is marked on the page, and in what is copied, so that it can be read back. */
export const lineAttributes = ({ list, indent, start, heading }: Attrs): Record<string, string> => ({
  ...(list && { "data-list": list, "data-indent": String(indent), "data-start": String(start) }),
  ...(heading > 0 && { "data-heading": String(heading) }),
});

const readLine = ({ dataset }: HTMLElement): Attrs => {
  const heading = Number(dataset.heading ?? 0);
  if (heading >= 1 && heading <= MAX_HEADING) return { ...PLAIN, heading };
  const list = dataset.list === "bullet" || dataset.list === "ordered" ? dataset.list : null;
  return list ? { list, indent: Number(dataset.indent), start: Number(dataset.start), heading: 0 } : PLAIN;
};

export const schema = new Schema({
  nodes: {
    doc: { content: "line+" },
    line: {
      content: "text*",
      whitespace: "pre",
      attrs: {
        list: { default: PLAIN.list },
        indent: { default: PLAIN.indent },
        start: { default: PLAIN.start },
        heading: { default: PLAIN.heading },
      },
      toDOM: (node) => {
        const attrs = attrsOf(node);
        const extra = attrs.list
          ? { style: `--indent: ${attrs.indent}` }
          : attrs.heading > 0 && { role: "heading", "aria-level": String(attrs.heading) };
        return ["div", { ...lineAttributes(attrs), ...extra }, 0];
      },
      // copyText.ts marks lines with data-line.
      parseDOM: [{ tag: "[data-line]", getAttrs: readLine }, { tag: "div", getAttrs: readLine }],
    },
    text: {},
  },
  marks: {
    bold: { toDOM: () => ["strong", 0], parseDOM: [{ tag: "strong" }, { tag: "b" }] },
    italic: { toDOM: () => ["em", 0], parseDOM: [{ tag: "em" }, { tag: "i" }] },
    strike: { toDOM: () => ["s", 0], parseDOM: [{ tag: "s" }] },
    color: {
      attrs: { name: { validate: "string" } },
      toDOM: (mark) => ["span", { "data-color": mark.attrs.name }, 0],
      parseDOM: [{ tag: "span[data-color]", getAttrs: (element) => ({ name: element.dataset.color }) }],
    },
    highlight: {
      attrs: { name: { validate: "string" } },
      toDOM: (mark) => ["mark", { "data-highlight": mark.attrs.name }, 0],
      parseDOM: [{ tag: "mark[data-highlight]", getAttrs: (element) => ({ name: element.dataset.highlight }) }],
    },
  },
});

const line = schema.nodes.line!;
const MARKS = ["bold", "italic", "strike"] as const;
const COLORS = ["color", "highlight"] as const;

export function linesToDoc(content: Line[]): Node {
  const nodes = content.map((entry) => {
    if (typeof entry === "string") return line.create(PLAIN, textNodes(entry));
    const { list = null, indent = 0, start = 1, heading = 0, text } = entry;
    return line.create({ list, indent: Math.min(indent, MAX_INDENT), start, heading }, textNodes(text));
  });
  return schema.node("doc", null, nodes.length > 0 ? nodes : [line.create()]);
}

function textNodes(text: string | Run[]): Node[] {
  return (typeof text === "string" ? [text] : text).flatMap((run) => {
    const value = typeof run === "string" ? run : run.text;
    if (value === "") return [];
    const marks: Mark[] = [];
    if (typeof run !== "string") {
      for (const name of MARKS) if (run[name]) marks.push(schema.mark(name));
      for (const name of COLORS) if (run[name]) marks.push(schema.mark(name, { name: run[name] }));
    }
    return [schema.text(value, marks)];
  });
}

/** Lines without a list or formatting are written as plain strings. */
export function docToLines(doc: Node): Line[] {
  return doc.children.map((node) => {
    const { list, indent, start, heading } = attrsOf(node);
    const runs = node.children.map((child): Run => {
      if (child.marks.length === 0) return child.text!;
      const run: Exclude<Run, string> = { text: child.text! };
      for (const { type, attrs } of child.marks) {
        if (type.name === "color" || type.name === "highlight") run[type.name] = attrs.name;
        else run[type.name as (typeof MARKS)[number]] = true;
      }
      return run;
    });
    const text = runs.every((run) => typeof run === "string") ? runs.join("") : runs;
    if (!list && !heading && typeof text === "string") return text;
    const result: FormattedLine = { text };
    // Written in this order so that the file reads naturally.
    return {
      ...(heading > 0 && { heading }),
      ...(list && { list }),
      ...(list && indent > 0 && { indent }),
      ...(list === "ordered" && start !== 1 && { start }),
      ...result,
    };
  });
}

/** The number shown before each line, or undefined for lines that have none. */
export function lineNumbers(doc: Node): (number | undefined)[] {
  /** The last number used at each indent of the list being counted. */
  let counters: (number | undefined)[] = [];
  return doc.children.map((node) => {
    const { list, indent, start } = attrsOf(node);
    if (!list) {
      counters = [];
      return undefined;
    }
    counters.length = Math.min(counters.length, indent + 1);
    const last = counters[indent];
    counters[indent] = list === "bullet" ? undefined : last === undefined ? start : last + 1;
    return counters[indent];
  });
}

const showNumbers = new Plugin({
  props: {
    decorations({ doc }) {
      const numbers = lineNumbers(doc);
      const decorations: Decoration[] = [];
      doc.forEach((node, position, index) => {
        if (numbers[index] === undefined) return;
        const attributes = { "data-number": String(numbers[index]) };
        decorations.push(Decoration.node(position, position + node.nodeSize, attributes));
      });
      return DecorationSet.create(doc, decorations);
    },
  },
});

/** Turns "1. " or "- " at the start of a normal line into a list item. */
function listRule(pattern: RegExp, attrs: (match: RegExpMatchArray) => Partial<Attrs>) {
  return new InputRule(pattern, (state, match, start, end) => {
    const $start = state.doc.resolve(start);
    const { list, heading } = attrsOf($start.parent);
    if (list || heading) return null;
    return state.tr
      .delete(start, end)
      .setNodeMarkup($start.before(), undefined, { ...PLAIN, ...attrs(match) });
  });
}

const listRules = inputRules({
  rules: [
    listRule(/^(\d{1,9})[.)]\s$/, (match) => ({ list: "ordered", start: Number(match[1]) })),
    listRule(/^[-*]\s$/, () => ({ list: "bullet" })),
  ],
});

/** Changes the attributes of every selected list item. */
function changeItems(tr: Transaction, state: EditorState, change: (attrs: Attrs) => Attrs) {
  const { from, to } = state.selection;
  state.doc.nodesBetween(from, to, (node, position) => {
    if (node.type === line && attrsOf(node).list) {
      tr.setNodeMarkup(position, undefined, change(attrsOf(node)));
    }
  });
  return tr;
}

const headingOf = (state: EditorState) => attrsOf(state.selection.$from.parent).heading;
const inList = (state: EditorState) => attrsOf(state.selection.$from.parent).list !== null;

const indentBy =
  (step: 1 | -1): Command =>
  (state, dispatch) => {
    // Outside a list, Tab moves to the next control as usual.
    if (!inList(state)) return false;
    dispatch?.(
      changeItems(state.tr, state, (attrs) => ({
        ...attrs,
        indent: Math.max(0, Math.min(MAX_INDENT, attrs.indent + step)),
      })),
    );
    return true;
  };

const newLine: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  const attrs = attrsOf($from.parent);
  if (empty && attrs.list && $from.parent.content.size === 0) {
    // Enter on an empty item steps out of the list, one level at a time.
    const outer = attrs.indent > 0 ? { ...attrs, indent: attrs.indent - 1 } : PLAIN;
    dispatch?.(state.tr.setNodeMarkup($from.before(), undefined, outer));
    return true;
  }
  if (dispatch) {
    const tr = state.tr.deleteSelection();
    // What follows a heading is normal text, unless the heading is split in the middle.
    const heading = tr.selection.$from.parentOffset < tr.selection.$from.parent.content.size ? attrs.heading : 0;
    tr.split(tr.selection.from, 1, [{ type: line, attrs: { ...attrs, start: 1, heading } }]);
    const marks = state.storedMarks ?? $from.marks();
    dispatch(tr.ensureMarks(marks).scrollIntoView());
  }
  return true;
};

/** At the start of a list item or heading, makes it a normal line. */
const makePlain: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset > 0 || !(inList(state) || headingOf(state))) return false;
  dispatch?.(state.tr.setNodeMarkup($from.before(), undefined, PLAIN));
  return true;
};

/** Formats the whole selection, unless all of it already has the format. */
const toggle = (mark: (typeof MARKS)[number]) =>
  toggleMark(schema.marks[mark]!, null, { removeWhenPresent: false });

const keys = keymap({
  "Mod-b": toggle("bold"),
  "Mod-i": toggle("italic"),
  // As in Microsoft Teams.
  "Mod-Alt-x": toggle("strike"),
  Enter: newLine,
  "Shift-Enter": newLine,
  Tab: indentBy(1),
  "Shift-Tab": indentBy(-1),
  // Straight after "1. " became a list, Backspace brings back what was typed.
  Backspace: chainCommands(undoInputRule, makePlain),
});

const setList =
  (list: "bullet" | "ordered"): Command =>
  (state, dispatch) => {
    const isOn = isList(list)(state);
    const { tr } = state;
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
      if (node.type === line) {
        tr.setNodeMarkup(position, undefined, isOn ? PLAIN : { ...attrsOf(node), list, start: 1, heading: 0 });
      }
    });
    dispatch?.(tr);
    return true;
  };

const isList = (list: Attrs["list"]) => (state: EditorState) => attrsOf(state.selection.$from.parent).list === list;

/** Makes every selected line a heading, or normal text for 0. */
const setHeading =
  (heading: number): Command =>
  (state, dispatch) => {
    const { tr } = state;
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
      const attrs = attrsOf(node);
      // Normal text leaves the items of a list alone.
      if (node.type !== line || attrs.heading === heading) return;
      tr.setNodeMarkup(position, undefined, { ...PLAIN, heading });
    });
    dispatch?.(tr);
    return true;
  };

/** Gives the selection a colour, or the text typed next. Null takes the colour away. */
const setColor =
  (kind: (typeof COLORS)[number], name: string | null): Command =>
  (state, dispatch) => {
    const { ranges, empty } = state.selection;
    const { tr } = state;
    const type = schema.marks[kind]!;
    if (empty) {
      if (name) tr.addStoredMark(type.create({ name }));
      else tr.removeStoredMark(type);
    } else {
      for (const { $from, $to } of ranges) {
        if (name) tr.addMark($from.pos, $to.pos, type.create({ name }));
        else tr.removeMark($from.pos, $to.pos, type);
      }
    }
    dispatch?.(tr);
    return true;
  };

/** The colour at the cursor, or at the start of the selection. */
function colorOf(state: EditorState, kind: (typeof COLORS)[number]): string | undefined {
  const { empty, $from } = state.selection;
  const marks = empty ? (state.storedMarks ?? $from.marks()) : ($from.nodeAfter?.marks ?? $from.marks());
  return schema.marks[kind]!.isInSet(marks)?.attrs.name;
}

function colorMenu(kind: (typeof COLORS)[number], icon: string, title: string, names: readonly string[]) {
  const choices: Button[] = names.map((name) => ({
    icon,
    title: name[0]!.toUpperCase() + name.slice(1),
    className: `${kind}-${name}`,
    run: setColor(kind, name),
    isOn: (state) => colorOf(state, kind) === name,
  }));
  const none = {
    icon: icons.NONE,
    title: kind === "color" ? "Normal colour" : "No highlight",
    run: setColor(kind, null),
  };
  return { icon, title, isOn: (state: EditorState) => colorOf(state, kind) !== undefined, choices: [...choices, none] };
}

const HEADINGS = [
  { icon: icons.HEADING_1, title: "Large heading" },
  { icon: icons.HEADING_2, title: "Medium heading" },
  { icon: icons.HEADING_3, title: "Small heading" },
];

export const textButtons: ButtonGroup[] = [
  [
    { icon: icons.BOLD, title: "Bold", keys: "Mod-B", run: toggle("bold"), isOn: hasMark("bold") },
    { icon: icons.ITALIC, title: "Italic", keys: "Mod-I", run: toggle("italic"), isOn: hasMark("italic") },
    { icon: icons.STRIKE, title: "Strikethrough", keys: "Mod-Alt-X", run: toggle("strike"), isOn: hasMark("strike") },
  ],
  [
    {
      icon: icons.HEADING,
      title: "Heading",
      isOn: (state) => headingOf(state) > 0,
      choices: [
        ...HEADINGS.map((button, index) => ({
          ...button,
          run: setHeading(index + 1),
          isOn: (state: EditorState) => headingOf(state) === index + 1,
        })),
        { icon: icons.NORMAL_TEXT, title: "Normal text", run: setHeading(0) },
      ],
    },
    colorMenu("color", icons.TEXT_COLOR, "Text colour", TEXT_COLORS),
    colorMenu("highlight", icons.HIGHLIGHT, "Highlight", HIGHLIGHTS),
  ],
  [
    { icon: icons.BULLET_LIST, title: "Bullet list", run: setList("bullet"), isOn: isList("bullet") },
    { icon: icons.NUMBERED_LIST, title: "Numbered list", run: setList("ordered"), isOn: isList("ordered") },
  ],
];

export const plugins = [listRules, keys, keymap(baseKeymap), showNumbers];

/** Text for pasting into other apps. */
export function sliceToText(slice: Slice): string {
  const doc = slice.content.firstChild?.type === line ? schema.node("doc", null, slice.content) : null;
  if (!doc) return slice.content.textBetween(0, slice.content.size);
  const numbers = lineNumbers(doc);
  return doc.children
    .map((node, index) => {
      const { list, indent } = attrsOf(node);
      const marker = numbers[index] === undefined ? "- " : `${numbers[index]}. `;
      return (list ? "   ".repeat(indent) + marker : "") + node.textContent;
    })
    .join("\n");
}
