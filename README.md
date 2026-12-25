# Devnote (working name)

A note file for developers: plain text, markdown and diagrams in one `.devnote` file, edited in VS Code.

**Status:** early proof of concept. You can write text blocks, draw diagrams, and add, move, delete and undo. Markdown blocks show as plain source for now; rendering comes next.

## The format

A `.devnote` file is JSON with an ordered list of blocks. See [examples/login-flow.devnote](examples/login-flow.devnote) for a file and [src/format.ts](src/format.ts) for the rules.

- Unknown fields and block types are kept when a file is saved.
- Files from a newer format version open read-only.
- Broken files are never overwritten.

## Working on it

```sh
npm install
npm test            # file format and note changes
npm run typecheck
npm run package     # makes an installable .vsix file
```

`npm run test:e2e` drives a real VS Code window. Set `VSCODE_PATH` to the VS Code program first. On a machine without a screen, run it through `xvfb-run -a`.

To try the editor, run `npm run build`, then `code --extensionDevelopmentPath="$PWD" examples/login-flow.devnote`. To make a new note, run **Devnote: New Note** from the command palette.
