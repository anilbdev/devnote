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
  await window.screenshot({ path: path.join(shots, "missing-editor.png") });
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

async function drawBox(window, frame, key, x, y) {
  await frame.locator(canvas).click({ position: { x: 800, y: 560 } });
  await window.keyboard.press(key);
  const area = await frame.locator(canvas).boundingBox();
  await window.mouse.move(area.x + x, area.y + y);
  await window.mouse.down();
  await window.mouse.move(area.x + x + 160, area.y + y + 90, { steps: 5 });
  await window.mouse.up();
}

const tests = {
  async "draw, save at once, reopen"() {
    await writeFile(fileIn("draw.devnote"), example);
    let { app, window, requests, problems } = await launch("draw.devnote");
    let frame = await editorFrame(window, canvas);
    await window.waitForTimeout(1500);
    assert.equal(await isDirty(window), false, "opening a note must not change it");

    await drawBox(window, frame, "r", 250, 200);
    await window.keyboard.press("Control+s"); // Before the page's own delay has passed.
    await until(async () => drawn(await readNote("draw.devnote")).length === 1, "first save");

    await drawBox(window, frame, "o", 500, 200);
    await until(() => isDirty(window), "unsaved dot");
    await window.keyboard.press("Control+z");
    await window.waitForTimeout(600);
    await window.keyboard.press("Control+s");
    await until(async () => !(await isDirty(window)), "saved after undo");
    assert.equal(drawn(await readNote("draw.devnote")).length, 1, "undo removes one shape only");

    await drawBox(window, frame, "t", 300, 420);
    await window.keyboard.type("Hello offline");
    await window.keyboard.press("Escape");
    await window.keyboard.press("Control+s");
    await until(async () => drawn(await readNote("draw.devnote")).length === 2, "text saved");
    await window.screenshot({ path: path.join(shots, "drawn.png") });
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
    frame = await editorFrame(window, canvas);
    await window.waitForTimeout(1500);
    await window.screenshot({ path: path.join(shots, "reopened.png") });
    assert.equal(await isDirty(window), false, "reopening must not change the note");
    assert.equal(await readFile(fileIn("draw.devnote"), "utf8"), saved);
    await app.close();
  },

  async "an empty file becomes a note"() {
    await writeFile(fileIn("empty.devnote"), "");
    const { app, window } = await launch("empty.devnote");
    const frame = await editorFrame(window, canvas);
    await drawBox(window, frame, "r", 250, 200);
    await window.keyboard.press("Control+s");
    await until(async () => (await readFile(fileIn("empty.devnote"), "utf8")) !== "", "saved");
    assert.equal(drawn(await readNote("empty.devnote")).length, 1);
    await app.close();
  },

  async "a broken file is shown as an error and left alone"() {
    await writeFile(fileIn("broken.devnote"), '{ "type": "devnote", ');
    const { app, window } = await launch("broken.devnote");
    const frame = await editorFrame(window, "#open");
    await window.screenshot({ path: path.join(shots, "broken.png") });
    await window.keyboard.press("Control+s");
    await frame.locator("#open").click();
    await window.locator(".monaco-editor .view-line").first().waitFor();
    assert.equal(await readFile(fileIn("broken.devnote"), "utf8"), '{ "type": "devnote", ');
    await app.close();
  },

  async "a file from a newer version is read-only"() {
    const newer = example.replace('"version": 1', '"version": 99');
    await writeFile(fileIn("newer.devnote"), newer);
    const { app, window } = await launch("newer.devnote");
    const frame = await editorFrame(window, canvas);
    await drawBox(window, frame, "r", 250, 200);
    await window.keyboard.press("Control+s");
    await window.waitForTimeout(1500);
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
    for (const app of running) await app.close();
  }
}
await rm(work, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
