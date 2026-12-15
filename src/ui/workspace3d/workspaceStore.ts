/**
 * 3D workspace: which node it is open for. Lives only in the window (not saved, not undoable). `path` is the group level the node
 * lives on, so the workspace closes by itself when the user steps out of that level.
 */
import { createStore, useSelector } from '../store/createStore';

export interface WorkspaceState {
  nodeId: string | null;
  path: readonly string[];
}

export const workspaceStore = createStore<WorkspaceState>({ nodeId: null, path: [] });

export const openWorkspace3d = (nodeId: string, path: readonly string[]): void => workspaceStore.set({ nodeId, path: [...path] });
export const closeWorkspace3d = (): void => workspaceStore.set((s) => (s.nodeId === null ? s : { nodeId: null, path: [] }));
export const useWorkspace3d = (): WorkspaceState => useSelector(workspaceStore, (s) => s);
