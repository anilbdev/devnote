import { useSyncExternalStore } from "react";
import type { FromPage } from "../src/messages";
import type { ScrollPlace } from "./scrollPlace";

/** Kept while the tab is open, also when VS Code reloads the page after a change of tab. */
type PageState = { place?: ScrollPlace; isView?: boolean; showsToolbar?: boolean };

declare function acquireVsCodeApi(): {
  postMessage(message: FromPage): void;
  getState(): PageState | undefined;
  setState(state: PageState): void;
};

export const vscode = acquireVsCodeApi();
export const pageState = () => vscode.getState() ?? {};
export const remember = (state: PageState) => vscode.setState({ ...pageState(), ...state });

const listeners = new Set<() => void>();

/** For Ctrl+Shift+X, in every kind of editor. */
export function toggleToolbar(): true {
  remember({ showsToolbar: !pageState().showsToolbar });
  for (const listener of listeners) listener();
  return true;
}

export function useShowsToolbar(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => pageState().showsToolbar ?? false,
  );
}
