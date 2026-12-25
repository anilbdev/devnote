// Imported before Excalidraw, which reads this when it loads its fonts.
(window as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH =
  `${document.body.dataset.assets!.replace(/\/$/, "")}/`;
