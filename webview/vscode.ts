import { useSyncExternalStore } from "react";
import type { FromPage } from "../src/messages";
import type { ScrollPlace } from "./scrollPlace";

/** Kept while the tab is open, also when VS Code reloads the page after a change of tab. */
type PageState = { place?: ScrollPlace; isView?: boolean; showsToolbar?: boolean; hidesTextToolbar?: boolean };

declare function acquireVsCodeApi(): {
  postMessage(message: FromPage): void;
  getState(): PageState | undefined;
  setState(state: PageState): void;
};

export const vscode = acquireVsCodeApi();
export const pageState = () => vscode.getState() ?? {};
export const remember = (state: PageState) => vscode.setState({ ...pageState(), ...state });

const listeners = new Set<() => void>();

/** For Ctrl+Shift+X in a markdown block, where the toolbar is long and hidden at first. */
export function toggleToolbar(): true {
  return change({ showsToolbar: !pageState().showsToolbar });
}

/** For Ctrl+Shift+X in a text block, where the toolbar is short and shown at first. */
export function toggleTextToolbar(): true {
  return change({ hidesTextToolbar: !pageState().hidesTextToolbar });
}

function change(state: PageState): true {
  remember(state);
  for (const listener of listeners) listener();
  return true;
}

const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useShowsToolbar = () => useSyncExternalStore(listen, () => pageState().showsToolbar ?? false);
export const useShowsTextToolbar = () => useSyncExternalStore(listen, () => !pageState().hidesTextToolbar);
