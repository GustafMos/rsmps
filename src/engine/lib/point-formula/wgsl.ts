/**
 * Point Expression on the graphics card: the same tree as compile.ts, written as a compute shader over the point textures
 * (PointsValue.gpu). The user's text is never pasted into the shader: numbers become float literals, names fixed locals (`w_<name>`),
 * functions fixed helpers. It matches run.ts (the processor path) within float tolerance, including `rand` and `noise`.
 * Only the textures the formula changes are written; the others are the input's own.
 */
import type { NodeGpu, PointsValue } from '../../types';
import { lit, MATH_HELPERS } from '../picture-formula/compile';
import { defaultPointSize, pointsBounds, type PointsBounds } from '../points';
import { extrasMatch, gpuPointsBounds, gpuPointsRows, isTextureValue, MAX_EXTRA_TEXTURES, planExtras, type ExtraLayout } from '../points-gpu';
import { NOISE_WGSL, pickOnCard, pointsForGpuOp } from '../points-gpu-ops';
import type { Program } from './compile';
import { isTempName, parseFormula, type Expr, type Statement } from './parse';
import type { FormulaClock } from './run';

/** Where each point word lives: texture and float inside it. */
const BUILT_IN: Record<string, [tex: 'pos' | 'col' | 'vel', lane: number]> = {
  x: ['pos', 0], y: ['pos', 1], z: ['pos', 2], size: ['pos', 3],
  r: ['col', 0], g: ['col', 1], b: ['col', 2], a: ['col', 3], age: ['vel', 3],
};
const NORMAL: Record<string, number> = { nx: 0, ny: 1, nz: 2 };
const XYZW = ['x', 'y', 'z', 'w'];

interface Plan {
  /** The other values as they will be after the formula (old places kept, new ones added). */
  layout: ExtraLayout;
  /** Names that were not there before. */
  added: Set<string>;
  /** How many extra textures the input has. */
  had: number;
  /** Textures the shader writes: 'pos', 'col', 'vel', 'ex0', 'ex1'. */
  writes: string[];
  /** The input has (or after upload will have) a velocity texture. */
  hasVel: boolean;
}

/** The first free run of `size` floats inside one texture, or -1. */
function freeOffset(layout: ExtraLayout, size: number): number {
  const used = new Set<number>();
  for (const e of layout) for (let c = 0; c < e.size; c++) used.add(e.offset + c);
  for (let t = 0; t < MAX_EXTRA_TEXTURES; t++) {
    for (let lane = 0; lane + size <= 4; lane++) {
      let free = true;
      for (let c = 0; c < size; c++) free &&= !used.has(t * 4 + lane + c);
      if (free) return t * 4 + lane;
    }
  }
  return -1;
}

/** What the shader has to read and write, or null when the textures cannot hold it (the processor does it then). */
function planFormula(raw: PointsValue, prog: Program): Plan | null {
  // `v` (velocity) as a value of one's own lives in another texture with another shape: left to the processor
  if (prog.reads.includes('v') || prog.values.includes('v')) return null;
  const onCardOnly = !!raw.gpu && raw.P.length < raw.count * 3;
  const current = raw.gpu && (onCardOnly || extrasMatch(raw)) ? raw.gpu.extra?.layout ?? [] : planExtras(raw.attrs);
  if (!current) return null;
  const layout = [...current];
  const added = new Set<string>();
  const had = current.length ? 1 + Math.max(...current.map((e) => Math.floor(e.offset / 4))) : 0;
  const add = (name: string, size: 1 | 3): boolean => {
    const offset = freeOffset(layout, size);
    if (offset < 0) return false;
    layout.push({ name, size, offset });
    added.add(name);
    return true;
  };
  if (prog.changes.some((w) => w in NORMAL)) {
    const N = layout.find((e) => e.name === 'N');
    if (N ? N.size !== 3 : !add('N', 3)) return null;
  }
  for (const name of prog.values) if (!layout.some((e) => e.name === name) && !add(name, 1)) return null;
  const writes = new Set<string>();
  for (const w of prog.changes) {
    if (w in BUILT_IN) writes.add(BUILT_IN[w][0]);
    else if (w in NORMAL) writes.add(`ex${Math.floor(layout.find((e) => e.name === 'N')!.offset / 4)}`);
  }
  for (const name of prog.values) writes.add(`ex${Math.floor(layout.find((e) => e.name === name)!.offset / 4)}`);
  const hasVel = raw.gpu ? !!raw.gpu.vel : raw.attrs.v?.size === 3 || raw.attrs.age?.size === 1;
  return { layout, added, had, writes: ['pos', 'col', 'vel', 'ex0', 'ex1'].filter((t) => writes.has(t)), hasVel };
}

