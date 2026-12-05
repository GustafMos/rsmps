/**
 * Routes the sound of a Screen Capture (tab or system sound the user shared) into the audio engine, the way a webcam's microphone is:
 * every Screen Capture node that has "Include sound" on, whose Sound output is wired, and whose capture carries a sound track gets
 * that capture's stream. Everything else gets null. Pure apart from the injected calls, so the mapping can be tested.
 */
import { groupData, GROUP_MAX_DEPTH, GROUP_TYPE } from '../engine/group';
import type { GraphDoc } from '../engine/types';

export const SCREEN_NODE = 'screen-in';

/** Every capture id kept by a Screen Capture node of the graph (also inside groups): the captures to keep open. */
export function screenCaptureIds(graph: GraphDoc): Set<string> {
  const ids = new Set<string>();
  const walk = (nodes: GraphDoc['nodes'], depth: number) => {
    for (const n of nodes) {
      if (n.type === SCREEN_NODE && n.params.captureId) ids.add(String(n.params.captureId));
      if (n.type === GROUP_TYPE && depth < GROUP_MAX_DEPTH) walk(groupData(n).nodes, depth + 1);
    }
  };
  walk(graph.nodes, 0);
  return ids;
}

/** Screen Capture nodes whose Sound output is wired to something and whose Include sound is on: id -> captureId. */
export function screenSoundNodes(graph: GraphDoc): Map<string, string> {
  const out = new Map<string, string>();
  for (const n of graph.nodes) {
    if (n.type !== SCREEN_NODE || n.bypass || !n.params.sound || !n.params.captureId) continue;
    if (graph.edges.some((e) => e.from.node === n.id && e.from.port === 'audio')) out.set(n.id, String(n.params.captureId));
  }
  return out;
}

/** True when some Screen Capture sound is wired: the audio engine must run (the Enable audio prompt). */
export function screenAudioWired(graph: GraphDoc): boolean {
  return graph.nodes.some((n) => n.type === SCREEN_NODE && !n.bypass && !!n.params.sound && graph.edges.some((e) => e.from.node === n.id && e.from.port === 'audio'));
}

export class ScreenAudioRouter {
  private graph: GraphDoc | null = null;
  private attached = new Map<string, MediaStream>();

  constructor(
    private setLiveStream: (nodeId: string, stream: MediaStream | null) => void,
    /** The sound stream of a live capture (null: none, or sharing stopped). */
    private streamOf: (captureId: string) => MediaStream | null,
  ) {}

  setGraph(graph: GraphDoc): void {
    this.graph = graph;
    this.sync();
  }

  /** A capture started, changed or stopped. */
  refresh(): void {
    this.sync();
  }

  private sync(): void {
    const want = new Map<string, MediaStream>();
    if (this.graph) {
      for (const [nodeId, captureId] of screenSoundNodes(this.graph)) {
        const s = this.streamOf(captureId);
        if (s && s.getAudioTracks().length > 0) want.set(nodeId, s);
      }
    }
    for (const id of [...this.attached.keys()]) {
      if (!want.has(id)) {
        this.setLiveStream(id, null);
        this.attached.delete(id);
      }
    }
    for (const [id, stream] of want) {
      if (this.attached.get(id) === stream) continue;
      this.setLiveStream(id, stream);
      this.attached.set(id, stream);
    }
  }
}
