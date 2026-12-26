/** Editing markdown formatted: keys, typing shortcuts, buttons, tables and pasting. */
import { baseKeymap, chainCommands, setBlockType, toggleMark, wrapIn, lift } from "prosemirror-commands";
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { Fragment, type MarkType, type Node, type NodeType, Slice } from "prosemirror-model";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { type Command, type EditorState, Plugin, TextSelection } from "prosemirror-state";
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
  goToNextCell,
  isInTable,
  selectedRect,
  tableEditing,
} from "prosemirror-tables";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { type ButtonGroup, hasMark } from "./buttons";
import { codeBox } from "./copyCode";
import { highlight } from "./highlight";
import * as icons from "./icons";
import { markdownToDoc, schema, wereTogether } from "./markdownDoc";

const { nodes, marks } = schema;

// Code colours

type Span = [from: number, to: number, className: string];
const spans = new WeakMap<Node, Span[]>();

function codeSpans(code: Node): Span[] {
  let found = spans.get(code);
  if (found) return found;
  found = [];
  const box = document.createElement("template");
  box.innerHTML = highlight(code.textContent, code.attrs.params);
  let at = 0;
  const walk = (parent: ParentNode) => {
    for (const child of parent.childNodes) {
      const from = at;
      if (child instanceof Element) {
        walk(child);
        found!.push([from, at, child.className]);
      } else at += child.textContent!.length;
    }
  };
  walk(box.content);
  spans.set(code, found);
  return found;
}

const colours = new Plugin({
  props: {
    decorations({ doc }) {
      const all: Decoration[] = [];
      doc.descendants((node, position) => {
        if (node.type !== nodes.code_block) return !node.isTextblock;
        for (const [from, to, name] of codeSpans(node)) {
          all.push(Decoration.inline(position + 1 + from, position + 1 + to, { class: name }));
        }
        return false;
      });
      return DecorationSet.create(doc, all);
    },
  },
});

// The copy button

const copyButtons = new Plugin({
  props: {
    nodeViews: {
      code_block() {
        const { box, code, button } = codeBox();
        return {
          dom: box,
          contentDOM: code,
          stopEvent: (event) => button.contains(event.target as globalThis.Node),
          // The button changes when it is clicked. That is not typing.
          ignoreMutation: (mutation) => mutation.type !== "selection" && !code.contains(mutation.target),
        };
      },
    },
    /** Marks the code the cursor is in, which shows its button. */
    decorations(state) {
      if (!currentCode(state)) return null;
      const { $from } = state.selection;
      return DecorationSet.create(state.doc, [Decoration.node($from.before(), $from.after(), { class: "current" })]);
    },
  },
});

// Tables

const isCell = (node: Node) => node.type === nodes.table_cell || node.type === nodes.table_header;

export const inTable = (state: EditorState) => isInTable(state);

/** Puts the cursor at the end of a cell, so that typing adds to it. */
const toCellEnd: Command = (state, dispatch) => {
  const { $to } = state.selection;
  dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, $to.end())).scrollIntoView());
  return true;
};

const toNextCell =
  (step: 1 | -1): Command =>
  (state, dispatch, view) => {
    if (!isInTable(state)) return false;
    if (!goToNextCell(step)(state, dispatch)) {
      if (step === -1 || !dispatch) return true;
      addRowAfter(state, dispatch);
      if (view) goToNextCell(1)(view.state, dispatch);
    }
    if (view) toCellEnd(view.state, dispatch);
    return true;
  };

/** Enter goes down, and adds a row below the last one. */
const toCellBelow: Command = (state, dispatch, view) => {
  if (!isInTable(state)) return false;
  if (!dispatch || !view) return true;
  const { left, bottom, map } = selectedRect(state);
  if (bottom === map.height) addRowAfter(state, dispatch);
  const { map: now, table, tableStart } = selectedRect(view.state);
  const cell = tableStart + now.positionAt(bottom, left, table);
  const inside = view.state.doc.nodeAt(cell)!;
  const end = TextSelection.create(view.state.doc, cell + 1 + inside.content.size);
  dispatch(view.state.tr.setSelection(end).scrollIntoView());
  return true;
};

