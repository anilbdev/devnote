# Notes for coding agents

Kurukkan Notes is a VS Code extension that edits `.kkn` files: one JSON file holding text, markdown and Excalidraw diagram blocks. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the commands and [docs/format.md](docs/format.md) for the format.

## Rules that must hold

- **A note is one file.** Pictures stay inside it. Do not move anything into separate files without the owner's agreement.
- **Never lose or damage a note.** Broken files and files from a newer format version are never written. Unknown fields and block types are kept. Opening a note must not change it.
- **Speed matters.** Typing in a note with thousands of blocks must stay instant. Measure before and after a change to the page.
- **Nothing loads from the internet, and nothing in a note runs.** The page has a strict Content Security Policy. Keep markdown-it's `html` off.
- **The format is versioned.** Follow "Changing the format" in docs/format.md, and update that page with the code.
- **Changes to `main` go through a pull request.** Never push to `main`, and never approve or merge a pull request. Only the owner does that.
- **A merged version bump goes to users.** Merging a new version in `package.json` to `main` publishes it to the Marketplace. Change the version only for a release.

## How it fits together

The JSON text document is the only source of truth. VS Code handles saving, undo and backups.

1. The page (`webview/`, React) shows the note. Each change is an *operation* (`src/operations.ts`), such as `setContent` or `move`.
2. The page applies the operation to what it shows and sends it to the extension. `webview/outbox.ts` holds typing for 250 ms so that a burst is one undo step.
3. The extension (`src/extension.ts`) applies the same operation to the file, as the smallest text edit (`minimalEdit` in `src/format.ts`).
4. When the file changes in another way, such as undo or Git, the extension sends the whole note again (`show`).
5. On save the extension first asks the page for unsent changes (`flush`).

| Where | What |
| --- | --- |
| `src/format.ts`, `src/text.ts` | The format: types, reading, checking, writing. No VS Code or browser code |
| `src/messages.ts` | Messages between page and extension |
| `src/keepUnchanged.ts` | Reuses old block objects after `show`, so that only changed blocks redraw |
| `webview/App.tsx` | The page, keyboard handling, and switching to the diagram editor |
| `webview/BlockView.tsx`, `near.ts` | One block. Far from the window it is an empty space of the same height |
| `src/themes.ts`, `webview/theme.ts` | The themes for notes, and the one in use. How to add one is at the top of `src/themes.ts` |
| `webview/blockKeys.ts` | Escape, Enter and the arrow keys between blocks. The selected block is the slot with the focus |
| `webview/scrollPlace.ts` | Keeps the page still while guessed heights become real |
| `webview/TextBlock.tsx`, `richText.ts` | Text blocks, using ProseMirror with one flat list of lines |
| `webview/copyText.ts` | What text blocks put on the clipboard for other apps: real colours, headings and lists, marked so that a text block reads them back exactly |
| `webview/ModeSwitch.tsx`, `ViewText.tsx` | The View and Edit switch, and text blocks in View, which have no editor behind them |
| `webview/MarkdownBlock.tsx`, `renderMarkdown.ts`, `highlight.ts` | Markdown blocks, their preview, code colours, and guessing the language |
| `webview/markdownDoc.ts` | Markdown to a ProseMirror document and back. Parts that were not edited keep their exact source |
| `webview/FormattedMarkdown.tsx`, `markdownEditor.ts` | Typing in formatted markdown: keys, typing shortcuts, tables, pasting |
| `webview/copyCode.ts` | The copy button on code blocks. The preview and the editor share it, and one listener handles all clicks |
| `webview/Toolbar.tsx`, `buttons.ts`, `icons.ts`, `vscode.ts` | The bar above a block, its pictures (from Lucide or drawn there), and what is kept while the tab is open |
| `webview/DiagramBlock.tsx`, `drawPreview.ts` | The diagram preview, and the larger picture in View. Drawn pictures are kept by their `data` object |
| `webview/DiagramEditor.tsx`, `shrinkImage.ts` | The Excalidraw editor, and pasted pictures to WebP |
| `esbuild.mjs`, `scripts/notices.mjs` | The build, bundled fonts and licence notices |

## Easy to get wrong

- The project was first called Devnote. The repository still has that name, and files ending in `.devnote` or with the type `devnote` must keep working.
- View must never change a note. The mode is kept in the page state (`vscode.setState`), not in the file, and `isView` is also true for notes from a newer version.
- The theme is the setting `kurukkanNotes.theme`, never part of the file. The page gets it before each first `show`. Styles for blocks use the variables at the top of `main.css`, so that a theme can change them.
- Text colours are saved as names. The shades are at the top of `main.css`, and the light ones again in `copyText.ts`; a test checks that they match and are readable. While text is copied in View, `data-copying` on the body switches to the light ones.
- A key handled inside a block must call `preventDefault`, or `blockKeys.ts` acts on it as well.
- A part of markdown that can't be written back the same becomes a `source` node in `markdownDoc.ts` and is edited as markdown. Never let a part drop out: anything the parser has no place for must end up in one. A new kind of node needs a case in the test with made-up documents.
- Only one markdown block is an editor at a time. The others are plain previews, which keeps long notes fast. Editor and preview must look the same, or the page jumps on a click.
- `BlockView` is memoised. Passing it a new object or function on each render makes every key press redraw every block. Put new actions in the `actions` object in `App.tsx`, which is made once.
- Blocks unmount when scrolled away. State kept only inside a block is lost. Copying a long selection in View first draws the blocks it covers (`drawSelected`).
- `IntersectionObserver` needs `root: document`, because the page is in a frame and `rootMargin` is ignored otherwise.
- VS Code also receives the page's key presses. A shortcut handled in the page must be stopped there, as `onKey` in `App.tsx` does.
- Excalidraw tidies a drawing when it opens. Only changes after user input may count, or opening a diagram would mark the note as changed.
- VS Code does not open custom text editors for files above 50 MB, and shows no warning when a note grows past that.
- The console message "Skipped glyph subsetting" from Excalidraw is expected. It wants `eval`, which is blocked.
- Bundling Excalidraw needs `conditions: ["production"]` in esbuild.
- In a brand new VS Code profile the first `.kkn` file can open as text. The e2e tests do a warm-up launch for this.
- In e2e tests, wait about a second after clicking into a text block before pressing Home or End.

## Before you finish

- Run `npm run typecheck`, `npm test` and the e2e tests that touch your change. Say plainly what you could not test. So far the tests have run only on Linux.
- Add a line to `CHANGELOG.md` for anything a user would notice, and update `README.md` if it says something that is no longer true.
- Write interface text and comments in short, plain sentences.

## Ideas for later

Drawing directly on the page, export to markdown, search across notes, rendering Mermaid, drag and drop for blocks, a warning before 50 MB, and a web app.
