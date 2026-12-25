import "./assetPath";
import { Excalidraw, MainMenu, restore, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef } from "react";
import type { Scene } from "../src/operations";
import { isLightTheme } from "./theme";

const USER_INPUT = ["pointerdown", "keydown", "paste", "drop"] as const;

type Props = {
  scene: Scene;
  readOnly: boolean;
  /** Called on every change. `take` returns the drawing, or nothing if it is the same. */
  onChange(take: () => Scene | undefined): void;
};

/** Reads `scene` once. Give it a new `key` to show another drawing. */
export default function DiagramEditor({ scene, readOnly, onChange }: Props) {
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  /** The drawing as the file has it, to tell real changes from selection and scrolling. */
  const saved = useRef<string>(undefined);
  /** Excalidraw tidies a drawing as it loads. That alone must not mark the file as changed. */
  const touched = useRef(false);

  useEffect(() => {
    const onInput = () => {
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
    return changed ? { ...JSON.parse(json), source: "devnote" } : undefined;
  };

  return (
    <Excalidraw
      excalidrawAPI={(value) => {
        api.current = value;
      }}
      initialData={{ ...restore(scene, null, null), scrollToContent: true }}
      viewModeEnabled={readOnly}
      theme={isLightTheme() ? "light" : "dark"}
      onChange={() => {
        if (!readOnly) onChange(take);
      }}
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
