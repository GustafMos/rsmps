/**
 * Match Cut, "Draw pattern": which node's reference picture is up for drawing on. Viewer only (not saved, not undoable). While it is
 * set, the viewer's copy of the graph lets that node show its reference picture whole and unmoved, with the box on it
 * (MatchRegionOverlay.tsx).
 */
import type { GraphDoc } from '../../engine/types';
import type { AppCtx } from '../store/context';
import { createStore } from '../store/createStore';
import { showTab } from '../responsive/shellStore';
import type { ShellState } from '../responsive/shellState';
import { patchNode } from './cropView';

export const matchPickStore = createStore<{ node: string | null; viewed: string | null; tab: ShellState['tab'] | null }>({ node: null, viewed: null, tab: null });

export const withReference = (graph: GraphDoc, fullId: string): GraphDoc => patchNode(graph, fullId, (n) => ({ ...n, params: { ...n.params, showRef: true } }));

/** Show the reference picture of the node (id on the shown level). On a phone the picture fills the View tab; `tab` is where Done goes back. */
export function startPick({ ed, io }: AppCtx, nodeId: string, phoneTab: ShellState['tab'] | null): void {
  const fullId = ed.fullId(nodeId);
  matchPickStore.set(() => ({ node: fullId, viewed: ed.state.viewedNodeId, tab: phoneTab }));
  io.player.pause();
  ed.setViewed(fullId);
  if (phoneTab) showTab('view');
}

/** Done: the viewer goes back to what it showed, the phone to where the button was. */
export function endPick({ ed }: AppCtx): void {
  const { node, viewed, tab } = matchPickStore.get();
  if (!node) return;
  matchPickStore.set(() => ({ node: null, viewed: null, tab: null }));
  if (ed.state.viewedNodeId === node && viewed) ed.setViewed(viewed);
  if (tab) showTab(tab);
}
