# Change log

What changed in each version, newest first. The layout follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and version numbers follow [Semantic Versioning](https://semver.org).

## [0.12.0] - 2026-12-27

### Added

- Headings, text colours and a highlighter in text blocks, from three new icons in the toolbar. The colours change with your VS Code theme so that they stay easy to read.
- Text copied from a text block keeps its colours, headings and lists when you paste it into apps that accept formatting, such as Word or Gmail.

### Changed

- The toolbar of a text block shows by itself while you type in it. `Ctrl+Shift+X` (`Cmd+Shift+X` on a Mac) hides it for as long as the note is open, and no longer affects the toolbar of markdown blocks.
- The file format is now version 3. A note gets it only once it has a heading or a colour in a text block. Older versions of the extension open such a note as read-only.

## [0.11.0] - 2026-12-26

### Added

- A copy icon on code blocks, in View and Edit. It shows when you point at the code or type in it, copies only the code, and turns into a tick.

### Changed

- The toolbar has icons instead of words such as **Format**, **+ Table**, **Source** and **Done**. Rest the pointer on one to see what it does and its shortcut.

## [0.10.0] - 2026-12-26

### Added

- Themes. The command **Kurukkan Notes: Change Theme** offers the usual look and **Zen**, where text, code and diagrams have no background or border and blend into the page.
- Move through a note with the keyboard: Escape stops typing and keeps the block selected, Up and Down select another block, and Enter types in it or opens the diagram. Up and Down work in View too.
- `Ctrl+Shift+V` (`Cmd+Shift+V` on a Mac) switches between View and Edit. It no longer pastes without formatting in a markdown block.

### Changed

- The command to switch is now called **Toggle View / Edit Mode**, and is always in the Command Palette. It was missing when another tab was in front of the note.

## [0.9.0] - 2026-12-25

### Added

- Type in markdown blocks the way they look, without seeing markdown. Bold is bold, and code keeps its colours. The note still holds markdown, and only the parts you edit are written again.
- **+ Table** lets you pick the size of a table on a grid. Tab goes to the next cell, and buttons add or delete rows and columns.
- A toolbar for text and markdown blocks. `Ctrl+Shift+X` (`Cmd+Shift+X` on a Mac) shows and hides it, as in Microsoft Teams.
- Tables, lists and formatting copied from web pages, Word or Teams keep their form when pasted into a markdown block you are typing in.

### Changed

- Strikethrough moved from `Ctrl+Shift+X` to `Ctrl+Alt+X` (`Cmd+Option+X` on a Mac).
- A click on a markdown block no longer shows its source. The **Source** button does.

## [0.8.1] - 2026-12-25

### Changed

- Code in markdown gets colours without a language after the opening ```, when it is clear which language it is. Labels such as `python3` work too, and Dart, Dockerfile, PowerShell and Scala are new.
- Code pasted into a markdown block without ``` around it shows as code. The note keeps the text as you pasted it.

### Fixed

- Code, tables and quotes in the markdown preview line up with text blocks and diagrams.

## [0.8.0] - 2026-12-25

### Added

- View mode, for reading. The switch at the top right shows the note with text and markdown formatted and diagrams as pictures, and nothing can be changed. Notes still open in Edit.
- In View, a click on a diagram shows it larger. Escape or another click closes it.
- The command **Kurukkan Notes: Switch Between View and Edit**, which you can give a keyboard shortcut.

### Changed

- Notes from a newer version of the format open in View, and Edit is turned off for them.
- A diagram that was already drawn shows at once when you scroll back to it.

## [0.7.0] - 2026-12-25

The first version for the VS Code Marketplace.

### Added

- Icon, screenshots, MIT licence and third-party licence notices.
- Works in folders you have not marked as trusted, because nothing in a note can run.

### Changed

- The extension is called Kurukkan Notes, and new notes end in `.kkn`. Notes ending in `.devnote` still open. Uninstall the old Devnote extension first, or both will want to open them.

### Removed

- The Liberation Sans font, which Excalidraw does not offer for drawing.

## [0.5.0] - 2026-12-25

### Changed

- Long notes open and respond much faster. Only blocks near the window are drawn, and typing redraws only the block being typed in.
- Pictures pasted into diagrams are stored as WebP, at most 1440 pixels on the longest side. Pictures already in a note stay as they are.
- Coming back to a note returns to the same block.

## [0.4.0] - 2026-12-25

### Added

- Numbered and bullet lists, bold, italic and strikethrough in text blocks. Notes that use them are saved as format version 2, which older versions open as read-only.
- A Preview button on markdown blocks.

### Fixed

- Pasted markdown shows rendered at once instead of staying as source.
- An answer wrapped in one big markdown code block is rendered.

## [0.3.0] - 2026-12-25

### Added

- Diagram previews on the page, and captions.

### Fixed

- Typing just before saving or switching tabs is never lost.
- Broken files are shown as an error and never overwritten.

## [0.2.0] - 2026-12-25

### Added

- Markdown blocks with highlighted code. Pasting on the page adds one markdown block.

## [0.1.0] - 2026-12-25

### Added

- Notes with text and diagram blocks: add, move, delete, undo and save.
