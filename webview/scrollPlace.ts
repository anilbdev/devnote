/**
 * The block at the top of the window and how far it is from the top edge. Unlike a distance
 * in pixels, it stays right while the heights of blocks above are still guesses.
 */
export type ScrollPlace = { id: string; top: number };

export function currentPlace(page: Element): ScrollPlace | undefined {
  for (const slot of page.querySelectorAll<HTMLElement>(".slot[data-id]")) {
    const { top, bottom } = slot.getBoundingClientRect();
    if (bottom > 0) return { id: slot.dataset.id!, top };
  }
  return undefined;
}

export function scrollToPlace(page: Element, { id, top }: ScrollPlace) {
  const slot = page.querySelector(`.slot[data-id="${CSS.escape(id)}"]`);
  const moved = slot ? slot.getBoundingClientRect().top - top : 0;
  if (moved !== 0) window.scrollBy(0, moved);
}

/** Runs `change` and then puts the block at the top of the window back where it was. */
export function keepPlace(change: () => void) {
  const { style } = document.documentElement;
  // The browser does this for some changes. Left on, both would move the page.
  style.overflowAnchor = "none";
  const place = currentPlace(document.body);
  change();
  if (place) scrollToPlace(document.body, place);
  requestAnimationFrame(() => {
    style.overflowAnchor = "";
  });
}
