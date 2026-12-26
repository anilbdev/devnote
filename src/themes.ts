/**
 * How a note looks. A new theme needs an entry here, its id and description under
 * `kurukkanNotes.theme` in package.json, and its styles at the end of webview/main.css.
 */
export const THEMES = [
  { id: "default", label: "Default", detail: "Blocks have a background, and diagrams a border.", clearDiagrams: false },
  { id: "zen", label: "Zen", detail: "Text, code and diagrams blend into the page.", clearDiagrams: true },
] as const satisfies readonly {
  id: string;
  label: string;
  detail: string;
  /** Leaves out the background of a drawing, so that the page shows through. */
  clearDiagrams: boolean;
}[];

export type Theme = (typeof THEMES)[number];
export type ThemeId = Theme["id"];

/** Anything unknown, such as a theme from a newer version, is the default. */
export const findTheme = (id: unknown): Theme => THEMES.find((theme) => theme.id === id) ?? THEMES[0];
