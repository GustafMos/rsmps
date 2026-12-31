import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { REGION_MODEL } from '../../engine/lib/match-region-bridge';
import { hasRegion, holdSeconds, holdText, SHOWN, type HoldUnit } from '../../engine/nodes/time/match-cut.node';
import { modelStore } from '../../io/models';
import { resolveNodeParams } from '../../engine/engine';
import { effectiveDuration } from '../../engine/graph';
import { ACCEPT_ATTR, fileMatches } from '../components/Thumb';
import type { NodeInstance } from '../../engine/types';
import type { ProcessStatus } from '../../engine/process';
import type { ProcessJob } from '../../io/api';
import { isActiveJob } from '../lib/process';
import { useShell } from '../responsive/shellStore';
import { useApp, useDef, useEd } from '../store/context';
import { useSelector } from '../store/createStore';
import { useIsPhone } from '../viewer/toolDock';
import { endPick, matchPickStore, startPick } from '../viewer/matchPick';
import { ProcessPanel } from './ProcessPanel';

/** The sentence above the Process button. Pure. */
export function matchCutStateText(state: string, job: Pick<ProcessJob, 'state' | 'error'> | null): string | null {
  if (job && isActiveJob(job as ProcessJob)) return null;
  if (job?.state === 'failed') return `Process failed: ${job.error ?? 'unknown error'}`;
  if (state === 'none') return 'Your pictures play as they are. Press Process to line up the pattern.';
  if (state === 'missing') return 'The stored matches are gone. Press Process again.';
  if (state === 'stale') return 'Pictures or pattern changed since Process. The old matches are still used: press Process again.';
  if (state === 'done') return 'Matches found. Curve, timing and alignment change at once.';
  return null;
}

/** What Process found. Pure. */
export function matchCutFacts(meta: Record<string, unknown>): string | null {
  const found = Number(meta.found);
  const looked = Number(meta.looked);
  if (!Number.isFinite(found) || !Number.isFinite(looked)) return null;
  return `found in ${found} of ${looked} pictures${meta.capped ? ` · ${Number(meta.total)} moments, only ${looked} looked at: raise Frame step for long videos` : ''}`;
}

/** The project length that shows every match once (0: nothing to go by). Min match leaves out the weak ones, as in the render. Pure. */
export function matchCutLength(meta: Record<string, unknown>, minMatch: number, hold: number): { pictures: number; seconds: number } {
  const scores = Array.isArray(meta.scores) ? (meta.scores as number[]) : null;
  const pictures = scores ? scores.filter((s) => s >= minMatch).length : Number(meta.found) || 0;
  return { pictures, seconds: Math.round(pictures * hold * 1e9) / 1e9 };
}

/** "Set length": the project becomes exactly as long as the cuts, one undo step. */
function LengthRow({ node }: { node: NodeInstance }) {
  const { ed, io } = useApp();
  const def = useDef(node.type);
  const graph = useEd((s) => s.graph);
  const fullId = useEd((s) => (s.path.length ? [...s.path, node.id].join('/') : node.id));
  const status = io.processes.status(graph, fullId);
  if (!def || !status?.referenced || !status.result) return null;
  const p = resolveNodeParams(def, node.params) as unknown as { minMatch: number; hold: number; holdUnit: HoldUnit; holdFrames: number };
  const { pictures, seconds } = matchCutLength(status.result.meta, p.minMatch, holdSeconds(p, graph.project.fps));
  if (!pictures) return null;
  const what = `${pictures} ${pictures === 1 ? 'picture' : 'pictures'} × ${holdText(p)}`;
  // another node (a Media Timeline, say) decides the length: the button could do nothing
  if (effectiveDuration(graph, io.registry) !== null) return <p className="rs-insp__hint">Another node sets the project length.</p>;
  if (Math.abs(graph.project.duration - seconds) < 0.001) return <p className="rs-insp__hint">Project length fits: {what}.</p>;
  return (
    <div className="rs-insp__actions">
      <button className="rs-btn" onClick={() => ed.setOuterLoop(null, seconds)} title={`${what}: each match shows once`}>
        Set length to {Math.round(seconds * 1000) / 1000} s
      </button>
    </div>
  );
}

