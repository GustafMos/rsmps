/**
 * UI state of the workflow features (Share, Queue, Templates, Stop-motion). Kept outside the Editor store on purpose: these panels are
 * mounted by <FeatureHost /> next to the editor's own dialogs, so they need no change to editor.ts.
 */
import { createStore } from './createStore';
import type { GraphDoc } from '../../engine/types';
import type { HeldNode } from '../../io/remote-hold';
import type { ShareKind, ShareReport } from '../../io/share';

export type FeatureDialog = 'share' | 'queue' | 'templates' | 'stopmotion' | 'golive' | 'vcam' | 'newgame' | 'newsite' | null;

export interface IncomingShare {
  /** A decoded and sanitized shared graph waiting for the user's yes. */
  graph?: GraphDoc;
  report?: ShareReport;
  /** 'game': open it as a game tab with a Play button. */
  kind?: ShareKind;
  /** Where it came from. */
  source: 'link' | 'file';
  error?: string;
}

/** Nodes of an opened file that were left switched off because they would load from the internet. */
export interface RemoteHold {
  held: HeldNode[];
  /** The tab they are in. */
  projectId: string | null;
}

export interface FeatureState {
  dialog: FeatureDialog;
  remoteHold: RemoteHold | null;
  incoming: IncomingShare | null;
  /** The start screen was dismissed for this session. */
  startDismissed: boolean;
}

export const featureStore = createStore<FeatureState>({ dialog: null, remoteHold: null, incoming: null, startDismissed: false });

export const openFeature = (dialog: FeatureDialog): void => featureStore.set((s) => ({ ...s, dialog }));
export const setIncoming = (incoming: IncomingShare | null): void => featureStore.set((s) => ({ ...s, incoming }));
/** A new blank project shows the start page again, even after "Start empty" was picked earlier. */
export const showStartAgain = (): void => featureStore.set((s) => ({ ...s, startDismissed: false }));
/** New project (new tab): its start page shows again. */
export const newBlankTab = (ed: { newProjectTab(): Promise<unknown> }): Promise<unknown> => {
  showStartAgain();
  return ed.newProjectTab();
};
export const dismissStart = (): void => featureStore.set((s) => ({ ...s, startDismissed: true }));
export const setRemoteHold = (remoteHold: RemoteHold | null): void => featureStore.set((s) => ({ ...s, remoteHold }));
