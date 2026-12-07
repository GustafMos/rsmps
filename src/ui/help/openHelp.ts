/**
 * "What's this?": opens the Help panel on the handbook page for one thing in the app. Context menus call this; the Help panel
 * (piece 12 of 0.8) listens for it. Until a listener is registered, calls are ignored.
 */
export type HelpTopic =
  | { kind: 'node'; type: string }
  | { kind: 'setting'; type: string; param: string }
  | { kind: 'socket'; type: string; port: string }
  | { kind: 'wire'; wireType: string }
  | { kind: 'page'; id: string };

let listener: ((t: HelpTopic) => void) | null = null;

export function onOpenHelp(fn: ((t: HelpTopic) => void) | null): void {
  listener = fn;
}

export function openHelp(t: HelpTopic): void {
  listener?.(t);
}
