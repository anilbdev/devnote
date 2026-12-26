/**
 * Moving through a note with the keyboard. The selected block is the one whose slot has the
 * focus, so moving redraws nothing.
 */
const TYPING = "input, textarea, select, [contenteditable=true]";
/** How far one key press scrolls a block that does not fit in the window. */
const STEP = 80;

export function selectSlot(slot: HTMLElement | null | undefined) {
  slot?.focus({ preventScroll: true });
}

export const slotOf = (element: Element | null) => element?.closest<HTMLElement>(".slot") ?? null;

/** Handles Escape, Enter and the up and down arrows. Returns whether the key meant something. */
export function onBlockKey(event: KeyboardEvent, start: (slot: HTMLElement) => boolean): boolean {
  const { key, target } = event;
  if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return false;
  if (!(target instanceof HTMLElement) || document.querySelector("dialog[open]")) return false;
  const slot = slotOf(target);

  if (key === "Escape") {
    if (slot) selectSlot(slot);
    else if (target.matches(TYPING)) target.blur();
    else return false;
    return true;
  }
  if (target.closest(TYPING) || target.closest(".bar")) return false;
  if (key === "Enter") {
    if (target.closest("button, a")) return false;
    const chosen = slot ?? firstOnScreen();
    if (!chosen) return false;
    selectSlot(chosen);
    return start(chosen);
  }
  if (key === "ArrowDown" || key === "ArrowUp") return move(slot, key === "ArrowDown");
  return false;
}

function move(slot: HTMLElement | null, down: boolean): boolean {
  if (!slot || !isOnScreen(slot)) {
    const first = firstOnScreen();
    selectSlot(first);
    return first !== undefined;
  }
  // The rest of a long block comes before the next block.
  const { top, bottom } = (slot.querySelector(".block") ?? slot).getBoundingClientRect();
  const hidden = down ? bottom - window.innerHeight : -top;
  if (hidden > 1) {
    window.scrollBy(0, Math.min(hidden, STEP) * (down ? 1 : -1));
    selectSlot(slot);
    return true;
  }
  const next = down ? slot.nextElementSibling : slot.previousElementSibling;
  // At either end the browser scrolls as usual, such as up to the title.
  if (!(next instanceof HTMLElement) || !next.matches(".slot")) return false;
  selectSlot(next);
  const fits = next.offsetHeight <= window.innerHeight;
  next.scrollIntoView({ block: fits ? "nearest" : down ? "start" : "end" });
  return true;
}

function isOnScreen(slot: Element) {
  const { top, bottom } = slot.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
}

/** The first block that starts in the window, or the one that fills it. */
function firstOnScreen(): HTMLElement | undefined {
  let filling: HTMLElement | undefined;
  for (const slot of document.querySelectorAll<HTMLElement>(".slot")) {
    const { top, bottom } = slot.getBoundingClientRect();
    if (top >= window.innerHeight) break;
    if (top >= 0) return slot;
    if (bottom > 0) filling = slot;
  }
  return filling;
}
