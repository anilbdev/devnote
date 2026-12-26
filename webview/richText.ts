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
import { type ButtonGroup, hasMark } from "./buttons";
import { BOLD, BULLET_LIST, ITALIC, NUMBERED_LIST, STRIKE } from "./icons";
import { type FormattedLine, type Line, MAX_INDENT, type Run } from "../src/text";

type Attrs = { list: "bullet" | "ordered" | null; indent: number; start: number };

const PLAIN: Attrs = { list: null, indent: 0, start: 1 };
const attrsOf = (node: Node) => node.attrs as Attrs;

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
      },
      toDOM: (node) => {
        const { list, indent, start } = attrsOf(node);
        if (!list) return ["div", 0];
        const style = `--indent: ${indent}`;
        return ["div", { "data-list": list, "data-indent": indent, "data-start": start, style }, 0];
      },
      parseDOM: [
        {
          tag: "div[data-list]",
          getAttrs: (element) => ({
            list: element.dataset.list,
            indent: Number(element.dataset.indent),
            start: Number(element.dataset.start),
          }),
        },
        { tag: "div" },
      ],
    },
    text: {},
  },
  marks: {
    bold: { toDOM: () => ["strong", 0], parseDOM: [{ tag: "strong" }, { tag: "b" }] },
    italic: { toDOM: () => ["em", 0], parseDOM: [{ tag: "em" }, { tag: "i" }] },
    strike: { toDOM: () => ["s", 0], parseDOM: [{ tag: "s" }] },
  },
});

const line = schema.nodes.line!;
const MARKS = ["bold", "italic", "strike"] as const;

export function linesToDoc(content: Line[]): Node {
  const nodes = content.map((entry) => {
    if (typeof entry === "string") return line.create(PLAIN, textNodes(entry));
    const { list = null, indent = 0, start = 1, text } = entry;
    return line.create({ list, indent: Math.min(indent, MAX_INDENT), start }, textNodes(text));
  });
  return schema.node("doc", null, nodes.length > 0 ? nodes : [line.create()]);
}

function textNodes(text: string | Run[]): Node[] {
  return (typeof text === "string" ? [text] : text).flatMap((run) => {
    const value = typeof run === "string" ? run : run.text;
    if (value === "") return [];
    const marks: Mark[] =
      typeof run === "string" ? [] : MARKS.filter((name) => run[name]).map((name) => schema.mark(name));
    return [schema.text(value, marks)];
  });
}

/** Lines without a list or formatting are written as plain strings. */
export function docToLines(doc: Node): Line[] {
  return doc.children.map((node) => {
    const { list, indent, start } = attrsOf(node);
    const runs = node.children.map((child): Run => {
      if (child.marks.length === 0) return child.text!;
      const run: Exclude<Run, string> = { text: child.text! };
      for (const mark of child.marks) run[mark.type.name as (typeof MARKS)[number]] = true;
      return run;
    });
    const text = runs.every((run) => typeof run === "string") ? runs.join("") : runs;
    if (!list && typeof text === "string") return text;
    const result: FormattedLine = { text };
    // Written in this order so that the file reads naturally.
    return {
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

/** Turns "1. " or "- " at the start of a plain line into a list item. */
function listRule(pattern: RegExp, attrs: (match: RegExpMatchArray) => Partial<Attrs>) {
  return new InputRule(pattern, (state, match, start, end) => {
    const $start = state.doc.resolve(start);
    if (attrsOf($start.parent).list) return null;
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
    tr.split(tr.selection.from, 1, [{ type: line, attrs: { ...attrs, start: 1 } }]);
    const marks = state.storedMarks ?? $from.marks();
    dispatch(tr.ensureMarks(marks).scrollIntoView());
  }
  return true;
};

const leaveList: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset > 0 || !inList(state)) return false;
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
  Backspace: chainCommands(undoInputRule, leaveList),
});

const setList =
  (list: "bullet" | "ordered"): Command =>
  (state, dispatch) => {
    const isOn = isList(list)(state);
    const { tr } = state;
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
      if (node.type === line) {
        tr.setNodeMarkup(position, undefined, isOn ? PLAIN : { ...attrsOf(node), list, start: 1 });
      }
    });
    dispatch?.(tr);
    return true;
  };

const isList = (list: Attrs["list"]) => (state: EditorState) => attrsOf(state.selection.$from.parent).list === list;

export const textButtons: ButtonGroup[] = [
  [
    { icon: BOLD, title: "Bold", keys: "Mod-B", run: toggle("bold"), isOn: hasMark("bold") },
    { icon: ITALIC, title: "Italic", keys: "Mod-I", run: toggle("italic"), isOn: hasMark("italic") },
    { icon: STRIKE, title: "Strikethrough", keys: "Mod-Alt-X", run: toggle("strike"), isOn: hasMark("strike") },
  ],
  [
    { icon: BULLET_LIST, title: "Bullet list", run: setList("bullet"), isOn: isList("bullet") },
    { icon: NUMBERED_LIST, title: "Numbered list", run: setList("ordered"), isOn: isList("ordered") },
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
