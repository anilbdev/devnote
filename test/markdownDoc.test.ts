import type { Node } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { docToMarkdown, markdownToDoc, schema, takeSource, wereTogether } from "../webview/markdownDoc";

const answer = readFileSync("test/e2e/ai-answer.md", "utf8").trimEnd();
const kinds = (doc: Node) => doc.children.map((node) => node.type.name);

/** Types text right after the given words. */
function typeAfter(doc: Node, words: string, typed: string): Node {
  let at = -1;
  doc.descendants((node, position) => {
    const index = node.text?.indexOf(words) ?? -1;
    if (at < 0 && index >= 0) at = position + index + words.length;
  });
  expect(at).toBeGreaterThan(0);
  return EditorState.create({ doc }).tr.insertText(typed, at).doc;
}

describe("markdown as an editable document", () => {
  it.each([
    answer,
    "# A\ntext right below\n* star list\n* two\n\n\n\n1) one\n2) two\n",
    "Title\n=====\n\n***\n\n~~~js\nlet a;\n~~~\n\n    indented code",
    "See [docs][1] and [more].\n\n[1]: https://a.b/c\n[more]: https://a.b/d \"T\"",
    "|a|b|\n|:-|-:|\n|1|2|\nend",
    "\n\n  text  \nnext line\n\n",
    "[](#place)\n# A\n\n[](#b) c",
    "import os\n\ndef a():\n    return os.name",
    "",
  ])("writes back exactly what it read: %j", (source) => {
    expect(docToMarkdown(markdownToDoc(source)).trimEnd()).toBe(source.replace(/^\n+/, "").trimEnd());
  });

  it("changes only the part that was edited", () => {
    const source = "* a\n* b\n\nSome *text* here\nand there.\n\n\n| a | b |\n|--|--|\n| 1 | 2 |\n\n1) x";
    const edited = typeAfter(markdownToDoc(source), "1", "0 **|** _");
    expect(docToMarkdown(edited)).toBe(
      "* a\n* b\n\nSome *text* here\nand there.\n\n| a | b |\n| --- | --- |\n| 10 \\*\\*\\|\\*\\* \\_ | 2 |\n\n1) x",
    );
  });

  it("keeps the addresses of links as source, so that no edit loses them", () => {
    const doc = markdownToDoc("See [docs][1] now.\n\n[1]: https://a.b/c");
    expect(kinds(doc)).toEqual(["paragraph", "source", "paragraph"]);
    expect(docToMarkdown(typeAfter(doc, "now", "!"))).toBe(
      "See [docs](https://a.b/c) now!.\n\n[1]: https://a.b/c",
    );
  });

  it("puts a blank line between parts that were not next to each other before", () => {
    const doc = markdownToDoc("# A\nbelow\n\nother");
    const without = schema.node("doc", null, [doc.child(2), doc.child(1)]);
    expect(docToMarkdown(without)).toBe("other\n\nbelow");
  });

  it("drops the block around a wrapped answer only when it is edited", () => {
    expect(docToMarkdown(typeAfter(markdownToDoc("```markdown\n# A\n\nb\n```"), "b", "c"))).toBe("# A\n\nbc");
  });

  it("puts a code block around bare code when it is edited", () => {
    const doc = markdownToDoc("import os\n\ndef a():\n    return 1");
    expect(docToMarkdown(typeAfter(doc, "return 1", "0"))).toBe(
      "```\nimport os\n\ndef a():\n    return 10\n```",
    );
  });

  it("writes a table with formatting, alignment and lines in a cell", () => {
    const { strong } = schema.marks;
    const cell = (type: string, content: Node[], align: string | null = null) =>
      schema.node(type, { align }, content);
    const table = schema.node("table", null, [
      schema.node("table_row", null, [
        cell("table_header", [schema.text("a|b")], "right"),
        cell("table_header", []),
      ]),
      schema.node("table_row", null, [
        cell("table_cell", [schema.text("x", [strong!.create()]), schema.node("hard_break"), schema.text("y")]),
        cell("table_cell", []),
      ]),
    ]);
    const source = docToMarkdown(schema.node("doc", null, [table]));
    expect(source).toBe("| a\\|b |  |\n| --: | --- |\n| **x** y |  |");
    expect(kinds(markdownToDoc(source))).toEqual(["table", "paragraph"]);
  });

  it("takes over the source after a change from outside", () => {
    const doc = markdownToDoc("a\n\n- b");
    const next = markdownToDoc("a\n\n* b");
    takeSource(doc, next);
    expect(docToMarkdown(doc)).toBe("a\n\n* b");
  });

  it("knows only the lists that were together in the note", () => {
    const doc = markdownToDoc("- a\n\n* b\n\ntext\n\n- c");
    expect(wereTogether(doc.child(0), doc.child(1))).toBe(true);
    expect(wereTogether(doc.child(1), doc.child(3))).toBe(false);
  });

  it("reads back what it wrote, for many made-up documents", () => {
    let seed = 1;
    const random = (below: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    const pick = <T,>(from: T[]): T => from[random(from.length)]!;
    const words = ["a", "# b", "1. c", "- d", "*e*", "_f_", "`g`", "|", "\\", "<b>", "[x](y)", "+ h", "> i", "~~j~~", "===", "---", "&amp;", "2) k", "```", "!", "a_b_c"];
    const marks = ["strong", "em", "strike", "code"];
    const inline = () =>
      Array.from({ length: 1 + random(3) }, () => {
        const mark = random(3) === 0 ? [schema.mark(pick(marks))] : [];
        return schema.text(mark.length ? "word" : ` ${pick(words)} ${pick(words)} `, mark);
      });
    // Spaces at the ends of a line mean nothing in markdown.
    const trimmed = (type: string, attrs?: object) =>
      schema.node(type, attrs, [schema.text(pick(words)), ...inline(), schema.text(" end")]);
    const item = () => schema.node("list_item", null, [trimmed("paragraph")]);
    const row = (type: string) => schema.node("table_row", null, [trimmed(type), trimmed(type)]);
    const make: (() => Node)[] = [
      () => trimmed("paragraph"),
      () => trimmed("heading", { level: 1 + random(6) }),
      () => schema.node("bullet_list", null, [item(), item()]),
      () => schema.node("ordered_list", { order: 1 + random(20) }, [item(), item()]),
      () => schema.node("blockquote", null, [trimmed("paragraph"), trimmed("paragraph")]),
      () => schema.node("code_block", { params: pick(["", "js"]) }, [schema.text("```\n  a | b\n")]),
      () => schema.node("table", null, [row("table_header"), row("table_cell")]),
      () => schema.node("horizontal_rule"),
    ];
    const wrong: string[] = [];
    for (let n = 0; n < 2000; n++) {
      const parts: Node[] = [];
      while (parts.length < 4) {
        const part = pick(make)();
        // The editor joins two lists of the same kind.
        if (part.type !== parts.at(-1)?.type) parts.push(part);
      }
      const source = docToMarkdown(schema.node("doc", null, parts));
      const again = markdownToDoc(source).children.filter((node) => node.content.size > 0 || node.type.name === "horizontal_rule");
      const text = (nodes: readonly Node[]) => nodes.map((node) => `${node.type.name}: ${node.textContent.replace(/\s+/g, " ").trim()}`);
      if (JSON.stringify(text(parts)) !== JSON.stringify(text(again))) wrong.push(source);
    }
    expect(wrong.slice(0, 3)).toEqual([]);
  });
});
