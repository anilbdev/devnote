# Kurukkan Notes

Keep text, markdown and [Excalidraw](https://excalidraw.com) diagrams together in one file, on one scrolling page, without leaving VS Code.

Paste the answer an AI assistant gave you, sketch the architecture next to it, and write down what you found. It is all saved in a single `.kkn` file that you can keep beside your code and commit to Git.

![A note with a list, a rendered markdown answer with code, and a diagram](images/note.png)

> This is an early preview. It works, and the file format is versioned so that your notes keep opening, but expect things to change.

## Start a note

1. Open the Command Palette (`Ctrl+Shift+P`, or `Cmd+Shift+P` on a Mac).
2. Run **Kurukkan Notes: New Note** and choose where to save it.
3. Add blocks with the **+ Text**, **+ Markdown** and **+ Diagram** buttons.

Any file ending in `.kkn` opens in this editor. So do `.devnote` files, from before the extension had its name.

## What you can do

**Text.** Type `1.` and a space for a numbered list, or `-` and a space for bullets. Tab and Shift+Tab change the level. The toolbar above the block also has headings, text colours and a highlighter. Colours, headings and lists stay when you copy text into apps that accept formatting.

| Format | Windows and Linux | Mac |
| --- | --- | --- |
| Bold | `Ctrl+B` | `Cmd+B` |
| Italic | `Ctrl+I` | `Cmd+I` |
| Strikethrough | `Ctrl+Alt+X` | `Cmd+Option+X` |
| Hide or show the toolbar | `Ctrl+Shift+X` | `Cmd+Shift+X` |

**Markdown.** Paste a whole answer and it shows rendered, with tables and highlighted code. Code gets its colours even when it has no language name or no ``` around it, as long as it is clearly code. Click it to type in it the way it looks, and press Escape or the tick above the block when you are finished. The button beside the tick shows the markdown itself. Rest the pointer on any button to see what it does. Pasting on the page, outside any block, adds the text as a new markdown block.

**Code.** Point at a code block and press the copy icon at its top right. It copies only the code, in Edit and in View.

**Tables.** In a markdown block, press the table button and pick the size. Tab goes to the next cell and adds a row at the end, Enter goes down, and buttons add or delete rows and columns. A cell holds one line of text, because the table is saved as markdown.

![Filling in a table, with the toolbar above it](images/table.png)

**Diagrams.** Click a diagram to open the full Excalidraw editor, then **Done** to go back to the page. You can paste screenshots into a diagram too.

![The diagram editor](images/diagram.png)

**View and Edit.** Notes open in Edit. Press **View** at the top right to read: text and markdown show formatted, diagrams show as pictures, and nothing can be changed by accident. Click a diagram to see it larger, and press Escape to go back. `Ctrl+Shift+V` (`Cmd+Shift+V` on a Mac) and the command **Kurukkan Notes: Toggle View / Edit Mode** do the same as the buttons.

**Themes.** The command **Kurukkan Notes: Change Theme** changes how all your notes look. **Zen** takes away the backgrounds and borders of blocks, so that text, code and diagrams blend into the page. The theme is a VS Code setting and is not saved in the notes.

**Keyboard.** Press Escape to stop typing in a block. The block stays selected, with a line at its left.

| Key | What it does |
| --- | --- |
| Up and Down | Select the block above or below. A block taller than the window scrolls first |
| Enter | Type in the selected block, or open the selected diagram |
| Escape | Stop typing |
| `Ctrl+Shift+V` (`Cmd+Shift+V`) | Switch between View and Edit |

You can change the last one in VS Code under **Keyboard Shortcuts**.

**Everything else.** Move blocks up and down or delete them with the buttons that show when you point at a block. Undo, redo, save and auto save work as in any other VS Code editor. Long notes stay quick, because only the part near the window is drawn.

## Your notes stay yours

- A note is one JSON file on your disk. There is no account and no server.
- The extension collects no usage data, and the editor loads nothing from the internet. Images linked in markdown show as links.
- HTML and scripts inside markdown are shown as text and never run.

## Good to know

- Pictures pasted into a diagram are stored inside the note as WebP, at most 1440 pixels on the longest side, so that notes stay small. Keep the original if you need full quality.
- VS Code does not open notes above 50 MB in this editor. That is roughly 270 large screenshots in one note.
- Mermaid diagrams in markdown show as code.
- It runs in VS Code on the desktop, version 1.92 or later, not in the browser version.

## The file format

The format is open and [described here](docs/format.md), so other tools can read and write it.

## The name

Kurukkan is the Malayalam word for fox.

## Feedback

Found a problem or missing something? [Open an issue](https://github.com/anilbdev/devnote/issues). To work on the code, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Diagrams are drawn with Excalidraw, which is also MIT licensed. This project is not affiliated with Excalidraw. The licences of everything included are in `ThirdPartyNotices.txt` in the installed extension.
