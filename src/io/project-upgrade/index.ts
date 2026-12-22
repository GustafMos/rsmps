/**
 * Project editions and upgrade steps (pure: no UI, no GPU).
 *
 * A project file carries `edition` (the behaviour edition it was made for; absent = 1) and `madeWith` (the app version that last
 * saved it). When a later version changes how something works, it adds an `UpgradeStep` here and keeps the old behaviour for old
 * editions. Opening an old project never converts it by itself: the person chooses (see src/ui/upgrade/UpgradeDialog.tsx).
 * Contract: docs/FORMATS.md, "Project editions and upgrade steps".
 */
import { GROUP_MAX_DEPTH, GROUP_TYPE, groupData } from '../../engine/group';
import type { GraphDoc, NodeInstance } from '../../engine/types';
import { APP_VERSION } from './version';

export { APP_VERSION } from './version';

export interface UpgradeStep {
  /** The edition this step starts from. */
  from: number;
  /** Always `from + 1`. */
  to: number;
  /** Plain words, e.g. "0.8 to 0.9". */
  title: string;
  /** Plain-word lines of what WILL change in this project. Empty = nothing visible changes. */
  changes(doc: GraphDoc): string[];
  /** The converted document. Pure: must not change its input. */
  run(doc: GraphDoc): GraphDoc;
}

/** The demo step is only for trying the "older version" dialog: a QA build (VITE_RSMPS_QA=1) AND `?upgrade-demo` in the page address. */
export function wantsDemoStep(qa: unknown, search: string): boolean {
  return !!qa && /[?&]upgrade-demo\b/.test(search);
}

/**
 * The chain, oldest first. Empty until a release really changes behaviour.
 * QA only: a build made with VITE_RSMPS_QA=1 and opened with `?upgrade-demo` adds one harmless demo step, so the "older version"
 * dialog can be tried and screenshotted. Without the flag a QA build has none; a normal build never has it.
 */
export const UPGRADE_STEPS: UpgradeStep[] = [];

if (wantsDemoStep(import.meta.env?.VITE_RSMPS_QA, typeof location === 'undefined' ? '' : location.search)) {
  UPGRADE_STEPS.push({
    from: 1,
    to: 2,
    title: 'Demo step',
    changes: () => ['Demo: nothing really changes'],
    run: (doc) => ({ ...doc }),
  });
}

/** The edition this build makes: 1 + the number of chained steps. */
export function currentEdition(steps: readonly UpgradeStep[] = UPGRADE_STEPS): number {
  return steps.reduce((m, s) => Math.max(m, s.to), 1);
}

/** The edition a project was made for (absent = 1). */
export function editionOf(doc: Pick<GraphDoc, 'edition'>): number {
  const e = doc.edition;
  return typeof e === 'number' && Number.isInteger(e) && e >= 1 ? e : 1;
}

/** True when the project is from an older edition than this build makes. */
export function isOlder(doc: Pick<GraphDoc, 'edition'>, steps: readonly UpgradeStep[] = UPGRADE_STEPS): boolean {
  return editionOf(doc) < currentEdition(steps);
}

/** True when the project was made by a newer build than this one. */
export function isNewer(doc: Pick<GraphDoc, 'edition'>, steps: readonly UpgradeStep[] = UPGRADE_STEPS): boolean {
  return editionOf(doc) > currentEdition(steps);
}

/** The steps from the project's edition up to the current one, in order. Throws a readable error when the chain has a gap. */
export function planUpgrade(doc: Pick<GraphDoc, 'edition'>, steps: readonly UpgradeStep[] = UPGRADE_STEPS): UpgradeStep[] {
  const cur = currentEdition(steps);
  const out: UpgradeStep[] = [];
  for (let e = editionOf(doc); e < cur; e++) {
    const s = steps.find((x) => x.from === e);
    if (!s) throw new Error(`This project cannot be converted: the step from ${editionLabel(e, steps)} is missing.`);
    out.push(s);
  }
  return out;
}

