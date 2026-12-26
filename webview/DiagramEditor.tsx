import "./assetPath";
import { Excalidraw, MainMenu, restore, serializeAsJSON } from "@excalidraw/excalidraw";
import type { BinaryFileData, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef } from "react";
import type { Scene } from "../src/operations";
import { readDataURL, shrinkImage } from "./shrinkImage";
import { isLightTheme } from "./theme";

const USER_INPUT = ["pointerdown", "keydown", "paste", "drop"] as const;

type Props = {
  scene: Scene;
  /** Called on every change. `take` returns the drawing, or nothing if it is the same. */
  onChange(take: () => Scene | undefined): void;
};

/** Reads `scene` once. Give it a new `key` to show another drawing. */
export default function DiagramEditor({ scene, onChange }: Props) {
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  /** The drawing as the file has it, to tell real changes from selection and scrolling. */
  const saved = useRef<string>(undefined);
  /** Excalidraw tidies a drawing as it loads. That alone must not mark the file as changed. */
  const touched = useRef(false);

  useEffect(() => {
    const onInput = (event: Event) => {
      // The Enter that opened this editor may still be held down.
      if (event instanceof KeyboardEvent && event.repeat) return;
      touched.current = true;
    };
    for (const name of USER_INPUT) window.addEventListener(name, onInput, true);
    return () => {
      for (const name of USER_INPUT) window.removeEventListener(name, onInput, true);
    };
  }, []);

  const take = (): Scene | undefined => {
    if (!api.current) return undefined;
    const json = serializeAsJSON(
      api.current.getSceneElementsIncludingDeleted(),
      api.current.getAppState(),
      api.current.getFiles(),
      "local",
    );
    const changed = touched.current && json !== saved.current;
    saved.current = json;
    return changed ? { ...JSON.parse(json), source: "kurukkan-notes" } : undefined;
  };

  /** Excalidraw asks for the id of a new picture first, and then uses the data it has under that id. */
  const addShrunk = async (file: File) => {
    const hash = await crypto.subtle.digest("SHA-1", await file.arrayBuffer());
    const id = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
    try {
      const small = await shrinkImage(file);
      if (small) {
        const dataURL = await readDataURL(small);
        const picture = { id, mimeType: "image/webp", dataURL, created: Date.now() } as BinaryFileData;
        api.current?.addFiles([picture]);
      }
    } catch (error) {
      // Excalidraw then stores the picture itself, or says what is wrong with it.
      console.error("Kurukkan Notes could not shrink a picture.", error);
    }
    return id;
  };

  return (
    <Excalidraw
      generateIdForFile={addShrunk}
      excalidrawAPI={(value) => {
        api.current = value;
      }}
      initialData={{ ...restore(scene, null, null), scrollToContent: true }}
      theme={isLightTheme() ? "light" : "dark"}
      onChange={() => onChange(take)}
      UIOptions={{
        canvasActions: {
          loadScene: false,
          saveToActiveFile: false,
          saveAsImage: false,
          export: false,
          toggleTheme: false,
        },
      }}
    >
      {/* The usual menu also has links to websites. */}
      <MainMenu>
        <MainMenu.DefaultItems.SearchMenu />
        <MainMenu.DefaultItems.Help />
        <MainMenu.DefaultItems.ClearCanvas />
        <MainMenu.Separator />
        <MainMenu.DefaultItems.ChangeCanvasBackground />
      </MainMenu>
    </Excalidraw>
  );
}
