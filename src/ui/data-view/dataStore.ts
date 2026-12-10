import { createStore, useSelector } from '../store/createStore';

/** The node the phone's full-screen Data sheet shows (a node id of the open level), or null while it is closed. */
export const dataSheetStore = createStore<{ node: string | null }>({ node: null });
export const useDataSheet = <T,>(sel: (s: { node: string | null }) => T): T => useSelector(dataSheetStore, sel);
export const openDataSheet = (node: string | null): void => dataSheetStore.set({ node });
