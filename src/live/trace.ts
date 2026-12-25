/**
 * Finds the shaders one graph uses, by running it: the real engine on a real (WebGPU) device, evaluated at many moments and
 * page inputs, with every render pipeline it makes written down and translated. Nodes that need what WebGL2 lacks are
 * reported by their titles.
 */
import { Engine } from '../engine/engine';
import { Registry } from '../engine/define';
import { Gpu } from '../engine/gpu/gpu';
import { setLightDevice, setLivePage, setTraceAll } from '../engine/lib/device-class';
import type { AnyNodeDef, GraphDoc, Host } from '../engine/types';
import { liveNodeIds, stampLive } from '../io/live-stamp';
import { restingInput, type PageInput } from './host';
import { shaderKey } from './hash';
import type { ShaderBook } from './shader-book';
import type { Translator } from './translate';

export interface TraceProblem {
  /** The node's title in the graph ('' = the engine itself). */
  node: string;
  reason: string;
}

export interface TraceSample {
  seconds: number;
  input: Partial<PageInput>;
  canvas: { width: number; height: number };
  light: boolean;
}

export interface TraceRequest {
  device: GPUDevice;
  registry: Registry;
  host: Host;
  graph: GraphDoc;
  /** The node whose picture the page shows. */
  output: string;
  port?: string;
  translate: Translator;
  /** Sections of the page: `position` runs from 0 to this. */
  sections?: number;
  samples?: TraceSample[];
}

export interface TraceResult {
  book: ShaderBook;
  problems: TraceProblem[];
  /** The ids of the node types the graph ran. */
  nodeTypes: string[];
}

/** The moments a trace looks at: along the whole page, with the pointer away and pressed, both screen shapes, both device classes. */
export function traceSamples(graph: GraphDoc, sections: number): TraceSample[] {
  const { width, height, duration } = graph.project;
  const long = Math.max(width, height);
  const shapes = [
    { width, height },
    { width: Math.round(long * 0.5625), height: long },
  ];
  const out: TraceSample[] = [];
  const steps = Math.max(8, sections * 6);
  for (let i = 0; i <= steps; i++) {
    const position = Math.min(sections - 0.001, (i / steps) * sections);
    const odd = i % 2 === 1;
    out.push({
      seconds: (i / steps) * duration * 1.37,
      input: {
        position,
        scroll: position / sections,
        speed: odd ? 1.5 : i % 4 === 0 ? 0 : -1.5,
        pointerX: odd ? 0.7 : -0.6,
        pointerY: odd ? -0.5 : 0.8,
        pointerSpeed: odd ? 1 : 0,
        press: i % 3 === 0 ? 1 : 0,
        // a project open beside the picture
        ...(odd ? { open: 1, openItem: i % sections, picture: i } : {}),
      },
      canvas: shapes[0],
      light: false,
    });
  }
  for (const f of [0, 0.3, 0.55, 1]) {
    const position = Math.min(sections - 0.001, f * sections);
    out.push({ seconds: f * duration, input: { position, scroll: f }, canvas: shapes[1], light: true });
  }
  out.push({ seconds: 0, input: {}, canvas: shapes[0], light: false });
  // a page that roams also has a moment with nothing open (-1)
  if (graph.nodes.some((n) => n.type === 'page-input' && n.params.moves === 'roam')) out.push({ seconds: 1, input: { position: -1 }, canvas: shapes[0], light: false });
  return out;
}

