import { homedir } from "node:os";
import * as vscode from "vscode";
import { createDevnote, minimalEdit, parseDevnote, serializeDevnote } from "./format";
import type { FromPage, ToPage } from "./messages";
import { applyOperation, type Operation } from "./operations";

const VIEW_TYPE = "devnote.editor";
const FLUSH_TIMEOUT_MS = 1000;

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      VIEW_TYPE,
      new DevnoteEditorProvider(context.extensionUri),
    ),
    vscode.commands.registerCommand("devnote.newNote", newNote),
  );
}

async function newNote() {
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(homedir());
  const uri = await vscode.window.showSaveDialog({
    title: "New note",
    saveLabel: "Create",
    defaultUri: vscode.Uri.joinPath(folder, "untitled.devnote"),
    filters: { Devnote: ["devnote"] },
  });
  if (!uri) return;
  await vscode.workspace.fs.writeFile(uri, Buffer.from(serializeDevnote(createDevnote())));
  await vscode.commands.executeCommand("vscode.openWith", uri, VIEW_TYPE);
}

class DevnoteEditorProvider implements vscode.CustomTextEditorProvider {
  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel) {
    const { webview } = panel;
    const assets = vscode.Uri.joinPath(this.extensionUri, "dist", "webview");
    webview.options = { enableScripts: true, localResourceRoots: [assets] };

    /** The file text the page already shows, so our own edits are not sent back to it. */
    let shownText: string | undefined;
    let showingError = false;
    let nextRequest = 0;
    const flushes = new Map<number, (operations: Operation[]) => void>();
    /** Edits are applied one at a time, each based on the result of the last. */
    let edits: Promise<unknown> = Promise.resolve();

    /** Whether the page already has this text, give or take spacing changed by a formatter. */
    const isShown = (text: string) => {
      if (text === shownText) return true;
      if (shownText === undefined) return false;
      const before = parseDevnote(shownText);
      const after = parseDevnote(text);
      if (after.status !== "ok" || before.status !== "ok") return false;
      if (serializeDevnote(before.doc) !== serializeDevnote(after.doc)) return false;
      shownText = text;
      return true;
    };

    const send = (message: ToPage) => webview.postMessage(message);

    const show = () => {
      const text = document.getText();
      const result = parseDevnote(text);
      shownText = text;
      if (result.status === "invalid") {
        showingError = true;
        webview.html = errorPage(webview, result.error);
      } else if (showingError || webview.html === "") {
        // The page asks for the note with a "ready" message once it has loaded.
        showingError = false;
        webview.html = editorPage(webview, assets);
      } else {
        send({ type: "show", doc: result.doc, readOnly: result.status === "newer" });
      }
    };

    const editFor = (operations: Operation[]) => {
      const before = document.getText();
      const result = parseDevnote(before);
      // Files that are broken or from a newer version are never written.
      if (result.status !== "ok") return undefined;
      const after = serializeDevnote(operations.reduce(applyOperation, result.doc), before);
      if (after === before) return undefined;
      const { start, end, text } = minimalEdit(before, after);
      const range = new vscode.Range(document.positionAt(start), document.positionAt(end));
      shownText = after;
      return vscode.TextEdit.replace(range, text);
    };

    const applyOperations = (operations: Operation[]) => {
      edits = edits.then(async () => {
        const edit = editFor(operations);
        if (!edit) return;
        const change = new vscode.WorkspaceEdit();
        change.set(document.uri, [edit]);
        if (!(await vscode.workspace.applyEdit(change))) {
          vscode.window.showErrorMessage("Devnote could not update the file with your last change.");
          show();
        }
      });
    };

    /** Asks the page for changes it has not sent yet. */
    const flush = () =>
      new Promise<Operation[]>((resolve) => {
        const request = nextRequest++;
        const finish = (operations: Operation[]) => {
          clearTimeout(timer);
          flushes.delete(request);
          resolve(operations);
        };
        const timer = setTimeout(() => finish([]), FLUSH_TIMEOUT_MS);
        flushes.set(request, finish);
        send({ type: "flush", request });
      });

    const subscriptions = [
      webview.onDidReceiveMessage((message: FromPage | { type: "openAsText" }) => {
        switch (message.type) {
          case "ready":
            return show();
          case "edit":
            return applyOperations(message.operations);
          case "flushed":
            return flushes.get(message.request)?.(message.operations);
          case "undo":
          case "redo":
            // Waits for typing sent just before the key press, so that it is what gets undone.
            return edits.then(() => vscode.commands.executeCommand(message.type));
          case "openAsText":
            return vscode.commands.executeCommand("vscode.openWith", document.uri, "default");
        }
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document === document && !isShown(document.getText())) show();
      }),
      vscode.workspace.onWillSaveTextDocument((event) => {
        // A hidden page has already sent everything, and is no longer running.
        if (event.document !== document || showingError || !panel.visible) return;
        event.waitUntil(
          flush().then(async (operations) => {
            await edits;
            const edit = editFor(operations);
            return edit ? [edit] : [];
          }),
        );
      }),
    ];
    panel.onDidDispose(() => {
      for (const subscription of subscriptions) subscription.dispose();
    });

    show();
  }
}

function editorPage(webview: vscode.Webview, assets: vscode.Uri) {
  const url = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(assets, file));
  const from = webview.cspSource;
  // Nothing may load from the internet. Excalidraw needs inline styles.
  const policy = [
    "default-src 'none'",
    `script-src ${from}`,
    `style-src ${from} 'unsafe-inline'`,
    `font-src ${from} data:`,
    `img-src ${from} data: blob:`,
    `connect-src ${from}`,
  ].join("; ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${policy}">
  <link rel="stylesheet" href="${url("main.css")}">
</head>
<body data-assets="${url("")}">
  <div id="root"></div>
  <script type="module" src="${url("main.js")}"></script>
</body>
</html>`;
}

function errorPage(webview: vscode.Webview, error: string) {
  const nonce = crypto.randomUUID();
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'">
</head>
<body>
  <h2>Devnote can't show this file</h2>
  <p>${escapeHtml(error)}</p>
  <p>The file has not been changed.</p>
  <button id="open">Open as text</button>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById("open").onclick = () => vscode.postMessage({ type: "openAsText" });
  </script>
</body>
</html>`;
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);
}
