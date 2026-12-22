/**
 * Small pictures of the layers, rendered on demand: one at a time, only for rows that ask (they are on screen), never while playing,
 * 400 ms after the last graph edit, and only when something upstream of the row (or the paused frame) changed.
 */
import { isLivePictureType } from '../../engine/lib/live-source';
import type { GraphDoc, ImageValue, MaskValue } from '../../engine/types';
import { OffscreenPresenter, imageToBlob } from '../../io/encode';
import type { AppCtx } from '../store/context';
import { pictureOutput } from './model';
import { upstreamKey } from './thumbKey';

const SIZE = 80;
const QUIET_MS = 400;

interface Want {
  node: string;
  /** Which output to show; absent = the node's picture. */
  port?: string;
  set: (url: string | null) => void;
}
const wants = new Set<Want>();
/** Last picture per node (url null = it could not be rendered: show the icon). */
const made = new Map<string, { key: string; url: string | null }>();
let timer: ReturnType<typeof setInterval> | undefined;
let busy = false;
let graph: GraphDoc | null = null;
let changed = 0;
let keys = new Map<string, string>();

async function render(app: AppCtx, node: string, asked?: string): Promise<string | null> {
  const { ed, io } = app;
  const n = ed.level.nodes.find((x) => x.id === node);
  const port = asked ?? pictureOutput(ed.registry, n) ?? (n?.type === 'stack' ? 'image' : undefined);
  if (!n || !port || (n.bypass && isLivePictureType(n.type))) return null;
  const g = ed.state.graph;
  let url: string | null = null;
  try {
    await io.evaluate(g, ed.fullId(node), {
      port,
      seconds: io.player.getState().seconds,
      item: ed.state.item,
      proxy: Math.min(1, SIZE / Math.max(g.project.width, g.project.height)),
      use: async (value) => {
        const v = value as ImageValue | MaskValue | null;
        if (v?.kind !== 'image' && v?.kind !== 'mask') return;
        const presenter = new OffscreenPresenter(io.engine.gpu, false);
        try {
          url = URL.createObjectURL(await imageToBlob(io.engine.gpu, v as ImageValue, 'image/png', undefined, presenter));
        } finally {
          presenter.dispose();
        }
      },
    });
  } catch {
    return null;
  }
  return url;
}

function tick(app: AppCtx): void {
  const { ed, io } = app;
  const state = io.player.getState();
  if (ed.state.graph !== graph) {
    graph = ed.state.graph;
    changed = performance.now();
    keys = new Map();
  }
  if (busy || state.playing || performance.now() - changed < QUIET_MS) return;
  for (const want of wants) {
    let base = keys.get(want.node);
    if (!base) keys.set(want.node, (base = upstreamKey(ed.level, want.node)));
    const key = `${base}@${state.seconds.toFixed(3)}/${ed.state.item}`;
    const id = `${want.node}.${want.port ?? ''}`;
    const have = made.get(id);
    if (have?.key === key) continue;
    busy = true;
    void render(app, want.node, want.port).then((url) => {
      busy = false;
      const old = made.get(id)?.url;
      made.set(id, { key, url });
      for (const w of wants) if (w.node === want.node && w.port === want.port) w.set(url);
      if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
    });
    return;
  }
}

/** Ask for the picture of a node for as long as its row is on screen; returns the way to stop asking. */
export function wantThumb(app: AppCtx, node: string, set: (url: string | null) => void, port?: string): () => void {
  const want = { node, port, set };
  wants.add(want);
  set(made.get(`${node}.${port ?? ''}`)?.url ?? null);
  timer ??= setInterval(() => tick(app), 120);
  return () => {
    wants.delete(want);
    if (!wants.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}
