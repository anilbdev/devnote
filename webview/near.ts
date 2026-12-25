import { flushSync } from "react-dom";
import { keepPlace } from "./scrollPlace";

/** How far outside the window blocks are prepared, so that they are ready when scrolled to. */
const AHEAD = "1000px";

const watched = new Map<Element, (near: boolean) => void>();
let observer: IntersectionObserver | undefined;

/** Calls back when the element comes near the window or leaves it. Returns how to stop. */
export function watchNear(element: Element, onChange: (near: boolean) => void) {
  observer ??= new IntersectionObserver(
    (entries) => {
      // Drawing blocks replaces guessed heights with real ones, which must not move the page.
      keepPlace(() =>
        flushSync(() => {
          for (const { target, isIntersecting } of entries) watched.get(target)?.(isIntersecting);
        }),
      );
    },
    // Without a root, the margin is ignored, because VS Code shows this page in a frame.
    { root: document, rootMargin: `${AHEAD} 0px` },
  );
  watched.set(element, onChange);
  observer.observe(element);
  return () => {
    watched.delete(element);
    observer?.unobserve(element);
  };
}

/** Draws every block the selection touches, so that copying a long selection misses nothing. */
export function drawSelected() {
  const selection = getSelection();
  if (!selection || selection.isCollapsed) return;
  flushSync(() => {
    for (const [element, onChange] of watched) {
      if (selection.containsNode(element, true)) onChange(true);
    }
  });
}
