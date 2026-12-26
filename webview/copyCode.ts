/** The button that copies a code block. The preview and the editor put the same one beside the code. */
import { COPY, DONE } from "./icons";

const SHOW_COPIED_MS = 2000;

const BUTTON = `<button type="button" class="copy" aria-label="Copy">${COPY}${DONE}</button>`;

/** Takes the HTML of a code block. */
export const withCopyButton = (pre: string) => `<div class="code">${pre}${BUTTON}</div>`;

/** The same for the editor, which fills in the code itself. */
export function codeBox() {
  const template = document.createElement("template");
  template.innerHTML = withCopyButton("<pre><code></code></pre>");
  const box = template.content.firstElementChild as HTMLElement;
  const button = box.querySelector("button")!;
  button.contentEditable = "false";
  return { box, code: box.querySelector("code")!, button };
}

const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();

/** Handles the buttons of all code blocks on the page. Returns a function that stops it. */
export function handleCopyButtons(copy: (text: string) => void): () => void {
  const buttonAt = (event: Event) => (event.target as Element).closest<HTMLElement>("button.copy");
  const onMouseDown = (event: MouseEvent) => {
    // The cursor stays where someone is typing.
    if (buttonAt(event)) event.preventDefault();
  };
  const onClick = (event: MouseEvent) => {
    const button = buttonAt(event);
    // Markdown ends code with a line break, which would run a command pasted in a terminal.
    const text = button?.parentElement!.querySelector("pre")!.textContent.replace(/\n$/, "");
    if (!button || !text) return;
    copy(text);
    button.setAttribute("aria-label", "Copied");
    clearTimeout(timers.get(button));
    timers.set(
      button,
      setTimeout(() => button.setAttribute("aria-label", "Copy"), SHOW_COPIED_MS),
    );
  };
  document.addEventListener("mousedown", onMouseDown);
  document.addEventListener("click", onClick);
  return () => {
    document.removeEventListener("mousedown", onMouseDown);
    document.removeEventListener("click", onClick);
  };
}
