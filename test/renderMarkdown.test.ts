import { describe, expect, it } from "vitest";
import { isBareCode } from "../webview/highlight";
import { renderMarkdown } from "../webview/renderMarkdown";

describe("renderMarkdown", () => {
  it("renders headings, lists and tables", () => {
    const html = renderMarkdown("# A\n\n- b\n\n| c |\n| - |\n| d |");
    for (const tag of ["<h1>A</h1>", "<li>b</li>", "<td>d</td>"]) expect(html).toContain(tag);
  });

  it("adds a copy button to every kind of code block, and to nothing else", () => {
    const buttons = (source: string) => renderMarkdown(source).split('class="copy"').length - 1;
    expect(buttons("```\na\n```\n\ntext\n\n    b\n\n- c\n\n  ```js\n  d\n  ```")).toBe(3);
    expect(buttons("import os\nprint(os.name)")).toBe(1);
    expect(buttons("Only `inline` code")).toBe(0);
  });

  it("highlights code in a known language", () => {
    expect(renderMarkdown("```ts\nconst a = 1;\n```")).toContain('class="hljs-keyword">const');
  });

  it.each(["python", "Python", "py", "python3", "Python 3.12", "{python}", "python:main.py", ""])(
    "highlights Python labelled %j",
    (label) => {
      const html = renderMarkdown(`\`\`\`${label}\nfor i in range(10):\n    print("a")\n\`\`\``);
      expect(html).toContain('class="hljs-keyword">for');
      expect(html).toContain('class="hljs-string"');
    },
  );

  it("shows code pasted without a code block as code, with its indentation", () => {
    for (const code of [
      'import os\n\n# Read it\ndef load(path):\n    with open(path) as f:\n        return f.read()',
      'x = 5\nif x > 3:\n    print("big")',
      'const a = await fetch("/x");\nif (a.ok) {\n  console.log(a);\n}',
    ]) {
      const html = /<pre>.*<\/pre>/s.exec(renderMarkdown(code))![0];
      expect(html).toMatch(/^<pre><code>.*hljs-/s);
      expect(html.replace(/<[^>]+>/g, "").replaceAll("&quot;", '"').replaceAll("&gt;", ">")).toBe(code);
    }
  });

  it.each([
    "The login fails after an hour.\nRestarting helps.",
    "# Notes\n\nFor each user, do this:\n\n    x = 1",
    "# Setup\n\n- import the file\n- print(it)",
    "Steps:\nimport the data (all of it)\nreturn to the page;",
    "**x** = 5\n`y` = 6",
    "Total = 5 apples\nWe should buy more of them.\nReturn the rest.",
    "Hi team,\nif this fails:\ncall me (Anna)",
    "# One\n# Two\n# Three",
    "```python\nx = 1\ny = 2\n```",
    "Use this:\n```\nimport os\nprint(os)\n```",
  ])("keeps markdown and prose as they are: %j", (source) => {
    expect(isBareCode(source)).toBe(false);
  });

  it("leaves text without a label uncoloured when it is not clearly code", () => {
    expect(renderMarkdown("```\nToken refresh fails after an hour\n```")).not.toContain("hljs-");
    expect(renderMarkdown("```\nsrc/\n  app.ts\n  main.ts\n```")).not.toContain("hljs-");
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
    "```\n<script>alert(1)</script>\n```",
    "import a;\nlet b = '<script>alert(1)</script>';",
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
