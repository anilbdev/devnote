import hljs from "highlight.js/lib/common";
import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({
  // HTML in a note is shown as text, so nothing in it can run.
  html: false,
  linkify: true,
  highlight: (code, language) =>
    hljs.getLanguage(language) ? hljs.highlight(code, { language }).value : "",
});

// Notes load nothing from the internet, so an image on a website becomes a link to it.
const showImage = markdown.renderer.rules.image!;
markdown.renderer.rules.image = (tokens, index, options, env, self) => {
  const token = tokens[index]!;
  const source = String(token.attrGet("src"));
  if (source.startsWith("data:")) return showImage(tokens, index, options, env, self);
  const { escapeHtml } = markdown.utils;
  return `<a href="${escapeHtml(source)}">${escapeHtml(token.content || "Image")}</a>`;
};

/** Returns HTML that is safe to put on the page. */
export function renderMarkdown(source: string): string {
  return markdown.render(source);
}
