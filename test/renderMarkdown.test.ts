import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../webview/renderMarkdown";

describe("renderMarkdown", () => {
  it("renders headings, lists and tables", () => {
    const html = renderMarkdown("# A\n\n- b\n\n| c |\n| - |\n| d |");
    for (const tag of ["<h1>A</h1>", "<li>b</li>", "<td>d</td>"]) expect(html).toContain(tag);
  });

  it("highlights code in a known language", () => {
    expect(renderMarkdown("```ts\nconst a = 1;\n```")).toContain('class="hljs-keyword">const');
  });

  it("shows code in an unknown language, such as Mermaid, as it is", () => {
    const html = renderMarkdown("```mermaid\ngraph TD; A-->B\n```");
    expect(html).toContain("graph TD; A--&gt;B");
  });

  it("renders an answer that is wrapped in a markdown code block", () => {
    expect(renderMarkdown("```markdown\n# A\n```\n")).toContain("<h1>A</h1>");
    expect(renderMarkdown("Use this:\n\n```markdown\n# A\n```")).not.toContain("<h1>");
  });

  it.each([
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    "```html\n<script>alert(1)</script>\n```",
    "```nope\n<script>alert(1)</script>\n```",
    '```"><script>alert(1)</script>\ncode\n```',
    '![<script>alert(1)</script>](https://a.b/"onerror="alert(1))',
  ])("never lets HTML through: %s", (source) => {
    expect(renderMarkdown(source)).not.toMatch(/<(script|img)/i);
  });

  it("does not make links that run scripts", () => {
    expect(renderMarkdown("[a](javascript:alert(1)) [b](vbscript:x)")).not.toContain("<a");
  });

  it("turns an image on a website into a link, and keeps one stored in the note", () => {
    expect(renderMarkdown("![Plan](https://a.b/c.png)")).toContain('<a href="https://a.b/c.png">Plan</a>');
    expect(renderMarkdown("![Dot](data:image/png;base64,AAAA)")).toContain("<img ");
  });
});