export const insertTable =
  (rows: number, columns: number): Command =>
  (state, dispatch) => {
    if (isInTable(state)) return false;
    if (!dispatch) return true;
    const row = (type: NodeType) => nodes.table_row!.create(null, Array.from({ length: columns }, () => type.create()));
    const table = nodes.table!.create(null, [
      row(nodes.table_header!),
      ...Array.from({ length: rows - 1 }, () => row(nodes.table_cell!)),
    ]);
    const { $to } = state.selection;
    const current = $to.node(1);
    // An empty line makes room for the table. Otherwise it goes below what the cursor is in.
    const isFree = current?.type === nodes.paragraph && current.content.size === 0;
    const end = current ? $to.after(1) : state.doc.content.size;
    const start = isFree ? $to.before(1) : end;
    const tr = state.tr.replaceRangeWith(start, end, table);
    // The first cell is three steps in: the table, its row and the cell.
    dispatch(tr.setSelection(TextSelection.create(tr.doc, start + 3)).scrollIntoView());
    return true;
  };

export const tableButtons: ButtonGroup[] = [
  [
    { icon: icons.ROW_ABOVE, title: "Add a row above", run: addRowBefore },
    { icon: icons.ROW_BELOW, title: "Add a row below", run: addRowAfter },
    { icon: icons.DELETE_ROW, title: "Delete the row", run: deleteRow },
  ],
  [
    { icon: icons.COLUMN_LEFT, title: "Add a column to the left", run: addColumnBefore },
    { icon: icons.COLUMN_RIGHT, title: "Add a column to the right", run: addColumnAfter },
    { icon: icons.DELETE_COLUMN, title: "Delete the column", run: deleteColumn },
  ],
  [{ icon: icons.DELETE_TABLE, title: "Delete the table", run: deleteTable }],
];

/** Keeps the document one that markdown can hold. */
const tidy = new Plugin({
  appendTransaction(transactions, _before, state) {
    if (!transactions.some((each) => each.docChanged)) return null;
    const { doc, tr } = state;
    doc.descendants((node, position) => {
      if (node.type !== nodes.table) return !node.isTextblock && !isCell(node);
      // The first row is the heading, also after rows were added, moved or deleted.
      node.forEach((row, rowStart, index) => {
        const type = index === 0 ? nodes.table_header! : nodes.table_cell!;
        row.forEach((cell, cellStart) => {
          if (cell.type !== type) tr.setNodeMarkup(position + 2 + rowStart + cellStart, type);
        });
      });
      return false;
    });
    // Two lists of one kind below each other would be read as one.
    let end = doc.content.size;
    for (let index = doc.childCount - 1; index > 0; index--) {
      const below = doc.child(index);
      const above = doc.child(index - 1);
      end -= below.nodeSize;
      const isList = below.type === nodes.bullet_list || below.type === nodes.ordered_list;
      if (isList && above.type === below.type && !wereTogether(above, below)) tr.join(end);
    }
    if (doc.lastChild!.type !== nodes.paragraph) tr.insert(tr.doc.content.size, nodes.paragraph!.create());
    return tr.docChanged ? tr : null;
  },
});

// Typing shortcuts, for people who type markdown

function markRule(pattern: RegExp, type: MarkType) {
  return new InputRule(pattern, (state, match, start, end) => {
    const [whole, before = "", text = ""] = match;
    if (!state.doc.resolve(start).parent.type.allowsMarkType(type)) return null;
    const from = start + before.length;
    const kept = state.doc.slice(
      from + whole.indexOf(text, before.length) - before.length,
      from + whole.indexOf(text, before.length) - before.length + text.length,
    );
    const { tr } = state;
    tr.replaceWith(from, end, kept.content);
    tr.addMark(from, from + text.length, type.create());
    return tr.removeStoredMark(type);
  });
}

