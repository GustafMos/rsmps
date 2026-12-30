import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { REGION_MODEL } from '../../engine/lib/match-region-bridge';
import { hasRegion } from '../../engine/nodes/time/match-cut.node';
import { modelStore } from '../../io/models';
import type { NodeInstance } from '../../engine/types';
import type { ProcessStatus } from '../../engine/process';
import type { ProcessJob } from '../../io/api';
import { isActiveJob } from '../lib/process';
import { useShell } from '../responsive/shellStore';
import { useApp } from '../store/context';
import { useSelector } from '../store/createStore';
import { useIsPhone } from '../viewer/toolDock';
import { endPick, matchPickStore, startPick } from '../viewer/matchPick';
import { ProcessPanel } from './ProcessPanel';

/** The sentence above the Find button. Pure. */
export function matchCutStateText(state: string, job: Pick<ProcessJob, 'state' | 'error'> | null): string | null {
  if (job && isActiveJob(job as ProcessJob)) return null;
  if (job?.state === 'failed') return `Find failed: ${job.error ?? 'unknown error'}`;
  if (state === 'none') return 'Your files play as they are. Press Find to line up the pattern.';
  if (state === 'missing') return 'The stored matches are gone. Press Find again.';
  if (state === 'stale') return 'Files or pattern changed since Find. The old matches are still used: press Find again.';
  if (state === 'done') return 'Matches found. Curve, timing and alignment change at once.';
  return null;
}

/** What Find found. Pure. */
export function matchCutFacts(meta: Record<string, unknown>): string | null {
  const found = Number(meta.found);
  const looked = Number(meta.looked);
  if (!Number.isFinite(found) || !Number.isFinite(looked)) return null;
  const total = Number(meta.total);
  return `found in ${found} of ${looked} pictures${total > looked ? ` · ${total} moments, only ${looked} looked at: raise Frame step for long videos` : ''}`;
}

/** Match Cut's Find button. With no files there is nothing to look at, so there is no button. */
export function MatchCutPanel({ node }: { node: NodeInstance }) {
  if (node.params.pattern === 'region' && (node.params.assets as string[] | undefined)?.length) return <RegionPanel node={node} />;
  return <FindSection node={node} />;
}

const MB = 1024 * 1024;

/** The one button that downloads the image model Custom region needs. */
function RegionDownload() {
  const store = modelStore();
  const { ed } = useApp();
  const s = store.status(REGION_MODEL.id);
  const busy = s.state === 'downloading';
  return (
    <>
      <div className="rs-bake__state" role="status">
        {busy ? `The model is downloading… ${(s.received / MB).toFixed(0)} of ${(s.total / MB).toFixed(0)} MB` : `Next: get the image model (${REGION_MODEL.sizeLabel}, downloaded once)`}
      </div>
      {busy && (
        <div className="rs-dlg__progress">
          <div className="rs-dlg__bar"><div style={{ width: `${Math.min(100, (s.received / Math.max(1, s.total)) * 100)}%` }} /></div>
        </div>
      )}
      {s.state === 'failed' && <p className="rs-addon__err" role="alert">{s.error}</p>}
      <div className="rs-insp__actions">
        {busy ? (
          <button className="rs-btn" onClick={() => store.cancel(REGION_MODEL.id)}>Cancel</button>
        ) : (
          <button className="rs-btn rs-btn--primary" onClick={() => void store.download(REGION_MODEL.id)}>{s.state === 'failed' ? 'Try again' : `Download the model (${REGION_MODEL.sizeLabel})`}</button>
        )}
        <button className="rs-btn" onClick={() => ed.openDialog('plugins')}>Details…</button>
      </div>
      <p className="rs-insp__hint">DINOv2 small, Apache-2.0 license, from huggingface.co. Nothing is downloaded until you press Download. It runs on your device and nothing is uploaded.</p>
    </>
  );
}

/** Custom region: one next step at a time: Draw pattern, then the model if it is missing, then Find. */
function RegionPanel({ node }: { node: NodeInstance }) {
  const app = useApp();
  const store = modelStore();
  useSyncExternalStore((fn) => store.subscribe(fn), () => store.version);
  useEffect(() => void store.refresh(REGION_MODEL.id), [store]);
  const phone = useIsPhone();
  const tab = useShell((s) => s.tab);
  const picking = useSelector(matchPickStore, (p) => p.node === app.ed.fullId(node.id));
  const drawn = hasRegion(node.params);
  const ready = store.status(REGION_MODEL.id).state === 'ready';
  const draw = (label: string, primary: boolean) => (
    <button className={`rs-btn${primary ? ' rs-btn--primary' : ''}`} onClick={() => startPick(app, node.id, phone ? tab : null)}>{label}</button>
  );

  if (picking || !drawn)
    return (
      <div className="rs-insp__sec rs-process">
        <div className="rs-caps">Custom region</div>
        <div className="rs-bake__state" role="status">
          {picking ? 'Drag a box around the pattern on the picture, then press Done.' : 'No pattern yet. Draw a box around the thing to look for.'}
        </div>
        <div className="rs-insp__actions">{picking ? <button className="rs-btn rs-btn--primary" onClick={() => endPick(app)}>Done</button> : draw('Draw pattern', true)}</div>
      </div>
    );
  if (!ready)
    return (
      <div className="rs-insp__sec rs-process">
        <div className="rs-caps">Custom region</div>
        <RegionDownload />
        <div className="rs-insp__actions">{draw('Change pattern', false)}</div>
      </div>
    );
  return <FindSection node={node} extra={<div className="rs-insp__actions">{draw('Change pattern', false)}</div>} />;
}

function FindSection({ node, extra }: { node: NodeInstance; extra?: ReactNode }) {
  const files = (node.params.assets as string[] | undefined)?.length ?? 0;
  if (!files)
    return (
      <div className="rs-insp__sec">
        <p className="rs-insp__hint">Playing made-up circles. Add pictures or videos to Files, then press Find here.</p>
      </div>
    );
  return (
    <ProcessPanel
      node={node}
      extra={extra}
      runLabel="Find"
      rerunLabel="Find again"
      stateText={(status: ProcessStatus | null, job) => matchCutStateText(status?.state ?? 'none', job)}
      facts={(st) => matchCutFacts(st.result?.meta ?? {})}
      hint={node.params.pattern === 'region' ? 'Looks for what is in your box in every picture once, on your device. A few seconds per picture without a graphics card.' : 'Looks at every picture once, on your device. Face and Object use the same finders as Face Tracker and Object Detection.'}
    />
  );
}
