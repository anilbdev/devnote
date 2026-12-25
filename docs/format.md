# The .kkn file format

Versions 1 and 2. The code that reads and checks files is [src/format.ts](../src/format.ts) and [src/text.ts](../src/text.ts); if this page and the code disagree, one of them has a bug.

A note is one UTF-8 JSON file, written with two-space indentation. Everything in the note is inside it, pictures included.

```json
{
  "type": "kurukkan-notes",
  "version": 1,
  "title": "Login flow",
  "blocks": [
    {
      "id": "b1",
      "type": "text",
      "content": ["Token refresh fails after 1 hour.", "Check the clock on the server."]
    },
    {
      "id": "b2",
      "type": "markdown",
      "content": ["## Suggested fix", "", "Call `refresh()` before the token expires."]
    },
    {
      "id": "b3",
      "type": "diagram",
      "engine": "excalidraw",
      "caption": "Token refresh",
      "data": { "type": "excalidraw", "version": 2, "elements": [], "appState": {}, "files": {} }
    }
  ]
}
```

## The file

| Field | Meaning |
| --- | --- |
| `type` | Always `kurukkan-notes` |
| `version` | A whole number. 2 if a text block has formatted lines, otherwise 1 |
| `title` | Optional text |
| `blocks` | The blocks in page order |

The format was first called devnote. Files with the type `devnote`, or with a name ending in `.devnote`, follow the same rules. Apps must open them, and keep their `type` when saving.

An empty file counts as a new, empty note.

## Blocks

Every block has an `id`, which is non-empty text that is unique in the file and never changes, and a `type`.

| Type | Fields |
| --- | --- |
| `text` | `content`: a list of lines, each a string or a formatted line |
| `markdown` | `content`: a list of strings, one per line of source |
| `diagram` | `engine`: the drawing tool, only `excalidraw` so far. `data`: a complete Excalidraw scene. `caption`: optional text |

There is one entry per line so that Git shows which line changed. A diagram stores no preview, so the picture and the drawing can't disagree. `data` can be copied out to a normal `.excalidraw` file.

## Formatted lines (version 2)

In a text block, a list item or a line with bold, italic or strikethrough is an object. Every other line stays a string.

```json
[
  "A plain line",
  { "list": "ordered", "text": "First step" },
  { "list": "bullet", "indent": 1, "text": "A detail" },
  { "text": ["This is ", { "text": "important", "bold": true }] }
]
```

| Field | Meaning |
| --- | --- |
| `list` | `ordered` or `bullet`. Left out if the line is not a list item |
| `indent` | How far a list item is indented. Left out if 0. The editor goes up to 8 |
| `start` | The first number of an ordered list. Left out if 1 |
| `text` | A string, or a list of parts. A part is a string, or an object with `text` and any of `bold`, `italic` and `strike` set to `true` |

## Pictures

Pictures in a diagram are in `data.files` as data URLs, as Excalidraw does it. This editor stores new ones as WebP, at most 1440 pixels on the longest side. SVG pictures, and pictures that WebP would make bigger, stay as they are. Readers must accept every image type that Excalidraw accepts.

## Rules for apps

1. Keep unknown fields and unknown block types when saving. Show an unknown block as a placeholder.
2. Open a file with a newer `version` as read-only.
3. If the file is broken, show an error and never overwrite it.
4. Do not run HTML or scripts found in a note.
5. Write the lowest `version` that covers what is in the note, but never lower the version a file already has.

## Changing the format

Raise the version when an app that knows only the old version would show or save a note wrongly. Extra fields that old apps can ignore and keep do not need a new version. Old notes must always open without being changed.
