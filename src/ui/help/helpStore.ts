/** State of the Help panel: which handbook page is open, the way back, and the search words. Outside the Editor store on purpose. */
import { createStore } from '../store/createStore';

export interface HelpState {
  open: boolean;
  page: string;
  /** Row of the page to scroll to and flash (`setting-<key>`, `socket-<port>`). */
  anchor: string | null;
  /** Pages visited before this one, newest last. */
  back: string[];
  query: string;
}

export const helpStore = createStore<HelpState>({ open: false, page: 'index', anchor: null, back: [], query: '' });

/** Open the panel on a page (the current page goes on the back stack). */
export function showHelp(page: string, anchor: string | null = null): void {
  helpStore.set((s) => ({ open: true, page, anchor, query: '', back: s.open && s.page !== page ? [...s.back, s.page].slice(-40) : s.back }));
}
export const closeHelp = (): void => helpStore.set((s) => ({ ...s, open: false }));
export function helpBack(): void {
  helpStore.set((s) => (s.back.length ? { ...s, page: s.back[s.back.length - 1]!, back: s.back.slice(0, -1), anchor: null, query: '' } : s));
}
export const setHelpQuery = (query: string): void => helpStore.set((s) => ({ ...s, query }));
/** The menu entry: open on the index. */
export const openHandbook = (): void => showHelp('index');