const typing = inputRules({
  rules: [
    textblockTypeInputRule(/^(#{1,6})\s$/, nodes.heading!, (match) => ({ level: match[1]!.length })),
    textblockTypeInputRule(/^```([\w+#-]*)\s$/, nodes.code_block!, (match) => ({ params: match[1] })),
    wrappingInputRule(/^\s*>\s$/, nodes.blockquote!),
    wrappingInputRule(/^\s*[-*+]\s$/, nodes.bullet_list!),
    wrappingInputRule(
      /^(\d{1,9})[.)]\s$/,
      nodes.ordered_list!,
      (match) => ({ order: Number(match[1]) }),
      (match, node) => node.childCount + node.attrs.order === Number(match[1]),
    ),
    markRule(/(^|[^*])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, marks.strong!),
    markRule(/(^|[^*])\*([^*\s](?:[^*]*[^*\s])?)\*$/, marks.em!),
    markRule(/(^|[^\w_])_([^_\s](?:[^_]*[^_\s])?)_$/, marks.em!),
    markRule(/(^|[^~])~~([^~\s](?:[^~]*[^~\s])?)~~$/, marks.strike!),
    markRule(/(^|[^`])`([^`]+)`$/, marks.code!),
  ],
});

// Buttons and keys

const has = (type: NodeType, attrs?: object) => (state: EditorState) => {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).hasMarkup(type, attrs ?? $from.node(depth).attrs)) return true;
  return false;
};

const toggleBlock = (type: NodeType, attrs?: object): Command => (state, dispatch) =>
  has(type, attrs)(state) ? setBlockType(nodes.paragraph!)(state, dispatch) : setBlockType(type, attrs)(state, dispatch);

const toggleList = (type: NodeType): Command => (state, dispatch) => {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const list = $from.node(depth);
    if (list.type === type) return liftListItem(nodes.list_item!)(state, dispatch);
    if (list.type === nodes.bullet_list || list.type === nodes.ordered_list) {
      dispatch?.(state.tr.setNodeMarkup($from.before(depth), type, { tight: list.attrs.tight }));
      return true;
    }
  }
  return wrapInList(type)(state, dispatch);
};

const toggleQuote: Command = (state, dispatch) =>
  has(nodes.blockquote!)(state) ? lift(state, dispatch) : wrapIn(nodes.blockquote!)(state, dispatch);

const insertLine: Command = (state, dispatch) => {
  if (isInTable(state)) return false;
  dispatch?.(state.tr.replaceSelectionWith(nodes.horizontal_rule!.create()).scrollIntoView());
  return true;
};

const bold = toggleMark(marks.strong!, null, { removeWhenPresent: false });
const italic = toggleMark(marks.em!, null, { removeWhenPresent: false });
const strike = toggleMark(marks.strike!, null, { removeWhenPresent: false });

export const markdownButtons: ButtonGroup[] = [
  [
    { icon: icons.BOLD, title: "Bold", keys: "Mod-B", run: bold, isOn: hasMark("strong") },
    { icon: icons.ITALIC, title: "Italic", keys: "Mod-I", run: italic, isOn: hasMark("em") },
    { icon: icons.STRIKE, title: "Strikethrough", keys: "Mod-Alt-X", run: strike, isOn: hasMark("strike") },
    { icon: icons.INLINE_CODE, title: "Code in a line", keys: "Mod-E", run: toggleMark(marks.code!), isOn: hasMark("code") },
  ],
  [icons.HEADING_1, icons.HEADING_2, icons.HEADING_3].map((icon, index) => {
    const level = index + 1;
    return {
      icon,
      title: `Heading ${level}`,
      run: toggleBlock(nodes.heading!, { level }),
      isOn: has(nodes.heading!, { level }),
    };
  }),
  [
    { icon: icons.BULLET_LIST, title: "Bullet list", run: toggleList(nodes.bullet_list!), isOn: has(nodes.bullet_list!) },
    { icon: icons.NUMBERED_LIST, title: "Numbered list", run: toggleList(nodes.ordered_list!), isOn: has(nodes.ordered_list!) },
    { icon: icons.QUOTE, title: "Quote", run: toggleQuote, isOn: has(nodes.blockquote!) },
    { icon: icons.LINE, title: "Line", run: insertLine },
  ],
  [
    { icon: icons.CODE_SNIPPET, title: "Code snippet", keys: "Mod-Shift-B", run: toggleBlock(nodes.code_block!), isOn: has(nodes.code_block!) },
  ],
];

/** The code block the cursor is in. */
export function currentCode(state: EditorState): Node | undefined {
  const { parent } = state.selection.$from;
  return parent.type === nodes.code_block ? parent : undefined;
}

export const setCodeLanguage = (params: string): Command => (state, dispatch) => {
  if (!currentCode(state)) return false;
  dispatch?.(state.tr.setNodeMarkup(state.selection.$from.before(), undefined, { params }));
  return true;
};

export function currentLink(state: EditorState): string | undefined {
  const { $from, from, to } = state.selection;
  let href: string | undefined = marks.link!.isInSet($from.marks())?.attrs.href;
  state.doc.nodesBetween(from, to, (node) => {
    href ??= marks.link!.isInSet(node.marks)?.attrs.href;
  });
  return href;
}

/** Links the selected words, changes the link the cursor is in, or adds the address itself. */
export const setLink = (address: string): Command => (state, dispatch) => {
  const { $from } = state.selection;
  const { parent } = $from;
  if (!parent.type.allowsMarkType(marks.link!)) return false;
  let { from, to } = state.selection;
  const link = marks.link!.isInSet($from.marks());
  if (from === to && link) {
    // The whole link around the cursor.
    parent.forEach((child, offset) => {
      const start = $from.start() + offset;
      if (link.isInSet(child.marks) && start <= to && start + child.nodeSize >= from) {
        from = Math.min(from, start);
        to = Math.max(to, start + child.nodeSize);
      }
    });
  }
  const { tr } = state;
  if (address === "") dispatch?.(tr.removeMark(from, to, marks.link));
  else {
    const href = /^[a-z][a-z\d+.-]*:|^[/#.]/i.test(address) ? address : `https://${address}`;
    if (from === to) tr.insertText(address, from).addMark(from, from + address.length, marks.link!.create({ href }));
    else tr.removeMark(from, to, marks.link).addMark(from, to, marks.link!.create({ href }));
    dispatch?.(tr.scrollIntoView());
  }
  return true;
};

