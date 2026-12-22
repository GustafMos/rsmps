/** Which Page node is open in the phone's full-screen block editor (ui/responsive/PhoneShell.tsx). */
import { createStore, useSelector } from '../store/createStore';

export const pageSheetStore = createStore<{ node: string | null }>({ node: null });
export const usePageSheet = <T,>(sel: (s: { node: string | null }) => T): T => useSelector(pageSheetStore, sel);
export const openPageSheet = (node: string | null): void => pageSheetStore.set({ node });
