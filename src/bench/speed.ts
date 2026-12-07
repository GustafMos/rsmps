/**
 * Speed report: renders the heaviest golden projects headless for N frames and writes a per-node timing table (docs/SPEED.md).
 *
 * Two passes per project, same frames: the first with the engine's normal timing (the page's CPU time per node: building the commands), the
 * second in measure mode (`Engine.measureGpu`, the Speed panel's "Include graphics card time": every node waits for the graphics card, so its
 * time includes the GPU work). GPU ms of a node is the difference (never below 0). Nodes that are cache hits cost nothing and are not in a
 * frame's timings, so a still node counts once in the run: the table shows ms per frame averaged over the frames.
 *
 * Numbers from a software GPU (CI) are only relative: use them to see which steps are heavy, not how fast a real computer is.
 */
import { performance } from 'node:perf_hooks';
import { GOLDEN, WIDTH, goldenHost, loadProject } from '../golden/golden-lib';
import { harness, type Harness } from '../engine/testing';
import type { GraphDoc } from '../engine/types';

export interface SpeedOptions {
  /** Frames timed per project (default 8). */
  frames?: number;
  /** Picture width (default 320). */
  width?: number;
  /** How many projects get a full table (default 5). */
  top?: number;
}

export interface NodeSpeed {
  id: string;
  type: string;
  title: string;
  /** ms per frame, averaged over the frames (CPU-side time only). */
  cpuMs: number;
  /** ms per frame including the wait for the graphics card. */
  totalMs: number;
  /** ms each time the node really rendered (a frame served from the cache does not count). */
  perRenderMs: number;
  /** The graphics card's share: totalMs - cpuMs (never below 0). */
  gpuMs: number;
  /** How many of the frames rendered this node (the rest were served from the cache). */
  rendered: number;
  /** Where the time goes: the graphics card, or the page's own processor. */
  runsOn: 'GPU' | 'CPU';
}

export interface ProjectSpeed {
  name: string;
  covers: string;
  width: number;
  height: number;
  frames: number;
  /** ms per frame for the whole picture (measure mode). */
  frameMs: number;
  nodes: NodeSpeed[];
}

export interface SpeedReport {
  width: number;
  frames: number;
  /** Every golden project, slowest first: ms per frame. */
  ranking: { name: string; frameMs: number }[];
  projects: ProjectSpeed[];
  slowest: (NodeSpeed & { project: string })[];
}

const frameSeconds = (g: GraphDoc, frames: number): number[] => {
  const total = Math.max(1, Math.round(g.project.duration * g.project.fps));
  return Array.from({ length: frames }, (_, i) => Math.floor((i * total) / frames) / g.project.fps);
};

function sizedGraph(g: GraphDoc, width: number): GraphDoc {
  const height = Math.max(2, Math.round((width * g.project.height) / g.project.width));
  return { ...g, project: { ...g.project, width, height } };
}

function outputOf(h: Harness, g: GraphDoc): string {
  const reg = h.registry;
  return (g.nodes.find((n) => reg.get(n.type)?.category === 'output' && reg.get(n.type)?.inputs.image) ?? g.nodes.find((n) => reg.get(n.type)?.category === 'output'))!.id;
}

/** Render the frames of one project once and return ms per frame and the summed per-node time. */
async function pass(h: Harness, g: GraphDoc, out: string, seconds: number[], measureGpu: boolean): Promise<{ wallMs: number; perNode: Map<string, { ms: number; frames: number }> }> {
  h.engine.measureGpu = measureGpu;
  h.engine.clear();
  const perNode = new Map<string, { ms: number; frames: number }>();
  const t0 = performance.now();
  for (const s of seconds) {
    const r = await h.engine.evaluate({ graph: g, node: out, seconds: s });
    if (r.errors.size) throw new Error([...r.errors].map(([k, v]) => `${k}: ${v}`).join('; '));
    await h.gpu.device.queue.onSubmittedWorkDone();
    for (const [id, ms] of r.timings) {
      const e = perNode.get(id) ?? { ms: 0, frames: 0 };
      e.ms += ms;
      e.frames++;
      perNode.set(id, e);
    }
  }
  h.engine.measureGpu = false;
  return { wallMs: performance.now() - t0, perNode };
}

