import "./assetPath";
import { Excalidraw, restore, serializeAsJSON } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { FromPage, Scene, ToPage } from "../src/messages";
import "./main.css";

declare function acquireVsCodeApi(): { postMessage(message: FromPage): void };

const vscode = acquireVsCodeApi();
const SEND_DELAY_MS = 250;
const USER_INPUT = ["pointerdown", "keydown", "paste", "drop"] as const;

function DiagramEditor() {
  const [shown, setShown] = useState<{ scene: Scene; readOnly: boolean; key: number }>();
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  /** The drawing as the file has it, to tell real changes from selection and scrolling. */
  const saved = useRef<string>(undefined);
  /** Excalidraw tidies a drawing as it loads. That alone must not mark the file as changed. */
  const touched = useRef(false);
  const readOnly = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const takeChange = (): Scene | undefined => {
    clearTimeout(timer.current);
    if (!api.current || readOnly.current) return undefined;
    const json = serializeAsJSON(
      api.current.getSceneElementsIncludingDeleted(),
      api.current.getAppState(),
      api.current.getFiles(),
      "local",
    );
    if (!touched.current || json === saved.current) {
      saved.current = json;
      return undefined;
    }
    saved.current = json;
    return { ...JSON.parse(json), source: "devnote" };
  };

  const onChange = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const scene = takeChange();
      if (scene) vscode.postMessage({ type: "edit", scene });
    }, SEND_DELAY_MS);
  };

  useEffect(() => {
    const onMessage = ({ data }: MessageEvent<ToPage>) => {
      if (data.type === "flush") {
        vscode.postMessage({ type: "flushed", request: data.request, scene: takeChange() });
        return;
      }
      clearTimeout(timer.current);
      touched.current = false;
      saved.current = undefined;
      readOnly.current = data.readOnly;
      setShown((last) => ({ ...data, key: (last?.key ?? 0) + 1 }));
    };
    const onInput = () => {
      touched.current = true;
    };
    window.addEventListener("message", onMessage);
    for (const name of USER_INPUT) window.addEventListener(name, onInput, true);
    vscode.postMessage({ type: "ready" });
    return () => {
      window.removeEventListener("message", onMessage);
      for (const name of USER_INPUT) window.removeEventListener(name, onInput, true);
    };
  }, []);

  if (!shown) return null;
  return (
    <Excalidraw
      key={shown.key}
      excalidrawAPI={(value) => {
        api.current = value;
      }}
      initialData={{ ...restore(shown.scene, null, null), scrollToContent: true }}
      viewModeEnabled={shown.readOnly}
      theme={document.body.classList.contains("vscode-dark") ? "dark" : "light"}
      onChange={onChange}
      UIOptions={{
        canvasActions: {
          loadScene: false,
          saveToActiveFile: false,
          saveAsImage: false,
          export: false,
          toggleTheme: false,
        },
      }}
    />
  );
}

const root = document.getElementById("root")!;

// VS Code has its own undo for the file. Excalidraw handles these keys first,
// and stopping them here prevents one key press from undoing twice.
root.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && (key === "z" || key === "y")) event.stopPropagation();
});

createRoot(root).render(<DiagramEditor />);