const PT_HELPERS = /* wgsl */ `
// one correction step: the card's division may be a little short (6 / 3 just under 2), which floor() would show
fn pt_div(a: f32, b: f32) -> f32 { if (b == 0.0) { return 0.0; } let q = a / b; return q + pf_fin((a - q * b) / b); }
fn pt_mod(a: f32, b: f32) -> f32 {
  if (b == 0.0) { return 0.0; }
  var r = a - b * floor(pt_div(a, b));
  if (abs(a) >= abs(b) * 0.5) {
    if (b > 0.0) { if (r < 0.0) { r += b; } if (r >= b) { r -= b; } }
    else { if (r > 0.0) { r += b; } if (r <= b) { r -= b; } }
  }
  return r;
}
fn pt_sq(a: f32) -> f32 { return a * a; }
fn pt_cube(a: f32) -> f32 { return a * a * a; }
fn pt_fract(v: f32) -> f32 { return v - floor(v); }
fn pt_rand(v: f32) -> f32 {
  let c = clamp(v, -2.0e9, 2.0e9);
  let fl = floor(c);
  return hash01(bitcast<u32>(i32(fl)), u32(floor((c - fl) * 65536.0)) + 12345u);
}
fn pt_len2(a: f32, b: f32) -> f32 { return sqrt(a * a + b * b); }
fn pt_len3(a: f32, b: f32, c: f32) -> f32 { return sqrt(a * a + b * b + c * c); }
fn pt_pick(a: f32, b: f32, t: f32) -> f32 { if (t <= 0.0) { return a; } if (t >= 1.0) { return b; } return a + (b - a) * t; }
`;

const SIMPLE: Record<string, string> = {
  sin: 'sin', cos: 'cos', tan: 'tan', abs: 'abs', floor: 'floor', ceil: 'ceil', sign: 'sign', min: 'min', max: 'max', step: 'step',
  fract: 'pt_fract', round: 'pf_round', sqrt: 'pf_sqrt', exp: 'pf_exp', log: 'pf_log', rand: 'pt_rand', pow: 'pf_pow', atan2: 'pf_atan2',
  clamp: 'pf_clamp', mix: 'pf_mix', smoothstep: 'pf_smooth',
};

/** The statements as WGSL. Numbers go into `lets` (a plain literal would be worked out by the shader compiler, which rejects overflow). */
function writeBody(statements: Statement[]): { lets: string[]; lines: string[] } {
  const lets: string[] = [];
  const num = (v: number): string => {
    lets.push(`  let k${lets.length} = ${lit(v)};`);
    return `k${lets.length - 1}`;
  };
  const expr = (e: Expr): string => {
    switch (e.k) {
      case 'num': return num(e.v);
      case 'var': return `w_${e.name}`;
      case 'un': return e.op === '-' ? `(-${expr(e.a)})` : `pf_b(${expr(e.a)} == 0.0)`;
      case 'cond': return `select(${expr(e.b)}, ${expr(e.a)}, ${expr(e.c)} != 0.0)`;
      case 'bin': {
        if (e.op === '^' && e.b.k === 'num' && (e.b.v === 2 || e.b.v === 3)) return `${e.b.v === 2 ? 'pt_sq' : 'pt_cube'}(${expr(e.a)})`;
        const a = expr(e.a), b = expr(e.b);
        switch (e.op) {
          case '+': case '-': case '*': return `(${a} ${e.op} ${b})`;
          case '/': return `pt_div(${a}, ${b})`;
          case '%': return `pt_mod(${a}, ${b})`;
          case '^': return `pf_pow(${a}, ${b})`;
          case '&&': return `pf_b(${a} != 0.0 && ${b} != 0.0)`;
          case '||': return `pf_b(${a} != 0.0 || ${b} != 0.0)`;
          default: return `pf_b(${a} ${e.op} ${b})`; // the comparisons
        }
      }
      case 'call': {
        const a = e.args.map(expr);
        if (Object.prototype.hasOwnProperty.call(SIMPLE, e.fn)) return `${SIMPLE[e.fn]}(${a.join(', ')})`;
        switch (e.fn) {
          case 'length': return a.length === 1 ? `abs(${a[0]})` : `pt_len${a.length}(${a.join(', ')})`;
          case 'dist':
            return a.length === 4 ? `pt_len2(${a[0]} - ${a[2]}, ${a[1]} - ${a[3]})` : `pt_len3(${a[0]} - ${a[3]}, ${a[1]} - ${a[4]}, ${a[2]} - ${a[5]})`;
          case 'noise': return `noise3(vec3f(${a[0]}, ${a[1] ?? num(0)}, ${a[2] ?? num(0)}), 0u)`;
          default: return num(0); // unreachable: the parser only lets known functions through
        }
      }
    }
  };
  const lines = statements.map((st) => {
    const me = `w_${st.target}`;
    const rhs = expr(st.expr);
    const v = st.op === '=' ? rhs : st.op === '/=' ? `pt_div(${me}, ${rhs})` : `(${me} ${st.op[0]} ${rhs})`;
    return `  ${me} = pf_fin(${v});`;
  });
  return { lets, lines };
}

