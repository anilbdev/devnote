/** What a text block puts on the clipboard for other apps, such as Word, Gmail and Teams. */
import { DOMSerializer, type Fragment, type Node } from "prosemirror-model";
import { lineAttributes, lineNumbers, schema } from "./richText";

/** Shades for white paper, as other apps don't know ours. The same as the light ones in main.css. */
export const ON_WHITE: { [kind: string]: { [name: string]: string } } = {
  color: { red: "#b3261e", orange: "#8f4700", green: "#1b6b2a", blue: "#0b57b0", purple: "#7a2fa0" },
  highlight: { yellow: "#ffe873", green: "#b5ebba", blue: "#bcdcff", pink: "#ffcade" },
};

/** Lines are meant to sit close together and keep their spaces. */
const LINE_STYLE = "margin: 0; white-space: pre-wrap";

const inline = DOMSerializer.fromSchema(schema);

/**
 * Writes lines as ordinary paragraphs, headings and lists. The data attributes let a text block
 * read back exactly what was copied.
 */
class CopySerializer extends DOMSerializer {
  serializeFragment(fragment: Fragment, options: { document?: Document } = {}, target?: HTMLElement | DocumentFragment) {
    if (fragment.firstChild?.type !== schema.nodes.line) return inline.serializeFragment(fragment, options, target);
    const page = options.document ?? document;
    const out = target ?? page.createDocumentFragment();
    const doc = schema.node("doc", null, fragment);
    const numbers = lineNumbers(doc);
    /** The lists that are open, one for each level. */
    let lists: HTMLElement[] = [];

    doc.forEach((line, _position, index) => {
      const { list, indent, heading } = line.attrs;
      const element = page.createElement(list ? "li" : heading ? `h${heading}` : "p");
      element.setAttribute("data-line", "");
      for (const [name, value] of Object.entries(lineAttributes(line.attrs as never))) element.setAttribute(name, value);
      element.style.cssText = LINE_STYLE;
      if (line.content.size > 0) element.append(inlineContent(line, page));
      else element.append(page.createElement("br"));
      if (!list) {
        lists = [];
        out.append(element);
        return;
      }

      lists.length = Math.min(lists.length, indent + 1);
      const tag = list === "bullet" ? "ul" : "ol";
      if (lists.length === indent + 1 && lists[indent]!.localName !== tag) lists.length = indent;
      while (lists.length <= indent) {
        const isLast = lists.length === indent;
        const opened = page.createElement(isLast ? tag : "ul");
        opened.style.margin = "0";
        const first = numbers[index];
        if (isLast && first !== undefined && first !== 1) opened.setAttribute("start", String(first));
        // Beside the items rather than in one, so that every item is a single line when read back.
        (lists.at(-1) ?? out).append(opened);
        lists.push(opened);
      }
      lists[indent]!.append(element);
    });
    return out;
  }
}

function inlineContent(line: Node, page: Document) {
  const content = inline.serializeFragment(line.content, { document: page });
  for (const element of (content as DocumentFragment).querySelectorAll<HTMLElement>("[data-color], [data-highlight]")) {
    const { color, highlight } = element.dataset;
    if (color) element.style.color = ON_WHITE.color![color] ?? "";
    // A mark without a colour of ours would be yellow.
    else element.style.background = ON_WHITE.highlight![highlight!] ?? "none";
  }
  return content;
}

export const copySerializer = new CopySerializer(inline.nodes, inline.marks);