export async function runSpeed(opts: SpeedOptions = {}): Promise<SpeedReport> {
  const frames = opts.frames ?? 8;
  const width = opts.width ?? 320;
  const h = await harness([], goldenHost);

  // 1. rank every golden project by what a few frames cost
  const ranking: { name: string; frameMs: number }[] = [];
  for (const spec of GOLDEN) {
    const g = sizedGraph(loadProject(spec.name), width);
    const out = outputOf(h, g);
    const seconds = frameSeconds(g, 3);
    await pass(h, g, out, seconds.slice(0, 1), false); // warm: shaders compile here, not in the timing
    const r = await pass(h, g, out, seconds, true);
    ranking.push({ name: spec.name, frameMs: r.wallMs / seconds.length });
  }
  ranking.sort((a, b) => b.frameMs - a.frameMs);

  // 2. the heaviest get the full table
  const projects: ProjectSpeed[] = [];
  for (const { name } of ranking.slice(0, opts.top ?? 5)) {
    const spec = GOLDEN.find((x) => x.name === name)!;
    const g = sizedGraph(loadProject(name), width);
    const out = outputOf(h, g);
    const seconds = frameSeconds(g, frames);
    await pass(h, g, out, seconds, false); // warm
    const cpu = await pass(h, g, out, seconds, false);
    const all = await pass(h, g, out, seconds, true);
    const nodes: NodeSpeed[] = [];
    for (const [id, a] of all.perNode) {
      const node = g.nodes.find((n) => n.id === id);
      const def = node ? h.registry.get(node.type) : undefined;
      const cpuMs = (cpu.perNode.get(id)?.ms ?? 0) / seconds.length;
      const totalMs = a.ms / seconds.length;
      const gpuMs = Math.max(0, totalMs - cpuMs);
      nodes.push({ id, type: node?.type ?? '?', title: def?.title ?? node?.type ?? id, cpuMs: Math.min(cpuMs, totalMs), totalMs, gpuMs, perRenderMs: a.ms / Math.max(1, a.frames), rendered: a.frames, runsOn: gpuMs >= cpuMs * 0.5 && !def?.cpu ? 'GPU' : 'CPU' });
    }
    nodes.sort((a, b) => b.totalMs - a.totalMs);
    projects.push({ name, covers: spec.covers, width: g.project.width, height: g.project.height, frames: seconds.length, frameMs: all.wallMs / seconds.length, nodes });
  }

  const slowest = projects
    .flatMap((p) => p.nodes.map((n) => ({ ...n, project: p.name })))
    .sort((a, b) => b.totalMs - a.totalMs)
    .slice(0, 5);
  return { width, frames, ranking, projects, slowest };
}

const f = (n: number) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2));

export function speedMarkdown(r: SpeedReport, note = ''): string {
  const out: string[] = [];
  out.push('# Speed report', '');
  out.push(
    `The heaviest golden projects, drawn headless at ${r.width} px wide for ${r.frames} frames. Times are milliseconds per frame (a node that is served from the cache costs nothing that frame, so a still node shows a small average; "ms per render" is what it costs each time it really renders).`,
    '"CPU" is the time the page spends giving the work to the graphics card; "GPU" is the extra time until the card is done (measured with the Speed panel\'s "Include graphics card time" mode).',
    note ? `\n${note}\n` : '',
    '## The five slowest steps overall',
    '',
    '| # | Step | Project | ms per frame | ms per render | CPU ms | GPU ms | Runs on |',
    '|---|---|---|---|---|---|---|---|',
    ...r.slowest.map((n, i) => `| ${i + 1} | ${n.title} (\`${n.type}\`) | ${n.project} | ${f(n.totalMs)} | ${f(n.perRenderMs)} | ${f(n.cpuMs)} | ${f(n.gpuMs)} | ${n.runsOn} |`),
    '',
    '## Heaviest projects',
    '',
    '| Project | ms per frame |',
    '|---|---|',
    ...r.ranking.slice(0, 10).map((p) => `| ${p.name} | ${f(p.frameMs)} |`),
    '',
  );
  for (const p of r.projects) {
    out.push(`## ${p.name}`, '', `${p.covers}. ${p.width}x${p.height}, ${p.frames} frames, ${f(p.frameMs)} ms per frame in all.`, '', '| Node | Type | ms per frame | ms per render | CPU ms | GPU ms | Rendered in frames | Runs on |', '|---|---|---|---|---|---|---|---|');
    for (const n of p.nodes.slice(0, 15)) out.push(`| ${n.id} | ${n.type} | ${f(n.totalMs)} | ${f(n.perRenderMs)} | ${f(n.cpuMs)} | ${f(n.gpuMs)} | ${n.rendered}/${p.frames} | ${n.runsOn} |`);
    if (p.nodes.length > 15) out.push(`| _${p.nodes.length - 15} more nodes_ | | ${f(p.nodes.slice(15).reduce((s, n) => s + n.totalMs, 0))} | | | | | |`);
    out.push('');
  }
  return out.join('\n');
}