const typeInCode = (text: string): Command => (state, dispatch) => {
  if (!state.selection.$from.parent.type.spec.code) return false;
  dispatch?.(state.tr.insertText(text).scrollIntoView());
  return true;
};

const newLine: Command = (state, dispatch) => {
  const { parent } = state.selection.$from;
  if (parent.type.spec.code || parent.type === nodes.heading || isCell(parent)) return false;
  dispatch?.(state.tr.replaceSelectionWith(nodes.hard_break!.create()).scrollIntoView());
  return true;
};

const item = nodes.list_item!;
const inList = has(item);
/** Tab in a list never leaves the note, also where the item can't move. */
const inListOnly = (command: Command): Command => (state, dispatch) => {
  if (!inList(state)) return false;
  command(state, dispatch);
  return true;
};

/** Where the key can do nothing, VS Code must not act on it either. */
const only = (command: Command): Command => chainCommands(command, () => true);

const keys = keymap({
  "Mod-b": only(bold),
  "Mod-i": only(italic),
  "Mod-e": only(toggleMark(marks.code!)),
  // As in Microsoft Teams.
  "Mod-Alt-x": only(strike),
  "Mod-Shift-b": only(toggleBlock(nodes.code_block!)),
  Enter: chainCommands(toCellBelow, splitListItem(item)),
  "Shift-Enter": chainCommands(toCellBelow, newLine),
  Tab: chainCommands(toNextCell(1), typeInCode("  "), inListOnly(sinkListItem(item))),
  "Shift-Tab": chainCommands(toNextCell(-1), inListOnly(liftListItem(item))),
  Backspace: undoInputRule,
});

