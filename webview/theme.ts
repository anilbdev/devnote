import { useSyncExternalStore } from "react";
import { findTheme, type Theme, type ThemeId } from "../src/themes";

/** VS Code marks the page with the kind of theme in use. */
export function isLightTheme() {
  return document.body.matches(".vscode-light, .vscode-high-contrast-light");
}

let theme: Theme = findTheme(undefined);
const listeners = new Set<() => void>();

/** The look of the note itself, which the user picks with a command. */
export function showTheme(id: ThemeId) {
  theme = findTheme(id);
  document.body.dataset.theme = theme.id;
  for (const listener of listeners) listener();
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => theme,
  );
}