export async function traceShaders(req: TraceRequest): Promise<TraceResult> {
  const { device, host, translate, graph } = req;
  const sections = Math.max(1, req.sections ?? 3);
  const book: ShaderBook = {};
  const problems = new Map<string, TraceProblem>();
  const types = new Set<string>();
  /** Titles of the nodes rendering now (the innermost last). */
  const rendering: string[] = [];
  const problem = (reason: string) => {
    const node = rendering[rendering.length - 1] ?? '';
    problems.set(`${node}|${reason}`, { node, reason });
  };

  const titles = new Map(graph.nodes.map((n) => [n.id, n.label || req.registry.get(n.type)?.title || n.type]));
  const wrapped = new Map<AnyNodeDef, AnyNodeDef>();
  const registry = Object.create(req.registry) as Registry;
  registry.get = (id: string) => {
    const def = req.registry.get(id);
    if (!def?.render) return def;
    let w = wrapped.get(def);
    if (!w) {
      const render = def.render;
      w = {
        ...def,
        async render(ctx: Parameters<typeof render>[0]) {
          const title = titles.get(ctx.nodeId) ?? def.title;
          types.add(def.id);
          rendering.push(title);
          try {
            return await render.call(def, ctx);
          } catch (e) {
            problem((e as Error).message);
            throw e;
          } finally {
            rendering.splice(rendering.lastIndexOf(title), 1);
          }
        },
      } as AnyNodeDef;
      wrapped.set(def, w);
    }
    return w;
  };

  // watch the device: its own methods are put back afterwards
  const sources = new WeakMap<GPUShaderModule, string>();
  const restore: (() => void)[] = [];
  const hook = <T extends object, K extends keyof T>(obj: T, name: K, make: (real: T[K]) => T[K]) => {
    const own = Object.getOwnPropertyDescriptor(obj, name);
    const real = (obj[name] as (...a: unknown[]) => unknown).bind(obj) as T[K];
    Object.defineProperty(obj, name, { configurable: true, writable: true, value: make(real) });
    restore.push(() => (own ? Object.defineProperty(obj, name, own) : delete obj[name]));
  };
  const seen = (desc: GPURenderPipelineDescriptor) => {
    const stage = (s: GPUProgrammableStage | undefined, fallback: string) =>
      s ? { code: sources.get(s.module) ?? '', entry: s.entryPoint ?? fallback, constants: s.constants as Record<string, number> | undefined } : null;
    const vertex = stage(desc.vertex, 'vs_main')!;
    const fragment = stage(desc.fragment, 'fs_main');
    const key = shaderKey(vertex, fragment);
    if (book[key]) return;
    try {
      book[key] = {
        vs: translate({ wgsl: vertex.code, entry: vertex.entry, stage: 'vertex', constants: vertex.constants }),
        fs: fragment ? translate({ wgsl: fragment.code, entry: fragment.entry, stage: 'fragment', constants: fragment.constants }) : null,
      };
    } catch (e) {
      problem((e as Error).message);
    }
  };
  hook(device, 'createShaderModule', (real) => (desc) => {
    const module = real(desc);
    sources.set(module, desc.code);
    return module;
  });
  hook(device, 'createRenderPipeline', (real) => (desc) => {
    seen(desc);
    return real(desc);
  });
  hook(device, 'createRenderPipelineAsync', (real) => (desc) => {
    seen(desc);
    return real(desc);
  });
  hook(device, 'createComputePipeline', (real) => (desc) => {
    problem('uses a compute shader, which WebGL2 does not have');
    return real(desc);
  });
  hook(device, 'createComputePipelineAsync', (real) => (desc) => {
    problem('uses a compute shader, which WebGL2 does not have');
    return real(desc);
  });
  hook(device, 'createBuffer', (real) => (desc) => {
    if (desc.usage & GPUBufferUsage.STORAGE) problem('uses a storage buffer, which WebGL2 does not have');
    else if (desc.usage & GPUBufferUsage.MAP_READ) problem('reads pictures back from the graphics card, which would stall a live page');
    return real(desc);
  });

  const input = restingInput();
  const watched: Host = Object.create(host) as Host;
  watched.signal = (node, name, seconds) => {
    const own = node === 'page.input' ? input[name as keyof PageInput] : undefined;
    return typeof own === 'number' ? own : node === 'page.input' ? 0 : (host.signal?.(node, name, seconds) ?? 0);
  };

  const gpu = new Gpu(device);
  const engine = new Engine(gpu, registry, watched);
  setLivePage(device, true);
  // every look of a Look Slider is drawn, also those the visitor only swipes to later
  setTraceAll(device, true);
  try {
    const live = liveNodeIds(graph, req.registry);
    let tick = 0;
    for (const s of req.samples ?? traceSamples(graph, sections)) {
      Object.assign(input, restingInput(), s.input, { aspect: s.canvas.width / s.canvas.height });
      setLightDevice(s.light);
      const doc: GraphDoc = { ...graph, project: { ...graph.project, width: s.canvas.width, height: s.canvas.height } };
      engine.clear();
      const res = await engine.evaluate({ graph: stampLive(doc, live, ++tick), node: req.output, port: req.port, seconds: s.seconds, quality: 'preview' });
      await gpu.checkErrors();
      for (const [id, message] of res.errors) {
        // what a render threw is listed already, under the same title
        const node = titles.get(id) ?? id;
        problems.set(`${node}|${message}`, { node, reason: message });
      }
    }
  } finally {
    setLightDevice(false);
    setLivePage(device, false);
    setTraceAll(device, false);
    engine.clear();
    gpu.trim();
    for (const undo of restore.reverse()) undo();
  }
  return { book, problems: [...problems.values()], nodeTypes: [...types].sort() };
}
