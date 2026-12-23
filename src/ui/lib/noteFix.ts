/**
 * The one-tap mends nodes offer (`NodeDef.noteFix`): which node has one, which of them make the picture being viewed, and setting them in one
 * undo step. Read from the node's own settings and the device class only; a tap changes those settings and nothing else.
 */
import { useSyncExternalStore } from 'react';
import { groupData, nodeAtPath, PATH_SEP } from '../../engine/group';
import { faceVersion, onFaceChange } from '../../engine/lib/face-signal';
import { lightDevice } from '../../engine/lib/device-class';
import type { AnyNodeDef, GraphDoc, NodeInstance, NoteFix, ParamDef } from '../../engine/types';
import type { Editor } from '../store/editor';
import { upstreamNodes } from './depthGuess';

/** Changes when a node face has something new to say: put it in the dependencies of whatever draws one. */
export const useFaceVersion = (): number => useSyncExternalStore(onFaceChange, faceVersion);

export function fixFor(def: AnyNodeDef | undefined, node: NodeInstance): NoteFix | null {
  if (!def?.noteFix || node.bypass) return null;
  const params: Record<string, unknown> = {};
  for (const [k, p] of Object.entries(def.params as Record<string, ParamDef>)) params[k] = node.params[k] ?? p.absent ?? p.default;
  return def.noteFix(params, { light: lightDevice() });
}

/** The node's note without the words the mend already says beside its button. */
export const noteWithout = (note: string, said: string): string => note.split('. ').filter((part) => part !== said).join('. ');

export interface FoundFix {
  /** The groups down to the node, then the node. */
  path: string[];
  fix: NoteFix;
}

/** Where a mend of the node at `path` has to be set: on a group that shows the setting and holds a value for it, that value wins. */
function targets(graph: GraphDoc, path: string[], fix: NoteFix): FoundFix[] {
  return Object.entries(fix.set).map(([key, value]) => {
    let at = path;
    let param = key;
    while (at.length > 1) {
      const group = nodeAtPath(graph, at.slice(0, -1).join(PATH_SEP));
      const shown = group && groupData(group).exposed.find((x) => x.node === at[at.length - 1] && x.param === param);
      if (!shown || !(shown.id in group.params)) break;
      at = at.slice(0, -1);
      param = shown.id;
    }
    return { path: at, fix: { ...fix, set: { [param]: value } } };
  });
}

/** The mends of the nodes that make what `viewed` shows (itself and everything upstream). */
export function fixesUpstream(graph: GraphDoc, registry: { get(type: string): AnyNodeDef | undefined }, viewed: string): FoundFix[] {
  const found = new Map<string, FoundFix[]>();
  for (const n of upstreamNodes(graph, viewed).nodes) {
    const fix = fixFor(registry.get(n.type), n);
    if (!fix) continue;
    // the passes of a Repeat are one node
    const path = n.id.split(PATH_SEP).filter((p) => !p.startsWith('~'));
    found.set(path.join(PATH_SEP), targets(graph, path, fix));
  }
  return [...found.values()].flat();
}

export function applyFixes(ed: Editor, fixes: readonly FoundFix[]): void {
  ed.asOneStep(() => {
    for (const f of fixes) ed.setParamsAt(f.path.slice(0, -1), f.path[f.path.length - 1], f.fix.set);
  });
}
