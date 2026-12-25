import "./assetPath";
import { exportToSvg, restore } from "@excalidraw/excalidraw";
import type { Scene } from "../src/operations";
import { isLightTheme } from "./theme";

/** Pictures drawn before, so that scrolling back to a diagram does not draw it again. */
const drawn = new WeakMap<Scene, { isLight: boolean; picture: Promise<Blob> }>();

/** A diagram as a picture, with its fonts and images inside. */
export function drawPreview(data: Scene): Promise<Blob> {
  const isLight = isLightTheme();
  const last = drawn.get(data);
  if (last?.isLight === isLight) return last.picture;
  const picture = draw(data, isLight);
  drawn.set(data, { isLight, picture });
  return picture;
}

async function draw(data: Scene, isLight: boolean): Promise<Blob> {
  const { elements, appState, files } = restore(data, null, null);
  const svg = await exportToSvg({
    elements: elements.filter((element) => !element.isDeleted),
    appState: { ...appState, exportBackground: true, exportWithDarkMode: !isLight },
    files,
    exportPadding: 16,
  });
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
}
