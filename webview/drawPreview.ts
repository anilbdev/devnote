import "./assetPath";
import { exportToSvg, restore } from "@excalidraw/excalidraw";
import type { Scene } from "../src/operations";
import { isLightTheme } from "./theme";

/** Pictures drawn before, so that scrolling back to a diagram does not draw it again. */
const drawn = new WeakMap<Scene, { isLight: boolean; isClear: boolean; picture: Promise<Blob> }>();

/** A diagram as a picture, with its fonts and images inside. A clear one has no background. */
export function drawPreview(data: Scene, isClear: boolean): Promise<Blob> {
  const isLight = isLightTheme();
  const last = drawn.get(data);
  if (last?.isLight === isLight && last.isClear === isClear) return last.picture;
  const picture = draw(data, isLight, isClear);
  drawn.set(data, { isLight, isClear, picture });
  return picture;
}

async function draw(data: Scene, isLight: boolean, isClear: boolean): Promise<Blob> {
  const { elements, appState, files } = restore(data, null, null);
  const svg = await exportToSvg({
    elements: elements.filter((element) => !element.isDeleted),
    appState: { ...appState, exportBackground: !isClear, exportWithDarkMode: !isLight },
    files,
    exportPadding: 16,
  });
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
}