export const plugins = [typing, keys, keymap(baseKeymap), tableEditing(), tidy, colours, copyButtons];

// Pasting

const isPlain = (doc: Node) => doc.children.every(({ type }) => type === nodes.paragraph);
/** What people copy from web pages, Teams or Word. Code copied from VS Code is made of plain boxes. */
const FORMATTED = /<(table|ul|ol|h[1-6]|strong|b|em|i|a|blockquote)[\s>]/i;

/** Cells hold one line here, so boxes inside a cell become words on that line. */
export function flattenCells(html: string): string {
  if (html.includes("data-pm-slice") || !/<table[\s>]/i.test(html)) return html;
  const { body } = new DOMParser().parseFromString(html, "text/html");
  for (const box of [...body.querySelectorAll("td *, th *")]) {
    if (/^(P|DIV|UL|OL|LI|H[1-6]|BR|PRE|BLOCKQUOTE)$/.test(box.tagName)) box.replaceWith(" ", ...box.childNodes, " ");
  }
  for (const cell of body.querySelectorAll<HTMLTableCellElement>("td, th")) {
    // A cell over several columns is followed by empty ones, so that the rest stays in place.
    const extra = Math.min(cell.colSpan, 100) - 1;
    cell.after(...Array.from({ length: extra }, () => document.createElement("td")));
  }
  return body.innerHTML;
}

/** Returns whether it handled the paste. Otherwise the editor does what it always does. */
export function paste(view: EditorView, event: ClipboardEvent, onWhole: (source: string) => void): boolean {
  const html = event.clipboardData?.getData("text/html") ?? "";
  const text = (event.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n");
  const { state } = view;
  const { $from } = state.selection;
  if ($from.parent.type.spec.code) return false;
  const isOurs = html.includes("data-pm-slice");
  const hasTable = /<table[\s>]/i.test(html);
  if (isCell($from.parent) && !hasTable) {
    if (text === "") return false;
    view.dispatch(state.tr.insertText(text.trim().replace(/\s*\n\s*/g, " ")).scrollIntoView());
    return true;
  }
  if (isOurs || text.trim() === "") return false;
  const pasted = markdownToDoc(text.trimEnd());
  if (isPlain(pasted) && FORMATTED.test(html) && !event.clipboardData!.types.includes("vscode-editor-data")) return false;

  const isEmpty = state.doc.childCount === 1 && state.doc.firstChild!.content.size === 0;
  if (isEmpty && pasted.children.some((node) => node.type !== nodes.paragraph)) {
    // Kept exactly as it was pasted.
    onWhole(text.trimEnd());
    return true;
  }
  let content = pasted.content;
  if (isPlain(pasted)) {
    // Markdown would join these lines, but here they are expected to stay lines.
    content = Fragment.from(
      text.trim().split(/\n\s*\n/).map((part) => {
        const lines = part.split("\n").flatMap((each, index) => {
          const [paragraph] = markdownToDoc(each.trim()).children;
          return [...(index > 0 ? [nodes.hard_break!.create()] : []), ...(paragraph?.children ?? [])];
        });
        return nodes.paragraph!.create(null, lines);
      }),
    );
  } else if (pasted.lastChild!.content.size === 0) {
    content = Fragment.from(pasted.children.slice(0, -1));
  }
  const isOpen = (node: Node | null) => (node?.type === nodes.paragraph ? 1 : 0);
  const slice = new Slice(content, isOpen(content.firstChild), isOpen(content.lastChild));
  view.dispatch(state.tr.replaceSelection(slice).scrollIntoView());
  return true;
}
