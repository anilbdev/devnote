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
  return markdown.render(unwrap(source));
}

/**
 * AI answers are sometimes one big code block marked as markdown. Showing that as code
 * would show the markdown syntax, so the text inside is rendered instead.
 */
function unwrap(source: string): string {
  const [whole, ...others] = markdown.parse(source, {});
  const isWrapped = whole?.type === "fence" && others.length === 0;
  return isWrapped && /^(markdown|md)$/i.test(whole.info.trim()) ? whole.content : source;
}