export interface UpgradeReport {
  title: string;
  changes: string[];
}

/** What the plan would change, step by step (nothing is converted). */
export function previewUpgrade(doc: GraphDoc, steps: readonly UpgradeStep[] = UPGRADE_STEPS): UpgradeReport[] {
  const plan = planUpgrade(doc, steps);
  const out: UpgradeReport[] = [];
  let d = doc;
  for (const s of plan) {
    out.push({ title: s.title, changes: s.changes(d) });
    d = { ...s.run(d), edition: s.to };
  }
  return out;
}

/** Run the whole chain. The input is not changed; the result has `edition` set to the current one. */
export function runUpgrade(doc: GraphDoc, steps: readonly UpgradeStep[] = UPGRADE_STEPS): { doc: GraphDoc; report: UpgradeReport[] } {
  const plan = planUpgrade(doc, steps);
  const report: UpgradeReport[] = [];
  let d = doc;
  for (const s of plan) {
    report.push({ title: s.title, changes: s.changes(d) });
    d = { ...s.run(d), edition: s.to };
  }
  return { doc: plan.length ? { ...d, edition: currentEdition(steps) } : doc, report };
}

/** Number of changed things in a report (the "<n> things changed" line). */
export function changeCount(report: readonly UpgradeReport[]): number {
  return report.reduce((n, r) => n + r.changes.length, 0);
}

/** A plain label for an edition ("0.8 and earlier" for 1). Later editions are added together with their step. */
export function editionLabel(n: number, steps: readonly UpgradeStep[] = UPGRADE_STEPS): string {
  if (n <= 1) return '0.8 and earlier';
  const s = steps.find((x) => x.to === n);
  const m = s && /^(.+?) to /.exec(s.title);
  return m ? m[1]!.trim() : `edition ${n}`;
}

/** The label for a project, with the app version that saved it when known ("0.8 and earlier (saved by 0.8.3)"). */
export function madeInLabel(doc: Pick<GraphDoc, 'edition' | 'madeWith'>, steps: readonly UpgradeStep[] = UPGRADE_STEPS): string {
  const base = editionLabel(editionOf(doc), steps);
  return doc.madeWith ? `${base} (saved by ${doc.madeWith})` : base;
}

/**
 * Apply `fn` to every node of the document, also inside groups (and groups inside groups). `fn` returns the node to keep (the same
 * object when nothing changes). The input is not changed; unchanged branches are shared.
 */
export function mapNodesDeep(doc: GraphDoc, fn: (node: NodeInstance) => NodeInstance): GraphDoc {
  const walk = (nodes: NodeInstance[], depth: number): NodeInstance[] => {
    let changed = false;
    const out = nodes.map((n) => {
      let cur = fn(n);
      if (cur.type === GROUP_TYPE && depth < GROUP_MAX_DEPTH && Array.isArray((cur.params as { nodes?: unknown }).nodes)) {
        const inner = groupData(cur).nodes;
        const mapped = walk(inner, depth + 1);
        if (mapped !== inner) cur = { ...cur, params: { ...cur.params, nodes: mapped } };
      }
      if (cur !== n) changed = true;
      return cur;
    });
    return changed ? out : nodes;
  };
  const nodes = walk(doc.nodes, 0);
  return nodes === doc.nodes ? doc : { ...doc, nodes };
}

/** Stamp a document for saving: the app version that saves it. Edition is left as it is (an old project keeps its edition until converted). */
export function stampSave<T extends GraphDoc>(doc: T): T {
  return doc.madeWith === APP_VERSION ? doc : { ...doc, madeWith: APP_VERSION };
}

/** A new document starts in the current edition. */
export function withCurrentEdition<T extends GraphDoc>(doc: T): T {
  return { ...doc, edition: currentEdition(), madeWith: APP_VERSION };
}

export const EDITION_MAX = 9999;
export const MADE_WITH_RE = /^[0-9A-Za-z.+-]{1,40}$/;