/** Match Cut's inspector: with nothing wired, the one-step "Add pictures"; otherwise Process (Custom region: Draw pattern first). */
export function MatchCutPanel({ node }: { node: NodeInstance }) {
  const wired = useEd((s) => s.level.edges.some((e) => e.to.node === node.id && e.to.port === 'pictures'));
  if (!wired) return <AddPictures node={node} />;
  if (node.params.pattern === 'region') return <RegionPanel node={node} />;
  return <FindSection node={node} />;
}

/** Choose files: they land in a new Media In wired into Pictures (one undo step). */
function AddPictures({ node }: { node: NodeInstance }) {
  const { ed, io } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const add = async (list: FileList | null) => {
    const files = Array.from(list ?? []).filter((f) => fileMatches(f, 'image-video'));
    if (!files.length) return;
    setBusy(true);
    try {
      const infos = await io.library.add(files);
      ed.addPicturesFor(node.id, 'pictures', infos.map((i) => i.id));
    } catch (err) {
      ed.toast(`Import failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rs-insp__sec rs-process">
      <div className="rs-bake__state" role="status">Playing made-up circles. Add your own pictures, or wire any picture into Pictures.</div>
      <div className="rs-insp__actions">
        <button className="rs-btn rs-btn--primary" onClick={() => input.current?.click()} disabled={busy}>{busy ? 'Importing…' : 'Add pictures'}</button>
      </div>
      <input ref={input} type="file" hidden multiple data-match-files accept={ACCEPT_ATTR['image-video']} onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
    </div>
  );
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

/** Custom region: one next step at a time: Draw pattern, then the model if it is missing, then Process. */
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

/** Optional ends of the run: scrub to a picture, take it as the first or the target, and the cuts move gradually between. */
function EndsRow({ node }: { node: NodeInstance }) {
  const { ed, io } = useApp();
  const graph = useEd((s) => s.graph);
  const fullId = useEd((s) => (s.path.length ? [...s.path, node.id].join('/') : node.id));
  if (!io.processes.status(graph, fullId)?.result) return null;
  const first = String(node.params.first ?? '');
  const target = String(node.params.target ?? '');
  const take = (param: 'first' | 'target') => {
    const id = SHOWN.get(fullId) ?? SHOWN.get(node.id);
    if (id) ed.setParams(node.id, { [param]: id });
    else ed.toast('Play or scrub to a picture first.');
  };
  return (
    <>
      <div className="rs-insp__actions">
        <button className="rs-btn" onClick={() => take('first')}>Start on this</button>
        <button className="rs-btn" onClick={() => take('target')}>End on this</button>
        {(first || target) && <button className="rs-btn" onClick={() => ed.setParams(node.id, { first: '', target: '' })}>Clear</button>}
      </div>
      <p className="rs-insp__hint">
        {first && target
          ? 'Cuts move gradually from your first picture to your target.'
          : first
            ? 'Starts on your picture and drifts away from it. Scrub to another and press End on this.'
            : target
              ? 'Works its way to your picture. Scrub to another and press Start on this.'
              : 'Optional: scrub to a picture to make the cuts start or end on it.'}
      </p>
    </>
  );
}

function FindSection({ node, extra }: { node: NodeInstance; extra?: ReactNode }) {
  return (
    <ProcessPanel
      node={node}
      extra={<><LengthRow node={node} /><EndsRow node={node} />{extra}</>}
      runLabel="Process"
      rerunLabel="Process again"
      stateText={(status: ProcessStatus | null, job) => matchCutStateText(status?.state ?? 'none', job)}
      facts={(st) => matchCutFacts(st.result?.meta ?? {})}
      hint={node.params.pattern === 'region' ? 'Looks for what is in your box in every picture once, on your device. A few seconds per picture without a graphics card.' : 'Looks at every picture once, on your device. Face and Object use the same finders as Face Tracker and Object Detection.'}
    />
  );
}
