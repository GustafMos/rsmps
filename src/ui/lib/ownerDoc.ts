import { createContext, useContext } from 'react';

/**
 * The document a piece of UI lives in. The main window by default; a popped-out panel (PopoutWindow) provides its own popup document, so
 * menus, floating panels and pop-ups opened from inside it appear in that window (and not behind it in the main one).
 */
export const OwnerDocContext = createContext<Document | null>(null);

export function useOwnerDoc(): Document {
  return useContext(OwnerDocContext) ?? document;
}

/** The window of `useOwnerDoc()`: its size, its pointer and key events. */
export function useOwnerWin(): Window {
  return useOwnerDoc().defaultView ?? window;
}
