/**
 * Drives the extension in a real VS Code window.
 * Set VSCODE_PATH to the VS Code program (the Electron binary, not the `code` script).
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron } from "playwright-core";

const { VSCODE_PATH } = process.env;
if (!VSCODE_PATH) throw new Error("Set VSCODE_PATH to the VS Code program.");

const root = path.resolve(import.meta.dirname, "../..");
const shots = path.join(root, "test-results");
const work = await mkdtemp(path.join(tmpdir(), "kkn-"));
const example = await readFile(path.join(root, "examples/login-flow.kkn"), "utf8");
const fileIn = (name) => path.join(work, "notes", name);
const readNote = async (name) => JSON.parse(await readFile(fileIn(name), "utf8"));
const drawn = (note) => note.blocks.at(-1).data.elements.filter((element) => !element.isDeleted);

await mkdir(shots, { recursive: true });
await mkdir(path.join(work, "notes"));
await mkdir(path.join(work, "user/User"), { recursive: true });
async function setSettings(extra) {
  const settings = {
    "workbench.startupEditor": "none",
    "security.workspace.trust.enabled": false,
    "telemetry.telemetryLevel": "off",
    "update.mode": "none",
    "window.restoreWindows": "none",
    "chat.disableAIFeatures": true,
    "files.simpleDialog.enable": true,
    ...extra,
  };
  await writeFile(path.join(work, "user/User/settings.json"), JSON.stringify(settings));
}
await setSettings({});

const running = new Set();

async function launch(name) {
  const app = await _electron.launch({
    executablePath: VSCODE_PATH,
    args: [
      "--no-sandbox",
      "--disable-gpu",
      "--skip-welcome",
      "--skip-release-notes",
      `--extensions-dir=${work}/extensions`,
      `--user-data-dir=${work}/user`,
      `--extensionDevelopmentPath=${root}`,
      fileIn(name),
    ],
  });
  running.add(app);
  app.context().setDefaultTimeout(8000);
  app.on("close", () => running.delete(app));
  const window = await app.firstWindow();
  const requests = [];
  const problems = [];
  // Only what the editor page asks for. VS Code itself also goes online.
  app.context().on("request", (request) => {
    if (!request.serviceWorker() && request.frame() !== window.mainFrame()) requests.push(request);
  });
  window.on("console", (message) => {
    // Blocked on purpose: Excalidraw's spare copies of fonts on the internet, and a step
    // that makes the fonts inside previews smaller but needs permission to run any code.
    const text = message.text();
    if (/Content Security Policy/.test(text) && !/esm\.sh.*fonts|^Skipped glyph subsetting/.test(text)) problems.push(text);
  });
  return { app, window, requests, problems };
}

/** The editor page sits in a frame inside a frame. */
async function editorFrame(window, selector) {
  for (let tries = 0; tries < 150; tries++) {
    for (const frame of window.frames()) {
      if (await frame.locator(selector).count().catch(() => 0)) return frame;
    }
    await window.waitForTimeout(100);
  }
  throw new Error(`No editor frame showed ${selector}`);
}

async function until(check, what) {
  for (let tries = 0; tries < 80; tries++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`Timed out: ${what}, last result ${await check()}`);
}

const textBlock = '[aria-label="Text block"]';
const canvas = "canvas.interactive";
const isDirty = async (window) => (await window.locator(".tab.active.dirty").count()) > 0;
const texts = (note) => note.blocks.filter((block) => block.type === "text").map((block) => block.content.join("\n"));

async function drawBox(window, frame, key, x, y) {
  await frame.locator(canvas).click({ position: { x: 800, y: 540 } });
  await window.keyboard.press(key);
  const area = await frame.locator(canvas).boundingBox();
  await window.mouse.move(area.x + x, area.y + y);
  await window.mouse.down();
  await window.mouse.move(area.x + x + 160, area.y + y + 90, { steps: 5 });
  await window.mouse.up();
}

const preview = (frame) => frame.locator(".preview img");

async function openDiagram(frame) {
  await frame.getByLabel(/^Edit diagram/).click();
  await frame.locator(canvas).waitFor();
}

async function save(window) {
  await window.keyboard.press("Control+s");
  await until(async () => !(await isDirty(window)), "saved");
}

async function runCommand(window, search, title) {
  await window.keyboard.press("Control+Shift+p");
  const input = window.locator(".quick-input-widget input[type=text]");
  await input.waitFor();
  await input.fill(`>${search}`);
  await window.locator(".quick-input-list .monaco-list-row", { hasText: title }).first().click();
}

const EXAMPLE_SHAPE = {
  id: "r", type: "rectangle", x: 0, y: 0, width: 200, height: 100, angle: 0, strokeColor: "#1e1e1e",
  backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100,
  groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false,
  boundElements: null, updated: 1, link: null, locked: false,
};

