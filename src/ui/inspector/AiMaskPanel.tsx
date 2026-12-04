import { useEffect, useSyncExternalStore } from 'react';
import { AI_MASK_MODEL_IDS, modelEntry } from '../../io/model-catalogue';
import { modelStore, type ModelStatus, type ModelStore } from '../../io/models';
import { parsePoints, countText } from '../../engine/lib/ai-mask-math';
import type { NodeInstance } from '../../engine/types';
import type { ProcessStatus } from '../../engine/process';
import type { ProcessJob } from '../../io/api';
import { isActiveJob } from '../lib/process';
import { useApp } from '../store/context';
import { ProcessPanel } from './ProcessPanel';

const MB = 1024 * 1024;

/** Both files as one download: what is on this computer, what is on its way, what went wrong. Pure (tested). */
export function aiMaskModelState(parts: readonly ModelStatus[], sizes: readonly number[]): { state: 'ready' | 'downloading' | 'failed' | 'absent'; received: number; total: number; error: string | null } {
  const total = sizes.reduce((a, b) => a + b, 0);
  let received = 0;
  parts.forEach((s, i) => {
    received += s.state === 'ready' ? sizes[i] : s.state === 'downloading' ? Math.min(sizes[i], s.received) : 0;
  });
  const failed = parts.find((s) => s.state === 'failed');
  const state = parts.every((s) => s.state === 'ready') ? 'ready' : parts.some((s) => s.state === 'downloading') ? 'downloading' : failed ? 'failed' : 'absent';
  return { state, received, total, error: failed && failed.state === 'failed' ? failed.error : null };
}

/** The sentence above the buttons. Pure (tested). */
export function aiMaskStateText(state: string, job: Pick<ProcessJob, 'state' | 'error'> | null, hasResult = false): string | null {
  if (job && isActiveJob(job as ProcessJob)) return null; // progress: the generic sentences
  if (job?.state === 'failed') return `Tracking failed: ${job.error ?? 'unknown error'}. Nothing was stored; the node shows the cutout of the frame you are on.`;
  if (state === 'none') return 'Not tracked yet: press Track subject through clip. Until then the cutout is made live on the frame you are on. A still picture never needs this.';
  if (state === 'missing') return 'The tracked cutout is gone (cleared storage, or another computer). The cutout is made live on the frame you are on. Press Track subject through clip again.';
  if (state === 'stale') return `Out of date: your points, or the clip before this node, changed after tracking. ${hasResult ? 'The cutout is made live on the frame you are on instead.' : ''} Press Track subject through clip again; it never restarts by itself.`;
  return null;
}

/** What the last tracking was. Pure (tested). */
export function aiMaskFacts(meta: Record<string, unknown>): string | null {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  if (!n(meta.tracked) && !n(meta.frames)) return null;
  const parts = [meta.still === true ? 'a still picture: one cutout for every frame' : `tracked ${n(meta.tracked)} of ${n(meta.frames)} frames`];
  if (typeof meta.note === 'string' && meta.note) parts.push(meta.note);
  parts.push(meta.provider === 'webgpu' ? 'on the GPU' : 'on the processor');
  if (typeof meta.item === 'number') parts.push(`batch item ${meta.item + 1} only`);
  return parts.join(' · ');
}

/** Download both files, one after the other (a failed first file must not leave the second one running unnoticed). */
export async function downloadAiMaskModel(store: ModelStore = modelStore()): Promise<void> {
  for (const id of AI_MASK_MODEL_IDS) {
    if (store.status(id).state === 'ready') continue;
    if ((await store.download(id)).state !== 'ready') return;
  }
}

/** The model's state as a React hook: re-renders when a download progresses. */
export function useAiMaskModel() {
  const store = modelStore();
  useSyncExternalStore((fn) => store.subscribe(fn), () => store.version);
  useEffect(() => {
    for (const id of AI_MASK_MODEL_IDS) void store.refresh(id);
  }, [store]);
  const entries = AI_MASK_MODEL_IDS.map((id) => modelEntry(id)!);
  return { store, entries, ...aiMaskModelState(AI_MASK_MODEL_IDS.map((id) => store.status(id)), entries.map((e) => e.bytes)) };
}

/** The "Needs the model" block: one Download button for both files. Shared by the inspector and the viewer. */
export function AiMaskDownload({ compact = false }: { compact?: boolean }) {
  const { ed } = useApp();
  const m = useAiMaskModel();
  const busy = m.state === 'downloading';
  return (
    <>
      <div className="rs-bake__state" role="status">
        {busy ? `The model is downloading… ${(m.received / MB).toFixed(0)} of ${(m.total / MB).toFixed(0)} MB` : 'Needs the AI Mask model (21 MB, downloaded once)'}
      </div>
      {busy && (
        <div className="rs-dlg__progress">
          <div className="rs-dlg__bar"><div style={{ width: `${Math.min(100, (m.received / Math.max(1, m.total)) * 100)}%` }} /></div>
        </div>
      )}
      {m.state === 'failed' && <p className="rs-addon__err" role="alert">{m.error}</p>}
      <div className="rs-insp__actions">
        {busy ? (
          <button className="rs-btn" onClick={() => AI_MASK_MODEL_IDS.forEach((id) => m.store.cancel(id))}>Cancel</button>
        ) : (
          <button className="rs-btn rs-btn--primary" onClick={() => void downloadAiMaskModel(m.store)}>{m.state === 'failed' ? 'Try again' : 'Download the model (21 MB)'}</button>
        )}
        {!compact && <button className="rs-btn" onClick={() => ed.openDialog('plugins')}>Details…</button>}
      </div>
    </>
  );
}

/**
 * Inspector section of the AI Mask node. Without the model: what it is and ONE button. With it: what to do (tap in the viewer), how
 * many points there are with "Clear points", and the tracking panel for clips (the generic process panel with this node's sentences).
 */
export function AiMaskPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const m = useAiMaskModel();
  const points = parsePoints(node.params.points);
  if (m.state !== 'ready') {
    const first = m.entries[0];
    return (
      <div className="rs-insp__sec rs-process">
        <div className="rs-caps">AI Mask</div>
        <AiMaskDownload />
        <p className="rs-insp__hint">
          SlimSAM (a small Segment Anything), two files, {(m.total / MB).toFixed(0)} MB together, {first.license.name} license, from {first.host}. Nothing is downloaded until you press Download; the files are checked against known checksums before they are used. The model runs on your own computer and nothing is uploaded.
        </p>
      </div>
    );
  }
  return (
    <>
      <div className="rs-insp__sec rs-process">
        <div className="rs-caps">Points</div>
        <div className="rs-bake__state" role="status">
          {points.length ? `${countText(points)}. Tap the picture to add more, tap a dot to delete it.` : 'No points yet. Tap the thing you want to cut out in the viewer.'}
        </div>
        <div className="rs-insp__actions">
          <button className="rs-btn rs-btn--danger" disabled={!points.length} onClick={() => ed.setParams(node.id, { points: [] })}>Clear points</button>
        </div>
      </div>
      <ProcessPanel
        node={node}
        runLabel="Track subject through clip"
        rerunLabel="Track subject through clip again"
        stateText={(status: ProcessStatus | null, job) => aiMaskStateText(status?.state ?? 'none', job, !!status?.result)}
        facts={(st) => aiMaskFacts(st.result?.meta ?? {})}
        hint="Only for a clip. Tap the subject on one frame (more where it changes a lot), then press this: it follows the subject forwards and backwards and saves the result with the project. A subject that leaves the picture leaves those frames empty."
      />
    </>
  );
}
