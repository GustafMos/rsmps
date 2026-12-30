import type { NodeInstance } from '../../engine/types';
import type { ProcessStatus } from '../../engine/process';
import type { ProcessJob } from '../../io/api';
import { isActiveJob } from '../lib/process';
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
      runLabel="Find"
      rerunLabel="Find again"
      stateText={(status: ProcessStatus | null, job) => matchCutStateText(status?.state ?? 'none', job)}
      facts={(st) => matchCutFacts(st.result?.meta ?? {})}
      hint="Looks at every picture once, on your device. Face and Object use the same finders as Face Tracker and Object Detection."
    />
  );
}
