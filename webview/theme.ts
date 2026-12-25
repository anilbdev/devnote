/** VS Code marks the page with the kind of theme in use. */
export function isLightTheme() {
  return document.body.matches(".vscode-light, .vscode-high-contrast-light");
}