/** The whole compute shader for one formula on points laid out as `plan` says. Bindings: 0 uniform, 1-5 inputs, 6.. outputs. */
function shader(prog: Program, statements: Statement[], plan: Plan, pick: string | null): string {
  const { layout, added, writes } = plan;
  const at = (name: string) => layout.find((e) => e.name === name);
  const slot = (name: string): string | null => {
    const e = at(name);
    return e && !added.has(name) ? `ex${Math.floor(e.offset / 4)}0.${XYZW[e.offset % 4]}` : null;
  };
  const source = (w: string): string => {
    if (w in BUILT_IN) {
      const [t, lane] = BUILT_IN[w];
      return `${t}0.${XYZW[lane]}`;
    }
    if (w in NORMAL) {
      const e = at('N');
      return e && e.size === 3 && !added.has('N') ? `ex${Math.floor(e.offset / 4)}0.${XYZW[(e.offset % 4) + NORMAL[w]]}` : '0.0';
    }
    switch (w) {
      case 'index': return 'f32(i)';
      case 'id': return at('id')?.size === 1 ? slot('id') ?? 'f32(i)' : 'f32(i)';
      case 'count': return 'u.k.x';
      case 'pi': return 'u.k.y';
      case 'tau': return 'u.k.z';
      case 'time': return 'u.clock.x';
      case 'frame': return 'u.clock.y';
      case 'phase': return 'u.clock.z';
      case 'width01': return '(pos0.x - u.lo.x) * u.inv.x';
      case 'height01': return '(pos0.y - u.lo.y) * u.inv.y';
      case 'depth01': return '(pos0.z - u.lo.z) * u.inv.z';
      default: return isTempName(w) ? '0.0' : slot(w) ?? '0.0'; // a value of your own, or `selected`
    }
  };
  const { lets, lines } = writeBody(statements);
  const vars = [...prog.slots.keys()].map((w) => `  var w_${w}: f32 = ${source(w)};`);

  const picked = pick !== null ? slot(pick) : null;
  const store = (dst: string, was: string, word: string, limited = true): string =>
    `  ${dst} = ${picked && limited ? `pt_pick(${was}, pf_fin(w_${word}), ${picked})` : `pf_fin(w_${word})`};`;
  const out: string[] = [];
  for (const w of prog.changes) {
    if (w in BUILT_IN) {
      const [t, lane] = BUILT_IN[w];
      out.push(store(`${t}.${XYZW[lane]}`, `${t}0.${XYZW[lane]}`, w));
    }
  }
  if (added.has('N')) {
    const e = at('N')!;
    for (let c = 0; c < 3; c++) out.push(`  ex${Math.floor(e.offset / 4)}.${XYZW[(e.offset % 4) + c]} = 0.0;`);
  }
  for (const w of [...prog.changes.filter((c) => c in NORMAL), ...prog.values]) {
    const normal = w in NORMAL;
    const e = at(normal ? 'N' : w)!;
    const lane = (e.offset % 4) + (normal ? NORMAL[w] : 0);
    const dst = `ex${Math.floor(e.offset / 4)}.${XYZW[lane]}`;
    const was = added.has(e.name) ? '0.0' : `ex${Math.floor(e.offset / 4)}0.${XYZW[lane]}`;
    out.push(store(dst, was, w, w !== pick));
  }

  return `${MATH_HELPERS}${NOISE_WGSL}${PT_HELPERS}
struct U { head: vec4u, clock: vec4f, lo: vec4f, inv: vec4f, fill: vec4f, k: vec4f }
@group(0) @binding(0) var<uniform> u: U;
${['posIn', 'colIn', 'velIn', 'ex0In', 'ex1In'].map((n, i) => `@group(0) @binding(${i + 1}) var ${n}: texture_2d<f32>;`).join('\n')}
${writes.map((t, i) => `@group(0) @binding(${i + 6}) var ${t}Out: texture_storage_2d<rgba32float, write>;`).join('\n')}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let width = u.head.y;
  if (g.x >= width) { return; }
  let i = g.y * width + g.x;
  if (i >= u.head.x) { return; }
  let xy = g.xy;
  var pos = textureLoad(posIn, xy, 0);
  var col = textureLoad(colIn, xy, 0);
  var vel = vec4f(0.0);
  if (u.head.z == 1u) { vel = textureLoad(velIn, xy, 0); }
  var ex0 = vec4f(0.0);
  var ex1 = vec4f(0.0);
${Array.from({ length: plan.had }, (_, k) => `  ex${k} = textureLoad(ex${k}In, xy, 0);`).join('\n')}
  if (u.fill.x > 0.0) { pos.w = u.fill.x; }
  let pos0 = pos; let col0 = col; let vel0 = vel; let ex00 = ex0; let ex10 = ex1;
${lets.join('\n')}
${vars.join('\n')}
${lines.join('\n')}
${out.join('\n')}
  if (u.fill.y > 0.0) { pos.w = u.fill.y; }
${writes.map((t) => `  textureStore(${t}Out, xy, ${t});`).join('\n')}
}`;
}

