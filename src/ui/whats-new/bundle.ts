/** The file that goes with "Send results": the results plus the test project of every Broken try, in one JSON file. */
import { reportFooter } from '../lib/bugReport';
import type { IssueTry } from './issue';
import { snapshotOf, type Results } from './results';

export const bundleFileName = (version: string): string => `rsmps-${version.replace(/[^\w.\-]+/g, '-')}-test-results.json`;

export interface BundleTry {
  id: string;
  title: string;
  version: string;
  result: 'works' | 'broken' | 'idea' | null;
  comment: string;
  /** Broken tries only: the test project (a normal project file). */
  project?: unknown;
  note?: string;
}

export interface ResultsBundle {
  kind: 'rsmps-test-results';
  version: string;
  app: string;
  browser: string;
  gpu: string;
  tries: BundleTry[];
}

/**
 * Pure. For each Broken try its project: the one saved when it was marked, else the open graph when that is this try's graph.
 * Nothing but the version, browser, GPU (the lines of the issue footer), the marks, notes and test projects.
 */
export function buildBundle(version: string, tries: readonly IssueTry[], r: Results, gpu: string, userAgent: string, openGraph?: { whatsNew?: { single?: string } | null } | null): ResultsBundle {
  const [app, browser, gpuLine] = reportFooter(gpu, userAgent).map((l) => l.replace(/^[A-Za-z]+: /, ''));
  return {
    kind: 'rsmps-test-results',
    version,
    app: app!,
    browser: browser!,
    gpu: gpuLine!,
    tries: tries.map((t) => {
      const rec = r[t.id];
      const out: BundleTry = { id: t.id, title: t.title, version: t.version, result: rec?.result ?? null, comment: rec?.comment ?? '' };
      if (rec?.result === 'broken') {
        let text = rec.project;
        if (!text && openGraph) text = snapshotOf(openGraph, t.id)?.project ?? (openGraph.whatsNew?.single === t.id ? JSON.stringify(openGraph) : undefined);
        if (text) {
          try {
            out.project = JSON.parse(text);
          } catch {
            out.note = 'The saved test project could not be read.';
          }
        } else out.note = rec.projectNote === 'too-big' ? 'The test project was too big to keep.' : 'No test project was saved for this try.';
      }
      return out;
    }),
  };
}

export const bundleHasProjects = (b: ResultsBundle): boolean => b.tries.some((t) => t.project !== undefined);
