/**
 * Drives the extension in a real VS Code window.
 * Set VSCODE_PATH to the VS Code program (the Electron binary, not the `code` script).
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron } from "playwright-core";

const { VSCODE_PATH } = process.env;
if (!VSCODE_PATH) throw new Error("Set VSCODE_PATH to the VS Code program.");

const root = path.resolve(import.meta.dirname, "../..");
const shots = path.join(root, "test-results");
const work = await mkdtemp(path.join(tmpdir(), "devnote-"));
const example = await readFile(path.join(root, "examples/login-flow.devnote"), "utf8");
const fileIn = (name) => path.join(work, "notes", name);
const readNote = async (name) => JSON.parse(await readFile(fileIn(name), "utf8"));
const drawn = (note) => note.blocks.at(-1).data.elements.filter((element) => !element.isDeleted);

await mkdir(shots, { recursive: true });
await mkdir(path.join(work, "notes"));
await mkdir(path.join(work, "user/User"), { recursive: true });
await writeFile(
  path.join(work, "user/User/settings.json"),
  JSON.stringify({
    "workbench.startupEditor": "none",
    "security.workspace.trust.enabled": false,
    "telemetry.telemetryLevel": "off",
    "update.mode": "none",
    "window.restoreWindows": "none",
    "chat.disableAIFeatures": true,
    "files.simpleDialog.enable": true,
  }),
);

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
    // Excalidraw lists an internet copy of each font as a spare. Blocking those is intended.
    const text = message.text();
    if (/Content Security Policy/.test(text) && !/esm\.sh.*fonts/.test(text)) problems.push(text);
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
  assert.fail(`Timed out: ${what}`);
}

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

async function save(window) {
  await window.keyboard.press("Control+s");
  await until(async () => !(await isDirty(window)), "saved");
}

const tests = {
  async "write a text note from start to finish"() {
    await writeFile(fileIn("start.devnote"), "");
    let { app, window } = await launch("start.devnote");
    await editorFrame(window, "input.title");
    await window.keyboard.press("Control+Shift+p");
    const dialog = window.locator(".quick-input-widget input[type=text]");
    await dialog.waitFor();
    await dialog.fill(">Devnote: New Note");
    await window.locator(".quick-input-list .focused", { hasText: "New Note" }).waitFor();
    await window.keyboard.press("Enter");
    await until(async () => /untitled\.devnote/.test(await dialog.inputValue()), "save dialog");
    await dialog.fill(fileIn("text.devnote"));
    await window.waitForTimeout(500);
    await window.keyboard.press("Enter");
    await window.locator(".tab.active", { hasText: "text.devnote" }).waitFor();
    await until(async () => (await readFile(fileIn("text.devnote"), "utf8").catch(() => "")) !== "", "created");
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
    let note = await readNote("text.devnote");
    assert.equal(note.title, "My day");
    assert.deepEqual(texts(note), ["first\n  indented <b>\ttab", "second"]);

    const second = frame.locator(".block").nth(1);
    await second.hover();
    await second.getByLabel("Move up").click();
    await save(window);
    assert.deepEqual(texts(await readNote("text.devnote")), ["second", "first\n  indented <b>\ttab"]);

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
    const area = frame.locator("textarea").first();
    await area.click();
    await window.keyboard.press("Home");
    await window.keyboard.type("abc");
    await window.waitForTimeout(500);
    await window.keyboard.type("XYZ");
    await window.keyboard.press("Control+z");
    await until(async () => (await area.inputValue()) === "abcsecond", "undo typing");
    assert.equal(await area.evaluate((element) => element.selectionStart), 3, "cursor stays put");
    await window.screenshot({ path: path.join(shots, "text.png") });
    await save(window);
    const saved = await readFile(fileIn("text.devnote"), "utf8");
    assert.deepEqual(texts(JSON.parse(saved)), ["abcsecond", "first\n  indented <b>\ttab"]);
    await app.close();

    ({ app, window } = await launch("text.devnote"));
    frame = await editorFrame(window, "textarea");
    assert.equal(await frame.locator("textarea").last().inputValue(), "first\n  indented <b>\ttab");
    assert.equal(await isDirty(window), false, "reopening must not change the note");
    assert.equal(await readFile(fileIn("text.devnote"), "utf8"), saved);
    await app.close();
  },

  async "paste an AI answer as one markdown block"() {
    await writeFile(fileIn("paste.devnote"), "");
    const { app, window, problems } = await launch("paste.devnote");
    const frame = await editorFrame(window, "input.title");
    const answer = await readFile(path.join(root, "test/e2e/ai-answer.md"), "utf8");
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), answer);
    await frame.locator("#root").click({ position: { x: 300, y: 400 } });
    await window.keyboard.press("Control+v");
    const markdown = frame.locator(".markdown");
    await markdown.waitFor();
    await save(window);
    let { blocks } = await readNote("paste.devnote");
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
    const source = frame.getByLabel("Markdown source");
    await source.waitFor();
    await window.keyboard.press("Control+Home");
    await window.keyboard.type("Edited. ");
    await frame.locator(".add.always").getByText("+ Text").click();
    await until(async () => (await source.count()) === 0, "source closes");
    await until(async () => (await frame.getByLabel("Text block").count()) === 1, "click got through");
    assert.match(await markdown.innerText(), /^Edited\. /);

    // Pasting while typing in a text block stays in that block.
    await app.evaluate(({ clipboard }) => clipboard.writeText("a **b**"));
    await window.keyboard.press("Control+v");
    await save(window);
    ({ blocks } = await readNote("paste.devnote"));
    assert.deepEqual(blocks.map((block) => block.type), ["markdown", "text"]);
    assert.deepEqual(blocks[1].content, ["a **b**"]);
    assert.match(blocks[0].content[0], /^Edited\. /);

    // The move button works while the source is open, and Escape closes it.
    await markdown.click({ position: { x: 200, y: 30 } });
    await source.waitFor();
    await frame.locator(".block", { has: source }).getByLabel("Move down").click();
    await save(window);
    ({ blocks } = await readNote("paste.devnote"));
    assert.deepEqual(blocks.map((block) => block.type), ["text", "markdown"]);
    await app.close();
  },

  async "typing survives an immediate switch to another tab"() {
    await writeFile(fileIn("switch.devnote"), example);
    const { app, window } = await launch("switch.devnote");
    const frame = await editorFrame(window, "textarea");
    await frame.locator("textarea").click();
    await window.keyboard.press("Control+End");
    await window.keyboard.type("quick");
    await window.keyboard.press("Control+n");
    await window.locator(".tab.active", { hasText: "Untitled" }).waitFor();
    await window.locator(".tab", { hasText: "switch.devnote" }).click();
    const again = await editorFrame(window, "textarea");
    await until(async () => /quick$/.test(await again.locator("textarea").inputValue()), "text kept");
    await app.close();
  },

  async "draw, save at once, reopen"() {
    await writeFile(fileIn("draw.devnote"), example);
    let { app, window, requests, problems } = await launch("draw.devnote");
    let frame = await editorFrame(window, "textarea");
    await window.screenshot({ path: path.join(shots, "page.png") });
    await frame.getByText("Open diagram").click();
    await frame.locator(canvas).waitFor();
    await window.waitForTimeout(1500);
    assert.equal(await isDirty(window), false, "opening a diagram must not change the note");

    await drawBox(window, frame, "r", 250, 200);
    await window.keyboard.press("Control+s"); // Before the page's own delay has passed.
    await until(async () => drawn(await readNote("draw.devnote")).length === 1, "first save");

    await drawBox(window, frame, "o", 500, 200);
    await until(() => isDirty(window), "unsaved dot");
    await window.keyboard.press("Control+z");
    await window.waitForTimeout(600);
    await save(window);
    assert.equal(drawn(await readNote("draw.devnote")).length, 1, "undo removes one shape only");

    await drawBox(window, frame, "t", 300, 400);
    await window.keyboard.type("Hello offline");
    await window.keyboard.press("Escape");
    await frame.getByText("Back to note").click(); // Also before the delay.
    await frame.getByText("Token refresh (2 shapes)").waitFor();
    await save(window);
    assert.equal(drawn(await readNote("draw.devnote")).length, 2, "text saved");
    const fonts = await frame.evaluate(() =>
      [...document.fonts].filter((font) => font.status === "loaded").map((font) => font.family),
    );
    assert.ok(fonts.includes("Excalifont"), `hand-drawn font loaded, got ${fonts}`);
    await app.close();

    const saved = await readFile(fileIn("draw.devnote"), "utf8");
    assert.deepEqual(JSON.parse(saved).blocks.slice(0, 2), JSON.parse(example).blocks.slice(0, 2));
    assert.deepEqual(problems, [], "nothing was blocked");
    const outside = requests
      .filter((request) => /^https?:/.test(request.url()) && !/vscode-(cdn|resource)/.test(request.url()))
      .filter((request) => request.failure()?.errorText !== "csp")
      .map((request) => request.url());
    assert.ok(requests.length > 0, "requests were recorded");
    assert.deepEqual(outside, [], "the page asked for nothing on the internet");

    ({ app, window } = await launch("draw.devnote"));
    frame = await editorFrame(window, "textarea");
    await frame.getByText("Open diagram").click();
    await frame.locator(canvas).waitFor();
    await window.waitForTimeout(1500);
    await window.screenshot({ path: path.join(shots, "reopened.png") });
    assert.equal(await isDirty(window), false, "reopening must not change the note");
    assert.equal(await readFile(fileIn("draw.devnote"), "utf8"), saved);
    await app.close();
  },

  async "a broken file is shown as an error and left alone"() {
    await writeFile(fileIn("broken.devnote"), '{ "type": "devnote", ');
    const { app, window } = await launch("broken.devnote");
    const frame = await editorFrame(window, "#open");
    await window.keyboard.press("Control+s");
    await frame.locator("#open").click();
    await window.locator(".monaco-editor .view-line").first().waitFor();
    assert.equal(await readFile(fileIn("broken.devnote"), "utf8"), '{ "type": "devnote", ');
    await app.close();
  },

  async "a file from a newer version is read-only"() {
    const newer = JSON.stringify({
      type: "devnote", version: 99, title: 5,
      blocks: [{ id: "a", type: "text", content: ["old kind"] }, { type: "text" }, null],
    });
    await writeFile(fileIn("newer.devnote"), newer);
    const { app, window } = await launch("newer.devnote");
    const frame = await editorFrame(window, "textarea");
    await frame.locator("textarea").click();
    await window.keyboard.type("change");
    await window.keyboard.press("Control+s");
    await window.waitForTimeout(800);
    assert.equal(await frame.locator(".tools, .add").count(), 0);
    assert.equal(await isDirty(window), false);
    assert.equal(await readFile(fileIn("newer.devnote"), "utf8"), newer);
    await app.close();
  },
};

// In a brand new profile, VS Code opens the first file before it knows about custom editors.
await writeFile(fileIn("warmup.devnote"), "");
const warmup = await launch("warmup.devnote");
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