interface Pipe { layout: GPUBindGroupLayout; pipeline: GPUComputePipeline }
/** Compiled formulas, by device: keyed on the shader itself (the text and the layout decide it). null = the card refused it. */
const pipes = new WeakMap<GPUDevice, Map<string, Promise<Pipe | null>>>();
const MAX_PIPELINES = 32;

export function formulaPipeline(device: GPUDevice, code: string, outputs: number): Promise<Pipe | null> {
  let cache = pipes.get(device);
  if (!cache) pipes.set(device, (cache = new Map()));
  const hit = cache.get(code);
  if (hit) {
    cache.delete(code);
    cache.set(code, hit);
    return hit;
  }
  device.pushErrorScope('validation');
  let made: Pipe | null = null;
  try {
    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' as const } },
        ...[1, 2, 3, 4, 5].map((binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' as const } })),
        ...Array.from({ length: outputs }, (_, i) => ({ binding: 6 + i, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only' as const, format: 'rgba32float' as const } })),
      ],
    });
    const module = device.createShaderModule({ label: 'point expression', code });
    made = { layout, pipeline: device.createComputePipeline({ label: 'point expression', layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module, entryPoint: 'main' } }) };
  } catch {
    made = null;
  }
  const result = device.popErrorScope().then((error) => (error ? null : made), () => null);
  cache.set(code, result);
  if (cache.size > MAX_PIPELINES) cache.delete(cache.keys().next().value as string);
  return result;
}

/**
 * The formula on the card, or null when the processor should do it: a small cloud on the processor, more values or changed textures
 * than the card takes, or a shader it refuses. `pick`: "Only selected" (null = every point). The result is GPU-only.
 */
export async function runFormulaOnGpu(gpu: NodeGpu, raw: PointsValue, text: string, prog: Program, clock: FormulaClock, pick: string | null = null): Promise<PointsValue | null> {
  if (raw.count <= 0 || !prog.steps.length || (!prog.changes.length && !prog.values.length) || !pickOnCard(pick)) return null;
  const plan = planFormula(raw, prog);
  if (!plan) return null;
  const parsed = parseFormula(text);
  if (!parsed.ok) return null;
  const device = gpu.device;
  // age written on points with no velocity texture makes one
  const makesVel = !plan.hasVel && plan.writes.includes('vel');
  if (plan.writes.length > device.limits.maxStorageTexturesPerShaderStage) return null;
  const pl = await formulaPipeline(device, shader(prog, parsed.statements, plan, pick), plan.writes.length);
  if (!pl) return null;
  const pv = pointsForGpuOp(gpu, raw);
  if (!pv) return null;
  const g = pv.gpu!;
  const n = pv.count;
  const onProcessor = pv.P.length >= n * 3;

  // constants of the whole cloud
  const fillerSize = !!g.made?.includes('size');
  const stale = fillerSize && !!g.cpuLike && !onProcessor; // a filler size from before the points moved
  const needBox = stale || ['width01', 'height01', 'depth01'].some((w) => prog.slots.has(w));
  let box: PointsBounds | null = null;
  if (needBox) box = onProcessor ? pointsBounds(pv) : await gpuPointsBounds(gpu, pv, true);
  const inv = [0, 1, 2].map((k) => (box && box.max[k] - box.min[k] > 1e-12 ? 1 / (box.max[k] - box.min[k]) : 0));
  const sizeIn = stale ? defaultPointSize(pv, box!) : 0;

  const rows = gpuPointsRows(n, g.width);
  const make = () => gpu.alloc(g.width, rows, 1, 'rgba32float').texture;
  const outputs = plan.writes.map(make);
  const written = (name: string): GPUTexture | undefined => outputs[plan.writes.indexOf(name)];
  const extraCount = plan.layout.length ? 1 + Math.max(...plan.layout.map((e) => Math.floor(e.offset / 4))) : 0;
  const extra = extraCount ? { layout: plan.layout, tex: Array.from({ length: extraCount }, (_, k) => written(`ex${k}`) ?? g.extra!.tex[k]) } : undefined;
  const vel = written('vel') ?? g.vel;
  const made = [...(g.made ?? []), ...(makesVel ? ['v'] : [])].filter(
    (k) => !(k === 'Cd' && ['r', 'g', 'b', 'a'].some((w) => prog.changes.includes(w))) && !prog.changes.includes(k),
  );
  const result = (): PointsValue => {
    const out: PointsValue = {
      kind: 'points', count: n, P: new Float32Array(0), attrs: {},
      // cpuLike: read back, it looks like the processor made it
      gpu: { width: g.width, pos: written('pos') ?? g.pos, col: written('col') ?? g.col, ...(vel ? { vel } : {}), ...(extra ? { extra } : {}), ...(made.length ? { made } : {}), cpuLike: true },
    };
    if (pv.tris) out.tris = pv.tris;
    if (pv.from) out.from = pv.from;
    return out;
  };

  const ubo = gpu.scratch(96, GPUBufferUsage.UNIFORM, 'point expression frame');
  const run = (sizeOut: number) => {
    const buf = new ArrayBuffer(96);
    new Uint32Array(buf, 0, 4).set([n, g.width, g.vel ? 1 : 0, 0]);
    new Float32Array(buf, 16, 20).set([
      clock.time, clock.frame, clock.phase, 0,
      box?.min[0] ?? 0, box?.min[1] ?? 0, box?.min[2] ?? 0, 0,
      inv[0], inv[1], inv[2], 0,
      sizeIn, sizeOut, 0, 0,
      n, Math.PI, Math.PI * 2, 0,
    ]);
    device.queue.writeBuffer(ubo, 0, buf);
    const inputs = [g.pos, g.col, g.vel ?? g.pos, g.extra?.tex[0] ?? g.pos, g.extra?.tex[1] ?? g.pos, ...outputs];
    const bg = device.createBindGroup({
      layout: pl.layout,
      entries: [{ binding: 0, resource: { buffer: ubo, size: 96 } }, ...inputs.map((t, i) => ({ binding: i + 1, resource: gpu.view(t) }))],
    });
    const enc = device.createCommandEncoder({ label: 'point expression' });
    const pass = enc.beginComputePass();
    pass.setPipeline(pl.pipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(Math.ceil(g.width / 8), Math.ceil(rows / 8));
    pass.end();
    device.queue.submit([enc.finish()]);
  };
  try {
    run(0);
    // a filler size follows the new spread of the points (the processor works it out when they are drawn)
    if (fillerSize && !prog.changes.includes('size') && ['x', 'y', 'z'].some((w) => prog.changes.includes(w))) {
      const moved = result();
      run(defaultPointSize(moved, await gpuPointsBounds(gpu, moved, true)));
    }
  } finally {
    gpu.releaseScratch(ubo);
  }
  return result();
}