const tests = {
  async "write a text note from start to finish"() {
    await writeFile(fileIn("start.kkn"), "");
    let { app, window } = await launch("start.kkn");
    await editorFrame(window, "input.title");
    await window.keyboard.press("Control+Shift+p");
    const dialog = window.locator(".quick-input-widget input[type=text]");
    await dialog.waitFor();
    await dialog.fill(">Kurukkan Notes: New Note");
    await window.locator(".quick-input-list .focused", { hasText: "New Note" }).waitFor();
    await window.keyboard.press("Enter");
    await until(async () => /untitled\.kkn/.test(await dialog.inputValue()), "save dialog");
    await dialog.fill(fileIn("text.kkn"));
    await window.waitForTimeout(500);
    await window.keyboard.press("Enter");
    await window.locator(".tab.active", { hasText: "text.kkn" }).waitFor();
    await until(async () => (await readFile(fileIn("text.kkn"), "utf8").catch(() => "")) !== "", "created");
    await window.waitForTimeout(1500);
    // The first note's frame is hidden, not gone.
    let frame;
    for (const each of window.frames()) {
      const title = each.locator("input.title");
      if ((await title.count().catch(() => 0)) && (await title.isVisible())) frame = each;
    }

    await frame.locator("input.title").fill("My day");
    await frame.getByText("+ Text").click();
    await window.keyboard.type("first\n  indented <b>\ttab");
    await frame.getByText("+ Text").last().click();
    await window.keyboard.type("second");
    await save(window); // Before the page's own delay has passed.
    let note = await readNote("text.kkn");
    assert.equal(note.title, "My day");
    assert.deepEqual(texts(note), ["first\n  indented <b>\ttab", "second"]);

    const second = frame.locator(".block").nth(1);
    await second.hover();
    await second.getByLabel("Move up").click();
    await save(window);
    assert.deepEqual(texts(await readNote("text.kkn")), ["second", "first\n  indented <b>\ttab"]);

    await frame.locator(".block").nth(1).hover();
    await frame.locator(".block").nth(1).getByLabel("Delete").click();
    await until(async () => (await frame.locator(".block").count()) === 1, "deleted");
    await window.keyboard.press("Control+z");
    await until(async () => (await frame.locator(".block").count()) === 2, "undo delete");
    await window.keyboard.press("Control+Shift+z");
    await until(async () => (await frame.locator(".block").count()) === 1, "redo delete");
    await window.keyboard.press("Control+z");
    await until(async () => (await frame.locator(".block").count()) === 2, "undo again");

    // Typing followed at once by undo removes that typing and nothing else.
    const area = frame.locator(textBlock).first();
    await area.click();
    // Without a pause, the editor can miss a key that moves the cursor just after a click.
    await window.waitForTimeout(1000);
    await window.keyboard.press("Home");
    await window.waitForTimeout(300);
    await window.keyboard.type("abc");
    await window.waitForTimeout(500);
    await window.keyboard.type("XYZ");
    await window.keyboard.press("Control+z");
    let now;
    await until(async () => (now = await area.innerText()) === "abcsecond", "undo typing").catch((error) => {
      throw new Error(`${error.message}: ${JSON.stringify(now)}`);
    });
    assert.equal(await area.evaluate(() => getSelection().focusOffset), 3, "cursor stays put");
    await window.screenshot({ path: path.join(shots, "text.png") });
    await save(window);
    const saved = await readFile(fileIn("text.kkn"), "utf8");
    assert.deepEqual(texts(JSON.parse(saved)), ["abcsecond", "first\n  indented <b>\ttab"]);
    await app.close();

    ({ app, window } = await launch("text.kkn"));
    frame = await editorFrame(window, textBlock);
    assert.equal(await frame.locator(textBlock).last().innerText(), "first\n  indented <b>\ttab");
    assert.equal(await isDirty(window), false, "reopening must not change the note");
    assert.equal(await readFile(fileIn("text.kkn"), "utf8"), saved);
    await app.close();
  },

  async "paste an AI answer as one markdown block"() {
    await writeFile(fileIn("paste.kkn"), "");
    const { app, window, problems } = await launch("paste.kkn");
    const frame = await editorFrame(window, "input.title");
    const answer = await readFile(path.join(root, "test/e2e/ai-answer.md"), "utf8");
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), answer);
    await frame.locator("#root").click({ position: { x: 300, y: 400 } });
    await window.keyboard.press("Control+v");
    const markdown = frame.locator(".markdown");
    await markdown.waitFor();
    await save(window);
    let { blocks } = await readNote("paste.kkn");
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].type, "markdown");
    assert.equal(blocks[0].content.join("\n"), answer.trimEnd());
    assert.ok((await frame.locator(".hljs-keyword").count()) > 5, "code is highlighted");
    assert.equal(await frame.locator(".markdown table").count(), 1);
    assert.equal(await frame.locator(".markdown script, .markdown img").count(), 0);
    assert.equal(await frame.evaluate(() => window.hacked), undefined, "no scripts ran");
    assert.deepEqual(problems, [], "nothing even tried to load");
    await frame.evaluate(() => window.scrollTo(0, 0));
    await window.screenshot({ path: path.join(shots, "markdown.png") });

    // Click to edit, then click a button further down: it must still get the click.
    await markdown.click({ position: { x: 200, y: 30 } });
    const source = frame.getByLabel("Markdown text");
    await source.waitFor();
    await window.waitForTimeout(1000);
    await window.keyboard.press("Control+Home");
    await window.keyboard.type("Edited. ");
    await frame.locator(".add.always").getByText("+ Text").click();
    await until(async () => (await source.count()) === 0, "source closes");
    await until(async () => (await frame.getByLabel("Text block").count()) === 1, "click got through");
    assert.match(await markdown.innerText(), /^Edited\. Why/);

    // Pasting while typing in a text block stays in that block.
    await app.evaluate(({ clipboard }) => clipboard.writeText("a **b**"));
    await window.keyboard.press("Control+v");
    await save(window);
    ({ blocks } = await readNote("paste.kkn"));
    assert.deepEqual(blocks.map((block) => block.type), ["markdown", "text"]);
    assert.deepEqual(blocks[1].content, ["a **b**"]);
    assert.equal(blocks[0].content[0], "## Edited. Why the token refresh fails");

    // The move button works while the source is open, and Escape closes it.
    await markdown.click({ position: { x: 200, y: 30 } });
    await source.waitFor();
    await frame.locator(".block", { has: source }).getByLabel("Move down").click();
    await save(window);
    ({ blocks } = await readNote("paste.kkn"));
    assert.deepEqual(blocks.map((block) => block.type), ["text", "markdown"]);
    await app.close();
  },

  async "lists and formatting in a text block"() {
    await writeFile(fileIn("rich.kkn"), "");
    const { app, window } = await launch("rich.kkn");
    const frame = await editorFrame(window, "input.title");
    await frame.getByText("+ Text").click();
    const { keyboard } = window;
    const sideBar = async () => window.locator(".part.sidebar").isVisible();
    const before = await sideBar();
    await keyboard.type("1. one\ntwo\n\n- dot\n");
    await keyboard.press("Tab");
    await keyboard.type("inner\n\n\nplain ");
    for (const [key, word] of [["Control+b", "bold"], ["Control+i", "italic"], ["Control+Alt+x", "struck"]]) {
      await keyboard.press(key);
      await keyboard.type(word);
      await keyboard.press(key);
      await keyboard.type(" ");
    }
    await keyboard.type("end\n2. ");
    await keyboard.press("Backspace"); // Brings back "2. " as typed.
    await keyboard.type("literal");
    await save(window);
    const note = await readNote("rich.kkn");
    assert.deepEqual(note.blocks[0].content, [
      { list: "ordered", text: "one" },
      { list: "ordered", text: "two" },
      { list: "bullet", text: "dot" },
      { list: "bullet", indent: 1, text: "inner" },
      {
        text: [
          "plain ", { text: "bold", bold: true }, " ", { text: "italic", italic: true }, " ",
          { text: "struck", strike: true }, " end",
        ],
      },
      "2. literal",
    ]);
    assert.equal(note.version, 2);
    assert.equal(await sideBar(), before, "the shortcuts did not reach VS Code");
    await frame.locator(".bar").getByLabel("Bold", { exact: true }).waitFor();
    await window.screenshot({ path: path.join(shots, "rich.png") });
    await keyboard.press("Control+Shift+X");
    await until(async () => (await frame.locator(".bar").count()) === 0, "toolbar hidden");

    // Undo through the file, then redo, gives the same text.
    await window.waitForTimeout(400);
    await keyboard.press("Control+a");
    await keyboard.press("Control+b");
    await until(async () => (await frame.locator(`${textBlock} strong`).count()) >= 6, "all bold");
    await keyboard.press("Control+z");
    await until(async () => (await frame.locator(`${textBlock} strong`).count()) === 1, "undo bold");
    await save(window);
    assert.deepEqual((await readNote("rich.kkn")).blocks, note.blocks);

    // Copied within the note, formatting stays.
    await keyboard.press("Control+a");
    await keyboard.press("Control+c");
    await frame.getByText("+ Text").last().click();
    await keyboard.press("Control+v");
    await save(window);
    const { blocks } = await readNote("rich.kkn");
    assert.deepEqual(blocks[1].content, blocks[0].content);
    await app.close();
  },

  async "headings and colours, kept when copied to other apps"() {
    await writeFile(fileIn("colours.kkn"), "");
    const { app, window, problems } = await launch("colours.kkn");
    const frame = await editorFrame(window, "input.title");
    const { keyboard } = window;
    const press = async (...keys) => {
      for (const key of keys) await keyboard.press(key);
    };
    const button = (name) => frame.locator(".bar").getByLabel(name, { exact: true });
    const pick = async (menu, choice) => {
      await button(menu).click();
      await button(choice).click();
      assert.equal(await frame.locator(".popup").count(), 0, "the menu closes");
    };
    const copied = async () => {
      await app.evaluate(({ clipboard }) => clipboard.clear());
      await press("Control+c");
      let html;
      await until(async () => (html = await app.evaluate(({ clipboard }) => clipboard.readHTML())) !== "", "copied");
      return html;
    };

    await frame.getByText("+ Text").click();
    await button("Heading").waitFor(); // Without any shortcut.
    await pick("Heading", "Large heading");
    await keyboard.type("Plan\nserver ");
    await pick("Text colour", "Red");
    await keyboard.type("down");
    await pick("Text colour", "Normal colour");
    await keyboard.type(" since ");
    // With the keyboard only.
    await button("Highlight").focus();
    await press("Enter", "ArrowRight", "Enter");
    await keyboard.type("nine");
    await button("Highlight").click();
    await press("Escape"); // Closes the menu, and typing goes on.
    assert.equal(await frame.locator(".popup").count(), 0);
    await pick("Highlight", "No highlight");
    await keyboard.type("\n1. ask\n");
    await press("Tab");
    await keyboard.type("Ann");
    const content = [
      { heading: 1, text: "Plan" },
      { text: ["server ", { text: "down", color: "red" }, " since ", { text: "nine", highlight: "green" }] },
      { list: "ordered", text: "ask" },
      { list: "ordered", indent: 1, text: "Ann" },
    ];
    await save(window);
    let note = await readNote("colours.kkn");
    assert.deepEqual([note.version, note.blocks[0].content], [3, content]);

    // Other apps get real colours, headings and lists, in shades for white paper.
    await press("Control+a");
    await window.screenshot({ path: path.join(shots, "colours.png") });
    const html = await copied();
    assert.match(html, /<h1[^>]*>Plan<\/h1>/);
    assert.match(html, /<span[^>]*color: rgb\(179, 38, 30\);[^>]*>down</);
    assert.match(html, /<mark[^>]*background: rgb\(181, 235, 186\);[^>]*>nine</);
    assert.match(html, /<ol[^>]*><li[^>]*>ask<\/li><ol[^>]*><li[^>]*>Ann</);
    assert.equal(
      await app.evaluate(({ clipboard }) => clipboard.readText()).then((text) => text.replaceAll("\r", "")),
      "Plan\nserver down since nine\n1. ask\n   1. Ann",
    );

    // Pasted into another text block, nothing is lost.
    await frame.getByText("+ Text").last().click();
    await press("Control+v");
    await save(window);
    note = await readNote("colours.kkn");
    assert.deepEqual(note.blocks[1].content, content);

    // View shows the same, copies the same colours, and changes nothing.
    await frame.locator(".switch").getByText("View").click();
    await frame.locator(".view .text [data-color=red]").first().waitFor();
    await frame.evaluate(() => getSelection().selectAllChildren(document.querySelector(".text")));
    assert.match(await copied(), /<span[^>]*color: rgb\(179, 38, 30\);[^>]*>down</);
    await until(() => frame.evaluate(() => !("copying" in document.body.dataset)), "colours are back");
    await window.screenshot({ path: path.join(shots, "colours-view.png") });
    assert.equal(await isDirty(window), false);
    assert.deepEqual(problems, []);
    await app.close();
  },

  async "paste into a new markdown block shows the preview"() {
    await writeFile(fileIn("cell.kkn"), "");
    const { app, window } = await launch("cell.kkn");
    const frame = await editorFrame(window, "input.title");
    const source = frame.getByLabel("Markdown text");
    await app.evaluate(({ clipboard }) => clipboard.writeText("## Title\n\n- a"));
    await frame.getByText("+ Markdown").click();
    await source.waitFor();
    await window.keyboard.press("Control+v");
    await frame.locator(".markdown h2").waitFor();
    assert.equal(await source.count(), 0);

    await frame.locator(".markdown").click();
    await window.waitForTimeout(1000);
    await window.keyboard.press("End");
    await window.keyboard.type("bc");
    await frame.getByLabel("Done").click();
    await until(async () => (await frame.locator(".markdown li").innerText()) === "abc", "preview button");
    await save(window);
    assert.deepEqual((await readNote("cell.kkn")).blocks[0].content, ["## Title", "", "- abc"]);
    await app.close();
  },

  async "code pasted without a code block shows as code, in line with other blocks"() {
    await writeFile(fileIn("code.kkn"), "");
    const { app, window } = await launch("code.kkn");
    const frame = await editorFrame(window, "input.title");
    const code = "import os\n\ndef load(path):\n    with open(path) as f:\n        return f.read()";
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), code);
    await frame.getByText("+ Text").click();
    await frame.getByText("+ Markdown").last().click();
    await frame.getByLabel("Markdown text").waitFor();
    await window.keyboard.press("Control+v");
    const box = frame.locator(".markdown pre");
    await box.waitFor();
    assert.equal(await box.innerText(), code);
    assert.ok((await box.locator(".hljs-keyword").count()) >= 4, "coloured");
    const [text, shown] = [await frame.locator(textBlock).boundingBox(), await box.boundingBox()];
    assert.deepEqual([shown.x, shown.width], [text.x, text.width], "same edges as a text block");
    await save(window);
    assert.deepEqual((await readNote("code.kkn")).blocks[1].content, code.split("\n"), "the note keeps what was pasted");
    await app.close();
  },

  async "type, draw a table and format markdown without seeing markdown"() {
    await writeFile(fileIn("teams.kkn"), "");
    const { app, window, problems } = await launch("teams.kkn");
    const frame = await editorFrame(window, "input.title");
    const { keyboard } = window;
    const page = frame.getByLabel("Markdown text");
    const press = async (...keys) => {
      for (const key of keys) await keyboard.press(key);
    };
    const button = (name) => frame.locator(".bar").getByLabel(name, { exact: true });
    const source = async () => {
      await save(window);
      return (await readNote("teams.kkn")).blocks[0].content.join("\n");
    };
    const sideBar = () => window.locator(".part.sidebar").isVisible();
    const before = await sideBar();

    await frame.getByText("+ Markdown").click();
    await page.waitFor();
    await keyboard.type("## Plan\nThis is **bold** and `code`.\n");
    assert.equal(await button("Bold").count(), 0, "the toolbar is hidden at first");
    await press("Control+Shift+X");
    await button("Bold").waitFor();
    await button("Italic").click();
    await keyboard.type("slanted");
    await press("Control+i", "Control+Alt+x");
    await keyboard.type("gone");
    await press("Control+Alt+x", "Enter");
    await button("Bullet list").click();
    await keyboard.type("one\ntwo");
    await press("Enter", "Tab");
    await keyboard.type("inner");
    await press("Enter", "Enter", "Enter");
    assert.equal(await frame.locator(".markdown h2").innerText(), "Plan");
    assert.equal(await frame.locator(".markdown strong").innerText(), "bold");
    assert.equal(await frame.locator(".markdown li li").innerText(), "inner");

    // Draw a table by picking its size, then fill it in.
    await frame.getByLabel("Add a table").click();
    await frame.locator('[data-size="2x3"]').hover();
    await window.screenshot({ path: path.join(shots, "table-size.png") });
    await frame.locator('[data-size="2x3"]').click();
    assert.equal(await frame.locator(".markdown th").count(), 3);
    for (const text of ["Name", "Use", "Cost", "Disk", "a|b"]) {
      await keyboard.type(text);
      await press("Tab");
    }
    await press("Control+b");
    await keyboard.type("low");
    await press("Tab"); // Past the last cell, which adds a row.
    await keyboard.type("Net");
    await button("Add a column to the right").click();
    await frame.locator(".markdown th").nth(1).click();
    await keyboard.type("New");
    await window.waitForTimeout(300);
    await window.screenshot({ path: path.join(shots, "table.png") });
    assert.equal(
      await source(),
      [
        "## Plan", "", "This is **bold** and `code`.", "", "*slanted*~~gone~~", "",
        "- one", "- two", "  - inner", "",
        "| Name | New | Use | Cost |", "| --- | --- | --- | --- |",
        "| Disk |  | a\\|b | **low** |", "| Net |  |  |  |",
      ].join("\n"),
    );
    await frame.locator(".markdown th").nth(1).click();
    await button("Delete the column").click();
    await frame.locator(".markdown tr").last().locator("td").first().click();
    await button("Delete the row").click();

    // A list pasted into a cell stays in the cell, and undo brings back what was there.
    await app.evaluate(({ clipboard }) => clipboard.writeText("x\ny"));
    await frame.locator(".markdown td").first().click();
    await press("End", "Control+v");
    await until(async () => (await frame.locator(".markdown td").first().innerText()) === "Diskx y", "paste in a cell");
    await window.waitForTimeout(400);
    await press("Control+z");
    await until(async () => (await frame.locator(".markdown td").first().innerText()) === "Disk", "undo in a cell");

    // A code snippet with a language, below the table.
    await frame.locator(".ProseMirror > p").last().click();
    await button("Code snippet").click();
    await frame.getByLabel("Language").selectOption("python");
    await keyboard.type("def a():\n  return 1");
    await until(async () => (await frame.locator(".markdown pre .hljs-keyword").count()) === 2, "coloured");
    await press("Control+b"); // Means nothing in code, so neither the page nor VS Code acts.
    await button("Code snippet").click();
    assert.equal(await frame.locator(".ProseMirror > p br:not(.ProseMirror-trailingBreak)").count(), 1, "code became text, with its lines");
    await button("Code snippet").click();
    await frame.getByLabel("Language").selectOption("python");
    assert.match(await source(), /\| Disk \| a\\\|b \| \*\*low\*\* \|\n\n```python\ndef a\(\):\n {2}return 1\n```$/);

    // The source can still be seen and changed.
    await frame.locator(".bar").getByLabel("Edit as markdown").click();
    const area = frame.getByLabel("Markdown source");
    await area.waitFor();
    await press("Control+Home");
    await keyboard.type("# Top\n\n");
    await frame.locator(".bar").getByLabel("Edit as markdown").click();
    await page.waitFor();
    assert.equal(await frame.locator(".markdown h1").innerText(), "Top");
    await press("Escape");
    await until(async () => (await page.count()) === 0, "Escape finishes");
    assert.equal(await frame.locator(".markdown th").count(), 3);
    assert.equal(await sideBar(), before, "the shortcuts did not reach VS Code");
    assert.deepEqual(problems, []);
    await app.close();
  },

  async "editing one part of an answer leaves the rest as it was"() {
    const answer = (await readFile(path.join(root, "test/e2e/ai-answer.md"), "utf8")).trimEnd();
    const note = { type: "kurukkan-notes", version: 1, blocks: [{ id: "a", type: "markdown", content: answer.split("\n") }] };
    await writeFile(fileIn("answer.kkn"), JSON.stringify(note, null, 2));
    const { app, window, problems } = await launch("answer.kkn");
    const frame = await editorFrame(window, ".markdown");
    const page = frame.getByLabel("Markdown text");
    const place = () => frame.locator(".markdown pre").first().boundingBox();
    const before = await place();
    await frame.locator(".markdown td", { hasText: "Simple" }).click();
    await page.waitFor();
    const after = await place();
    assert.ok(Math.abs(before.y - after.y) < 2 && before.x === after.x, `nothing moves: ${before.y}, ${after.y}`);
    await window.waitForTimeout(600);
    assert.equal(await isDirty(window), false, "starting to edit changes nothing");
    await window.keyboard.press("End");
    await window.keyboard.type(" idea"); // In the cell that was clicked.
    await window.screenshot({ path: path.join(shots, "formatted.png") });
    await save(window);
    const expected = answer.replace("| Timer | Simple |", "| Timer | Simple idea |");
    const saved = async () => (await readNote("answer.kkn")).blocks[0].content.join("\n");
    await until(async () => (await saved()) !== answer, "saved the edit");
    assert.equal(await saved(), expected);
    await window.screenshot({ path: path.join(shots, "formatted.png") });

    await window.waitForTimeout(400);
    await window.keyboard.press("Control+z");
    await until(async () => !/idea/.test(await page.innerText()), "undo");
    await save(window);
    await until(async () => (await saved()) !== expected, "saved the undo");
    assert.equal(await saved(), answer);
    assert.deepEqual(problems, [], "nothing tried to load");
    await app.close();
  },

  async "a table from a web page or Teams stays a table"() {
    await writeFile(fileIn("html.kkn"), "");
    const { app, window } = await launch("html.kkn");
    const frame = await editorFrame(window, "input.title");
    await app.evaluate(({ clipboard }) =>
      clipboard.write({
        text: "A\tB\n1\t2",
        html: "<p>See <b>this</b></p><table><tr><td colspan=2>A</td></tr><tr><td><p>1</p></td><td>2</td></tr></table>",
      }),
    );
    await frame.getByText("+ Markdown").click();
    await frame.getByLabel("Markdown text").waitFor();
    await window.keyboard.press("Control+v");
    await until(async () => (await frame.locator(".markdown th").count()) === 2, "table");
    await save(window);
    assert.deepEqual((await readNote("html.kkn")).blocks[0].content, [
      "See **this**", "", "| A |  |", "| --- | --- |", "| 1 | 2 |",
    ]);
    await app.close();
  },

  async "typing survives an immediate switch to another tab"() {
    await writeFile(fileIn("switch.kkn"), example);
    const { app, window } = await launch("switch.kkn");
    const frame = await editorFrame(window, textBlock);
    await frame.locator(textBlock).click();
    await window.keyboard.press("Control+End");
    await window.keyboard.type("quick");
    await window.keyboard.press("Control+n");
    await window.locator(".tab.active", { hasText: "Untitled" }).waitFor();
    await window.locator(".tab", { hasText: "switch.kkn" }).click();
    const again = await editorFrame(window, textBlock);
    await until(async () => /quick$/.test(await again.locator(textBlock).innerText()), "text kept");
    await app.close();
  },

  async "draw, save at once, reopen"() {
    await writeFile(fileIn("draw.kkn"), example);
    let { app, window, requests, problems } = await launch("draw.kkn");
    let frame = await editorFrame(window, textBlock);
    await window.screenshot({ path: path.join(shots, "page.png") });
    await openDiagram(frame);
    await window.waitForTimeout(1500);
    assert.equal(await isDirty(window), false, "opening a diagram must not change the note");

    await drawBox(window, frame, "r", 250, 200);
    await window.keyboard.press("Control+s"); // Before the page's own delay has passed.
    await until(async () => drawn(await readNote("draw.kkn")).length === 1, "first save");

    await drawBox(window, frame, "o", 500, 200);
    await until(() => isDirty(window), "unsaved dot");
    await window.keyboard.press("Control+z");
    await window.waitForTimeout(600);
    await save(window);
    assert.equal(drawn(await readNote("draw.kkn")).length, 1, "undo removes one shape only");

    await drawBox(window, frame, "t", 300, 400);
    await window.keyboard.type("Hello offline");
    await window.keyboard.press("Escape");
    await frame.getByText("Done").click(); // Also before the delay.
    await preview(frame).waitFor();
    await window.screenshot({ path: path.join(shots, "preview.png") });
    await save(window);
    assert.equal(drawn(await readNote("draw.kkn")).length, 2, "text saved");
    const fonts = await frame.evaluate(() =>
      [...document.fonts].filter((font) => font.status === "loaded").map((font) => font.family),
    );
    assert.ok(fonts.includes("Excalifont"), `hand-drawn font loaded, got ${fonts}`);
    await app.close();

    const saved = await readFile(fileIn("draw.kkn"), "utf8");
    assert.deepEqual(JSON.parse(saved).blocks.slice(0, 2), JSON.parse(example).blocks.slice(0, 2));
    assert.deepEqual(problems, [], "nothing was blocked");
    const outside = requests
      .filter((request) => /^https?:/.test(request.url()) && !/vscode-(cdn|resource)/.test(request.url()))
      .filter((request) => request.failure()?.errorText !== "csp")
      .map((request) => request.url());
    assert.ok(requests.length > 0, "requests were recorded");
    assert.deepEqual(outside, [], "the page asked for nothing on the internet");

    ({ app, window } = await launch("draw.kkn"));
    frame = await editorFrame(window, textBlock);
    await openDiagram(frame);
    await window.waitForTimeout(1500);
    await window.screenshot({ path: path.join(shots, "reopened.png") });
    assert.equal(await isDirty(window), false, "reopening must not change the note");
    assert.equal(await readFile(fileIn("draw.kkn"), "utf8"), saved);
    await app.close();
  },

  async "edit a diagram twice, cancel, caption, image"() {
    await writeFile(fileIn("twice.kkn"), "");
    const { app, window, problems } = await launch("twice.kkn");
    const frame = await editorFrame(window, "input.title");
    const count = async () => drawn(await readNote("twice.kkn")).length;

    // Cancel on a new diagram leaves nothing behind.
    await frame.getByText("+ Diagram").click();
    await frame.locator(canvas).waitFor();
    await drawBox(window, frame, "r", 250, 200);
    await frame.getByText("Cancel").click();
    await until(async () => (await frame.locator(".block").count()) === 0, "new diagram removed");

    await frame.getByText("+ Diagram").click();
    await frame.locator(canvas).waitFor();
    await drawBox(window, frame, "r", 250, 200);
    await frame.getByText("Done").click();
    await preview(frame).waitFor();
    await save(window);
    assert.equal(await count(), 1);
    const first = JSON.stringify((await readNote("twice.kkn")).blocks);

    // Saved half way, then cancelled: the drawing goes back to how it was.
    await openDiagram(frame);
    await drawBox(window, frame, "o", 500, 200);
    await save(window);
    assert.equal(await count(), 2);
    await drawBox(window, frame, "d", 250, 380);
    await frame.getByText("Cancel").click();
    await save(window);
    assert.equal(JSON.stringify((await readNote("twice.kkn")).blocks), first);

    await openDiagram(frame);
    await drawBox(window, frame, "o", 500, 200);
    await app.evaluate(({ clipboard, nativeImage }) => {
      const pixels = Buffer.alloc(64 * 64 * 4, 200);
      clipboard.writeImage(nativeImage.createFromBitmap(pixels, { width: 64, height: 64 }));
    });
    await window.keyboard.press("Control+v");
    await window.waitForTimeout(1500);
    await frame.getByText("Done").click();
    await frame.getByLabel("Caption").fill("How it fits together");
    await save(window);
    const [block] = (await readNote("twice.kkn")).blocks;
    assert.equal(await count(), 3);
    assert.equal(block.caption, "How it fits together");
    assert.equal(Object.keys(block.data.files).length, 1, "the image is in the file");
    await until(async () => preview(frame).evaluate((image) => image.naturalWidth > 100), "preview drawn");
    await window.screenshot({ path: path.join(shots, "twice.png") });
    assert.deepEqual(problems, [], "nothing was blocked");
    await app.close();
  },

  async "pasted pictures are kept small, inside the note"() {
    await writeFile(fileIn("picture.kkn"), "");
    let { app, window, problems } = await launch("picture.kkn");
    let frame = await editorFrame(window, "input.title");
    // A Mac-size screenshot, made by drawing the editor itself four times.
    await window.keyboard.type("Some text to look at. ".repeat(8));
    const png = await app.evaluate(async ({ BrowserWindow, clipboard, nativeImage }) => {
      const shot = await BrowserWindow.getAllWindows()[0].webContents.capturePage();
      const big = nativeImage.createFromBuffer(shot.toPNG()).resize({ width: 3024, quality: "best" });
      clipboard.writeImage(big);
      return big.resize({ width: 1440 }).toPNG().length;
    });
    await frame.getByText("+ Diagram").click();
    await frame.locator(canvas).waitFor();
    await frame.locator(canvas).click({ position: { x: 500, y: 400 } });
    await window.keyboard.press("Control+v");
    const stored = async () => {
      await save(window);
      return Object.values((await readNote("picture.kkn")).blocks[0].data.files ?? {});
    };
    await window.waitForTimeout(1500);
    const [picture, ...others] = await stored();
    assert.deepEqual(others, []);
    assert.equal(picture.mimeType, "image/webp");
    const [kind, base64] = picture.dataURL.split(",");
    assert.equal(kind, "data:image/webp;base64");
    const webp = Buffer.from(base64, "base64");
    assert.equal(webp.subarray(8, 12).toString(), "WEBP");
    await writeFile(path.join(shots, "picture.webp"), webp);
    console.log(`      as PNG ${Math.round(png / 1024)} KB, stored ${Math.round(webp.length / 1024)} KB`);
    assert.ok(webp.length < png / 2, "at least half the size of a PNG");
    await frame.getByText("Done").click();
    await preview(frame).waitFor();
    await window.waitForTimeout(500);
    await window.screenshot({ path: path.join(shots, "picture.png") });
    await app.close();
    const names = (await readdir(path.join(work, "notes"))).filter((name) => name.includes("picture"));
    assert.deepEqual(names, ["picture.kkn"], "the note is the only file");

    ({ app, window } = await launch("picture.kkn"));
    frame = await editorFrame(window, ".preview img");
    await openDiagram(frame);
    await window.waitForTimeout(1500);
    await window.screenshot({ path: path.join(shots, "picture-reopened.png") });
    await drawBox(window, frame, "r", 100, 100);
    await window.waitForTimeout(500);
    assert.deepEqual(await stored(), [picture], "reopening and drawing keep the picture as it is");
    assert.deepEqual(problems, []);
    await app.close();
  },

  async "copy code in View and Edit"() {
    const long = Array.from({ length: 80 }, (_, n) => `echo ${n} ${"wide ".repeat(40)}`);
    const file = JSON.stringify({
      type: "kurukkan-notes", version: 1,
      blocks: [
        { id: "m", type: "markdown", content: ["Run:", "", "```bash", "git clone a <b> && x", "\tcd b", "```", "", "- item", "", "      indented"] },
        { id: "bare", type: "markdown", content: ["import os", "print(os.name)"] },
        { id: "long", type: "markdown", content: ["```", ...long, "```"] },
      ],
    }, null, 2);
    await writeFile(fileIn("copy.kkn"), file);
    const { app, window, problems } = await launch("copy.kkn");
    const frame = await editorFrame(window, ".markdown");
    const boxes = frame.locator(".code");
    const opacity = (index) => boxes.nth(index).locator(".copy").evaluate((button) => getComputedStyle(button).opacity);
    const copies = async (index, expected) => {
      await app.evaluate(({ clipboard }) => clipboard.writeText("before"));
      await boxes.nth(index).hover({ position: { x: 20, y: 10 } });
      assert.equal(await opacity(index), "1", "shows under the pointer");
      await boxes.nth(index).getByLabel("Copy", { exact: true }).click();
      await boxes.nth(index).getByLabel("Copied").waitFor();
      await until(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())) === expected, `copied ${index}`);
    };
    const snippet = "git clone a <b> && x\n\tcd b";
    const editor = frame.getByLabel("Markdown text");
    for (const mode of ["Edit", "View"]) {
      await frame.locator(".switch").getByText(mode).click();
      await window.mouse.move(5, 5);
      await until(async () => (await opacity(0)) === "0", "hidden at first");
      await copies(0, snippet);
      await window.screenshot({ path: path.join(shots, `copy-${mode}.png`) });
      await copies(1, "indented");
      await copies(2, "import os\nprint(os.name)");
      assert.equal(await editor.count(), 0, "copying does not start editing");
    }
    await boxes.first().getByLabel("Copy", { exact: true }).waitFor({ state: "attached" });

    // The button stays in reach beside code that is taller and wider than the window.
    await boxes.nth(3).locator("pre").evaluate((pre) => {
      pre.scrollLeft = 300;
      window.scrollBy(0, pre.getBoundingClientRect().top + 700);
    });
    await window.waitForTimeout(400);
    const box = await boxes.nth(3).boundingBox();
    const button = await boxes.nth(3).locator(".copy").boundingBox();
    assert.ok(button.y > box.y + 500 && button.x > box.x + box.width - 50, "stays at the top right");
    await window.mouse.move(box.x + 100, button.y + 100);
    await boxes.nth(3).locator(".copy").click();
    await until(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())) === long.join("\n"), "all of it");

    // While typing in the code. Nothing moves when editing starts, and the cursor stays.
    await frame.evaluate(() => window.scrollTo(0, 0));
    await frame.locator(".switch").getByText("Edit").click();
    const before = await boxes.first().boundingBox();
    await boxes.first().locator("code").click({ position: { x: 30, y: 8 } });
    await editor.waitFor();
    assert.deepEqual(await boxes.first().boundingBox(), before, "same place while editing");
    await window.mouse.move(5, 5);
    assert.equal(await opacity(0), "1", "shows where the cursor is");
    assert.equal(await opacity(1), "0");
    await copies(0, snippet);
    await copies(1, "indented");
    await window.waitForTimeout(600);
    assert.equal(await isDirty(window), false, "copying changes nothing");
    await window.waitForTimeout(400);
    await window.keyboard.press("Home");
    await window.keyboard.type("time ");
    await copies(0, `time ${snippet}`);
    // A copy button elsewhere does not end the typing here.
    await copies(2, "import os\nprint(os.name)");
    await window.keyboard.type("x");
    await window.screenshot({ path: path.join(shots, "copy-typing.png") });
    await save(window);
    assert.equal((await readNote("copy.kkn")).blocks[0].content[3], `time x${snippet.split("\n")[0]}`);
    assert.deepEqual(problems, []);
    await app.close();
  },

  async "view mode shows the note and changes nothing"() {
    const note = JSON.parse(example);
    note.title = "Login";
    note.blocks[1] = {
      id: "list",
      type: "text",
      content: [{ list: "ordered", start: 3, text: ["see ", { text: "this", bold: true }] }, { list: "ordered", text: "next" }, "end"],
    };
    note.blocks.splice(2, 0, { id: "md", type: "markdown", content: ["## Steps", "", "[site](https://example.com)"] });
    const shape = { id: "r", type: "rectangle", x: 0, y: 0, width: 200, height: 100, angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false };
    note.blocks.at(-1).data = { ...note.blocks.at(-1).data, elements: [shape] };
    note.blocks.at(-1).caption = "The flow";
    const file = JSON.stringify(note, null, 2);
    await writeFile(fileIn("view.kkn"), file);
    const { app, window, problems } = await launch("view.kkn");
    let frame = await editorFrame(window, textBlock);
    const button = (name) => frame.locator(".switch").getByText(name);
    assert.equal(await button("Edit").getAttribute("aria-pressed"), "true", "notes open in Edit");

    await button("View").click();
    await frame.locator(".page.view").waitFor();
    await preview(frame).waitFor();
    assert.equal(await frame.locator("input, textarea, [contenteditable=true], .tools, .add").count(), 0);
    assert.equal(await frame.locator("h1.title").innerText(), "Login");
    assert.equal(await frame.locator('[data-id="list"] .text').innerText(), "3. see this\n4. next\nend");
    assert.equal(await frame.locator('[data-id="list"] strong').innerText(), "this");
    assert.equal(await frame.locator("figcaption").innerText(), "The flow");
    await window.screenshot({ path: path.join(shots, "view.png") });

    await frame.locator(".markdown h2").click();
    await window.keyboard.type("nothing");
    await app.evaluate(({ clipboard }) => clipboard.writeText("pasted"));
    await window.keyboard.press("Control+v");
    await window.keyboard.press("Control+z");
    await window.waitForTimeout(600);
    assert.equal(await frame.locator("textarea").count(), 0);
    assert.equal(await isDirty(window), false);

    // A diagram opens as a larger picture, which Escape or a click closes.
    const large = frame.locator("dialog[open]");
    await frame.getByLabel("Enlarge diagram: The flow").click();
    await large.waitFor();
    await window.waitForTimeout(300);
    await window.screenshot({ path: path.join(shots, "view-large.png") });
    const { width } = await large.locator("img").boundingBox();
    assert.ok(width > (await preview(frame).boundingBox()).width, "larger than on the page");
    await window.keyboard.press("Escape");
    await until(async () => (await large.count()) === 0, "Escape closes it");
    await frame.getByLabel("Enlarge diagram: The flow").click();
    await large.click({ position: { x: 100, y: 100 } });
    await until(async () => (await large.count()) === 0, "a click closes it");

    // The mode stays when coming back from another tab.
    await window.keyboard.press("Control+n");
    await window.locator(".tab.active", { hasText: "Untitled" }).waitFor();
    await window.locator(".tab", { hasText: "view.kkn" }).click();
    frame = await editorFrame(window, ".page.view");
    assert.equal(await isDirty(window), false);
    assert.equal(await readFile(fileIn("view.kkn"), "utf8"), file, "the file is untouched");

    // Typing is kept when switching at once, and undo works again in Edit.
    await button("Edit").click();
    const area = frame.locator('[data-id="list"]').locator(textBlock);
    await area.click();
    await window.keyboard.press("Control+End");
    await window.keyboard.type("ing");
    await button("View").click();
    await until(async () => /ending$/.test(await frame.locator('[data-id="list"] .text').innerText()), "typing shows");
    await window.keyboard.press("Control+z");
    await window.waitForTimeout(400);
    await save(window);
    assert.equal((await readNote("view.kkn")).blocks[1].content[2], "ending", "View ignores undo");

    // The command does the same as the switch.
    await window.keyboard.press("Control+Shift+p");
    const dialog = window.locator(".quick-input-widget input[type=text]");
    await dialog.waitFor();
    await dialog.fill(">Kurukkan Notes: Toggle");
    await window.locator(".quick-input-list .focused", { hasText: "Toggle View / Edit Mode" }).waitFor();
    await window.keyboard.press("Enter");
    await area.waitFor();
    await frame.locator("h1.title, .page.view").first().waitFor({ state: "detached" });
    await area.click();
    await window.keyboard.press("Control+z");
    await until(async () => /end$/.test(await area.innerText()), "undo in Edit");
    assert.deepEqual(problems, []);
    await app.close();
  },

  async "view mode in a long note"() {
    const blocks = Array.from({ length: 400 }, (_, n) => ({
      id: `b${n}`,
      type: n % 2 ? "markdown" : "text",
      content: Array.from({ length: 1 + ((n * 7) % 23) }, (_, line) => `Block ${n} line ${line}`),
    }));
    await writeFile(fileIn("longview.kkn"), JSON.stringify({ type: "kurukkan-notes", version: 1, blocks }, null, 2));
    const { app, window } = await launch("longview.kkn");
    const frame = await editorFrame(window, textBlock);
    const area = await window.locator(".tab.active").boundingBox();
    await window.mouse.move(area.x + 500, 500);
    for (let n = 0; n < 40; n++) {
      await window.mouse.wheel(0, 400);
      await window.waitForTimeout(20);
    }
    await window.waitForTimeout(800);
    const topBlock = () =>
      frame.evaluate(() => {
        for (const slot of document.querySelectorAll(".slot")) {
          const { top, bottom } = slot.getBoundingClientRect();
          if (bottom > 0) return { id: slot.dataset.id, top: Math.round(top) };
        }
      });
    const before = await topBlock();
    assert.notEqual(before.id, "b0");
    for (const mode of ["View", "Edit", "View"]) {
      await frame.locator(".switch").getByText(mode).click();
      await window.waitForTimeout(600);
      const after = await topBlock();
      assert.equal(after.id, before.id, mode);
      assert.ok(Math.abs(after.top - before.top) < 3, `same place in ${mode}: ${before.top}, ${after.top}`);
    }

    // Copying everything includes blocks that are far from the window.
    await frame.locator(".view").click({ position: { x: 5, y: 5 }, force: true }).catch(() => {});
    await window.keyboard.press("Control+a");
    await window.keyboard.press("Control+c");
    let copied = "";
    await until(async () => (copied = await app.evaluate(({ clipboard }) => clipboard.readText())).includes("Block 399 line 0"), "copied");
    for (let n = 0; n < 400; n++) assert.ok(copied.includes(`Block ${n} line 0`), `block ${n} copied`);
    assert.equal(await isDirty(window), false);
    await app.close();
  },

  async "a long note keeps its place"() {
    const blocks = Array.from({ length: 400 }, (_, n) => ({
      id: `b${n}`,
      type: n % 2 ? "markdown" : "text",
      content: Array.from({ length: 1 + ((n * 7) % 23) }, (_, line) => `Block ${n} line ${line}`),
    }));
    await writeFile(fileIn("place.kkn"), JSON.stringify({ type: "kurukkan-notes", version: 1, blocks }, null, 2));
    const { app, window } = await launch("place.kkn");
    let frame = await editorFrame(window, textBlock);
    const mounted = () => frame.locator(".block").count();
    assert.ok((await mounted()) < 80, "only blocks near the window are drawn");
    const area = await window.locator(".tab.active").boundingBox();
    await window.mouse.move(area.x + 500, 500);
    for (let n = 0; n < 60; n++) {
      await window.mouse.wheel(0, 400);
      await window.waitForTimeout(20);
    }
    await window.waitForTimeout(800);
    const topBlock = () =>
      frame.evaluate(() => {
        for (const slot of document.querySelectorAll(".slot")) {
          const { top, bottom } = slot.getBoundingClientRect();
          if (bottom > 0) return { id: slot.dataset.id, top: Math.round(top) };
        }
      });
    const before = await topBlock();
    assert.notEqual(before.id, "b0");
    assert.ok((await mounted()) < 80, "blocks far away are let go");
    await window.keyboard.press("Control+n");
    await window.locator(".tab.active", { hasText: "Untitled" }).waitFor();
    await window.locator(".tab", { hasText: "place.kkn" }).click();
    frame = await editorFrame(window, textBlock);
    await window.waitForTimeout(800);
    const after = await topBlock();
    assert.equal(after.id, before.id);
    assert.ok(Math.abs(after.top - before.top) < 3, `same place: ${before.top}, ${after.top}`);

    // The page is new, so it gets the wheel only once the mouse moves over it.
    await window.mouse.move(area.x + 510, 510);
    // Scrolling back up through heights that are still guesses never jumps.
    const jumps = [];
    for (let n = 0; n < 40; n++) {
      const start = await topBlock();
      await window.mouse.wheel(0, -100);
      await window.waitForTimeout(150);
      const top = await frame.evaluate((id) => document.querySelector(`[data-id="${id}"]`).getBoundingClientRect().top, start.id);
      const moved = Math.round(top - start.top);
      if (Math.abs(moved - 100) > 3) jumps.push(moved);
    }
    assert.deepEqual(jumps, [], "each step moves the page by the same amount");
    assert.equal(await isDirty(window), false);
    await app.close();
  },

  async "a note with the old name still works"() {
    const old = example.replace('"type": "kurukkan-notes"', '"type": "devnote"');
    await writeFile(fileIn("old.devnote"), old);
    const { app, window } = await launch("old.devnote");
    const frame = await editorFrame(window, textBlock);
    await frame.locator(textBlock).click();
    await window.keyboard.press("Control+End");
    await window.keyboard.type(" Changed.");
    await save(window);
    // The unsaved dot may not have shown yet, so the save can still be under way.
    await until(async () => /Changed\./.test(await readFile(fileIn("old.devnote"), "utf8")), "in the file");
    const saved = await readFile(fileIn("old.devnote"), "utf8");
    assert.equal(saved, old.replace("Check the clock on the server.", "Check the clock on the server. Changed."));
    await app.close();
  },

  async "keep what this version does not know"() {
    const note = JSON.parse(example);
    note.tags = ["auth"];
    note.blocks[0].colour = "red";
    note.blocks.splice(1, 0, { id: "t", type: "table", rows: [["1"]] });
    note.blocks.push({ id: "m", type: "diagram", engine: "other", data: { a: 1 } });
    await writeFile(fileIn("unknown.kkn"), JSON.stringify(note, null, 2));
    const { app, window } = await launch("unknown.kkn");
    const frame = await editorFrame(window, textBlock);
    assert.equal(await frame.getByText("can't show this block").count(), 2);
    await frame.locator(textBlock).click();
    await window.waitForTimeout(150);
    await window.keyboard.press("Control+a");
    await window.keyboard.type("changed");
    await save(window);
    note.blocks[0].content = ["changed"];
    await until(async () => /changed/.test(await readFile(fileIn("unknown.kkn"), "utf8")), "in the file");
    assert.equal(await readFile(fileIn("unknown.kkn"), "utf8"), JSON.stringify(note, null, 2));
    await app.close();
  },

  async "a file that breaks and is repaired while open"() {
    await writeFile(fileIn("merge.kkn"), example);
    const { app, window } = await launch("merge.kkn");
    await editorFrame(window, textBlock);
    const conflict = `<<<<<<< HEAD\n${example}`;
    await writeFile(fileIn("merge.kkn"), conflict);
    await editorFrame(window, "#open");
    assert.equal(await readFile(fileIn("merge.kkn"), "utf8"), conflict);
    await writeFile(fileIn("merge.kkn"), example.replace("Login flow", "Repaired"));
    const frame = await editorFrame(window, textBlock);
    assert.equal(await frame.locator("input.title").inputValue(), "Repaired");
    await app.close();
  },

  async "typing during automatic saves loses nothing"() {
    await writeFile(fileIn("auto.kkn"), example.trimEnd());
    await setSettings({ "files.autoSave": "afterDelay", "files.autoSaveDelay": 100, "files.insertFinalNewline": true });
    const { app, window } = await launch("auto.kkn");
    const frame = await editorFrame(window, textBlock);
    await frame.locator(textBlock).click();
    await window.keyboard.press("Control+End");
    const words = "The quick brown fox jumps over the lazy dog. ".repeat(4);
    await window.keyboard.type(words, { delay: 35 });
    const expected = `Check the clock on the server.${words}`;
    assert.equal((await frame.locator(textBlock).innerText()).split("\n")[1], expected);
    await until(async () => (await readNote("auto.kkn")).blocks[0].content[1] === expected, "all saved");
    await app.close();
    await setSettings({});
  },

  async "a large note stays quick"() {
    const shape = (n) => ({
      id: `s${n}`, type: "rectangle", x: (n % 20) * 60, y: Math.floor(n / 20) * 60, width: 50, height: 40,
      angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2,
      strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null, index: null, roundness: null,
      seed: n, version: 1, versionNonce: n, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false,
    });
    const answer = (await readFile(path.join(root, "test/e2e/ai-answer.md"), "utf8")).split("\n");
    const blocks = Array.from({ length: 600 }, (_, n) => {
      const id = `b${n}`;
      if (n % 60 === 59) {
        const elements = Array.from({ length: 200 }, (_, index) => shape(index));
        return { id, type: "diagram", engine: "excalidraw", data: { type: "excalidraw", version: 2, elements, appState: {}, files: {} } };
      }
      return n % 2 ? { id, type: "markdown", content: answer } : { id, type: "text", content: [`Note ${n}`] };
    });
    // A pasted screenshot of about 5 MB.
    blocks[59].data.files.f = { id: "f", mimeType: "image/png", dataURL: `data:image/png;base64,${"A".repeat(5_000_000)}` };
    const source = `${JSON.stringify({ type: "kurukkan-notes", version: 1, blocks }, null, 2)}\n`;
    await writeFile(fileIn("large.kkn"), source);
    const { app, window } = await launch("large.kkn");
    let start = Date.now();
    const frame = await editorFrame(window, textBlock);
    const opened = Date.now() - start;
    await frame.locator(textBlock).first().click();
    await frame.evaluate(() => {
      window.slowest = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.slowest = Math.max(window.slowest, entry.duration);
      }).observe({ type: "event", durationThreshold: 16 });
    });
    await window.keyboard.type("quick typing here", { delay: 60 });
    start = Date.now();
    await window.keyboard.press("Control+s");
    const isSaved = async () =>
      /quick typing here/.test((await readNote("large.kkn").catch(() => undefined))?.blocks[0].content[0]);
    await until(isSaved, "typing saved");
    const saved = Date.now() - start;
    const slowest = await frame.evaluate(() => window.slowest);
    console.log(`      ${(source.length / 1e6).toFixed(1)} MB: opened ${opened} ms, slowest key ${slowest} ms, saved ${saved} ms`);
    assert.ok(slowest < 200, "typing keeps up");
    assert.ok(saved < 3000, "saving is quick");
    await app.close();
  },

  async "move through a note with the keyboard"() {
    const long = Array.from({ length: 80 }, (_, line) => `Line ${line}  `);
    const file = JSON.stringify({
      type: "kurukkan-notes", version: 1, title: "Keys",
      blocks: [
        { id: "t1", type: "text", content: ["one", "two"] },
        { id: "md", type: "markdown", content: ["# Head", "", "- item"] },
        { id: "other", type: "table" },
        { id: "dia", type: "diagram", engine: "excalidraw", data: { elements: [EXAMPLE_SHAPE], appState: {}, files: {} } },
        { id: "long", type: "markdown", content: long },
        { id: "t2", type: "text", content: ["last"] },
      ],
    }, null, 2);
    await writeFile(fileIn("keys.kkn"), file);
    const { app, window, problems } = await launch("keys.kkn");
    const { keyboard } = window;
    const frame = await editorFrame(window, textBlock);
    await preview(frame).waitFor();
    const press = async (...keys) => {
      for (const key of keys) {
        await keyboard.press(key);
        await window.waitForTimeout(150);
      }
    };
    /** The block that is selected, not one that is being typed in. */
    const selected = () => frame.evaluate(() => document.activeElement.matches(".slot") && document.activeElement.dataset.id);
    const isView = async () => (await frame.locator(".page.view").count()) === 1;

    // Nothing is selected at first.
    await frame.locator("input.title").click();
    await press("Escape", "ArrowDown");
    assert.equal(await selected(), "t1");
    await press("ArrowUp");
    assert.equal(await selected(), "t1", "stays on the first block");
    await window.screenshot({ path: path.join(shots, "selected.png") });
    await press("ArrowDown");
    assert.equal(await selected(), "md");
    await press("Enter");
    await frame.getByLabel("Markdown text").waitFor();
    await press("ArrowUp", "ArrowDown"); // Move the cursor, not between blocks.
    assert.equal(await selected(), false);
    await press("Escape");
    assert.equal(await selected(), "md");
    assert.equal(await frame.getByLabel("Markdown text").count(), 0);
    await press("ArrowUp", "Enter", "Escape", "ArrowDown", "ArrowDown", "Enter");
    assert.equal(await selected(), "other", "a block this version does not know can be passed");
    await window.waitForTimeout(500);
    assert.equal(await isDirty(window), false, "moving around changes nothing");
    assert.equal(await readFile(fileIn("keys.kkn"), "utf8"), file);

    // Typing starts at the end, and later where the cursor was.
    await press("ArrowUp", "Enter");
    await keyboard.type("s");
    await press("ArrowLeft", "Escape", "Enter");
    await keyboard.type("m");
    await press("Escape", "ArrowUp", "Enter");
    await keyboard.type("!");
    await press("ArrowLeft", "Escape", "Enter");
    await keyboard.type("?");
    await press("Escape");
    assert.equal(await selected(), "t1");
    await save(window);
    const { blocks } = await readNote("keys.kkn");
    assert.deepEqual(blocks[0].content, ["one", "two?!"]);
    assert.deepEqual(blocks[1].content, ["# Head", "", "- itemms"]);

    // Escape in the table picker closes only the picker.
    await press("ArrowDown", "Enter");
    await frame.getByLabel("Add a table").click();
    await press("Escape");
    assert.equal(await frame.locator(".table-size").count(), 0);
    assert.equal(await frame.getByLabel("Markdown text").count(), 1);
    await press("Escape");

    // A diagram opens, and its block is selected afterwards.
    await press("ArrowDown", "ArrowDown", "Enter");
    await frame.locator(canvas).waitFor();
    await window.waitForTimeout(1500);
    assert.equal(await isDirty(window), false, "opening with Enter changes nothing");
    await press("Escape");
    assert.equal(await frame.locator(canvas).count(), 1, "Escape belongs to Excalidraw");
    await frame.getByText("Done").click();
    await preview(frame).waitFor();
    assert.equal(await selected(), "dia");
    // Excalidraw may have tidied the drawing, which counts once a key was pressed there.
    await window.waitForTimeout(1000);
    await save(window);
    await window.waitForTimeout(500);
    const tidied = await readNote("keys.kkn");
    assert.deepEqual(tidied.blocks.filter((block) => block.id !== "dia"), blocks.filter((block) => block.id !== "dia"));
    await frame.getByLabel("Caption").click();
    await press("Escape");
    assert.equal(await selected(), "dia");

    // A block taller than the window is scrolled through first.
    await press("ArrowDown", "ArrowDown", "ArrowDown");
    assert.equal(await selected(), "long");
    for (let n = 0; n < 60 && (await selected()) === "long"; n++) await keyboard.press("ArrowDown");
    assert.equal(await selected(), "t2");
    assert.ok(await frame.locator('[data-id="t2"]').evaluate((slot) => slot.getBoundingClientRect().top < innerHeight));

    // The same in View, reached with the shortcut. It must not paste.
    await app.evaluate(({ clipboard }) => clipboard.writeText("PASTED"));
    await press("Enter", "Control+Shift+v");
    await until(isView, "view by shortcut");
    assert.equal(await selected(), "t2", "the block stays selected");
    await press("Enter"); // Nothing to type in here.
    for (let n = 0; n < 60 && (await selected()) !== "dia"; n++) await press("ArrowUp");
    assert.equal(await selected(), "dia");
    await press("Enter");
    await frame.locator("dialog[open]").waitFor();
    await press("Escape");
    await until(async () => (await frame.locator("dialog[open]").count()) === 0, "closed");
    assert.equal(await selected(), "dia");
    await press("Control+Shift+v");
    await until(async () => !(await isView()), "edit by shortcut");
    await press("ArrowUp", "ArrowUp", "Enter");
    await frame.getByLabel("Markdown text").waitFor();
    await press("Control+Shift+v");
    await until(isView, "view while typing markdown");
    await window.waitForTimeout(500);
    assert.equal(await isDirty(window), false);
    assert.ok(!/PASTED/.test(await readFile(fileIn("keys.kkn"), "utf8")));

    // The command is there without a note too, and says what it needs.
    await keyboard.press("Control+n");
    await window.locator(".tab.active", { hasText: "Untitled" }).waitFor();
    await runCommand(window, "toggle view", "Kurukkan Notes: Toggle View / Edit Mode");
    await window.locator(".notification-toast", { hasText: "Open a note" }).waitFor();
    assert.deepEqual(problems, []);
    await app.close();
  },

  async "the Zen theme, in View and Edit"() {
    const file = JSON.stringify({
      type: "kurukkan-notes", version: 1, title: "Zen",
      blocks: [
        { id: "t", type: "text", content: ["plain"] },
        { id: "m", type: "markdown", content: ["Run `it`:", "", "```js", "let a = 1;", "```", "", "> quote", "", "| A |", "| --- |", "| 1 |"] },
        { id: "d", type: "diagram", engine: "excalidraw", data: { elements: [EXAMPLE_SHAPE], appState: {}, files: {} } },
      ],
    }, null, 2);
    await writeFile(fileIn("zen.kkn"), file);
    let { app, window, problems } = await launch("zen.kkn");
    let frame = await editorFrame(window, textBlock);
    /** Which parts have something drawn around or behind them. */
    const look = async () => {
      await preview(frame).waitFor();
      await window.mouse.move(5, 5);
      await window.waitForTimeout(400);
      return frame.evaluate(async () => {
        const style = (selector) => getComputedStyle(document.querySelector(selector));
        const none = "rgba(0, 0, 0, 0)";
        const boxes = [".text", ".markdown pre", ".markdown p code", ".markdown blockquote"].filter((each) => style(each).backgroundColor !== none);
        if (style("button.preview").borderTopColor !== none) boxes.push("diagram border");
        const image = document.querySelector(".preview img");
        await image.decode();
        const canvas = Object.assign(document.createElement("canvas"), { width: 20, height: 20 });
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        if (context.getImageData(2, 2, 1, 1).data[3] > 0) boxes.push("diagram background");
        return { boxes, table: style(".markdown td").borderLeftWidth !== "0px" && style(".markdown td").borderLeftColor !== none };
      });
    };
    const all = [".text", ".markdown pre", ".markdown p code", ".markdown blockquote", "diagram border", "diagram background"];
    const mode = (name) => frame.locator(".switch").getByText(name).click();
    const pick = async (name) => {
      await runCommand(window, "Change Theme", "Kurukkan Notes: Change Theme");
      await window.locator(".quick-input-list .monaco-list-row", { hasText: name }).click();
      await until(() => frame.evaluate((id) => document.body.dataset.theme === id, name.toLowerCase()), `theme ${name}`);
    };
    assert.deepEqual(await look(), { boxes: all, table: true });
    await pick("Zen");
    assert.deepEqual(await look(), { boxes: [], table: true });
    await window.screenshot({ path: path.join(shots, "zen-edit.png") });
    await mode("View");
    assert.deepEqual(await look(), { boxes: [], table: true });
    await window.screenshot({ path: path.join(shots, "zen-view.png") });
    assert.equal(await isDirty(window), false, "the theme is not part of the note");
    await app.close();

    // Kept after a restart. Also in a light window, and after a change of tab.
    const settings = JSON.parse(await readFile(path.join(work, "user/User/settings.json"), "utf8"));
    assert.equal(settings["kurukkanNotes.theme"], "zen");
    await setSettings({ "kurukkanNotes.theme": "zen", "workbench.colorTheme": "Default Light Modern" });
    ({ app, window, problems } = await launch("zen.kkn"));
    frame = await editorFrame(window, textBlock);
    assert.deepEqual(await look(), { boxes: [], table: true });
    await window.screenshot({ path: path.join(shots, "zen-light.png") });
    await window.keyboard.press("Control+n");
    await window.locator(".tab.active", { hasText: "Untitled" }).waitFor();
    await window.locator(".tab", { hasText: "zen.kkn" }).click();
    frame = await editorFrame(window, textBlock);
    assert.deepEqual(await look(), { boxes: [], table: true });
    await pick("Default");
    assert.deepEqual(await look(), { boxes: all, table: true });
    assert.equal(await readFile(fileIn("zen.kkn"), "utf8"), file);
    assert.deepEqual(problems, []);
    await app.close();
    await setSettings({});
  },

  async "a broken file is shown as an error and left alone"() {
    await writeFile(fileIn("broken.kkn"), '{ "type": "kurukkan-notes", ');
    const { app, window } = await launch("broken.kkn");
    const frame = await editorFrame(window, "#open");
    await window.keyboard.press("Control+s");
    await frame.locator("#open").click();
    await window.locator(".monaco-editor .view-line").first().waitFor();
    assert.equal(await readFile(fileIn("broken.kkn"), "utf8"), '{ "type": "kurukkan-notes", ');
    await app.close();
  },

  async "a file from a newer version is read-only"() {
    const newer = JSON.stringify({
      type: "kurukkan-notes", version: 99, title: 5,
      blocks: [{ id: "a", type: "text", content: ["old kind"] }, { type: "text" }, null],
    });
    await writeFile(fileIn("newer.kkn"), newer);
    const { app, window } = await launch("newer.kkn");
    const frame = await editorFrame(window, ".page.view");
    assert.equal(await frame.locator(".switch").getByText("Edit").isDisabled(), true);
    await frame.getByText("old kind").click();
    await window.keyboard.type("change");
    await window.keyboard.press("Control+s");
    await window.waitForTimeout(800);
    assert.equal(await frame.locator(".tools, .add").count(), 0);
    assert.equal(await isDirty(window), false);
    assert.equal(await readFile(fileIn("newer.kkn"), "utf8"), newer);
    await app.close();
  },
};

// In a brand new profile, VS Code opens the first file before it knows about custom editors.
await writeFile(fileIn("warmup.kkn"), "");
const warmup = await launch("warmup.kkn");
await warmup.window.locator(".tab.active").waitFor();
await warmup.window.waitForTimeout(3000);
await warmup.app.close();

let failed = 0;
for (const [name, test] of Object.entries(tests)) {
  if (process.argv[2] && !name.includes(process.argv[2])) continue;
  try {
    await test();
    console.log(`ok    ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n${error.stack}`);
    for (const app of running) {
      await app.windows()[0]?.screenshot({ path: path.join(shots, "failure.png") }).catch(() => {});
      await app.close();
    }
  }
}
await rm(work, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
