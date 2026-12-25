import "./assetPath";
import { exportToSvg, restore } from "@excalidraw/excalidraw";
import type { Scene } from "../src/operations";
import { isLightTheme } from "./theme";

/** Draws a diagram as a picture, with its fonts and images inside. */
export async function drawPreview(data: Scene): Promise<Blob> {
  const { elements, appState, files } = restore(data, null, null);
  const svg = await exportToSvg({
    elements: elements.filter((element) => !element.isDeleted),
    appState: { ...appState, exportBackground: true, exportWithDarkMode: !isLightTheme() },
    files,
    exportPadding: 16,
  });
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
}
