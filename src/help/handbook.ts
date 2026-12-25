/**
 * The node handbook, generated from the node definitions: one page per node (what it does, How to use, every setting in plain words,
 * the wires in and out, what to connect next, a template that shows it working), one page per wire type, and an index with search.
 *
 * Pure data and pure functions (no React, no files): the Help panel, the Markdown / HTML writer (scripts/gen-handbook.mjs) and the MCP
 * `handbook` tool all draw the same pages. Nothing here is written by hand per node: a node that gets a better guide or hint gets a
 * better page by itself.
 *
 * Page ids: `index`, `wires` (the list of wire types), `node/<node id>`, `wire/<socket type>`.
 */
import { CATEGORIES, type AnyNodeDef, type Capability, type InputDef, type OutputDef, type ParamDef, type SocketType } from '../engine/types';
import type { Registry } from '../engine/define';
import type { Template } from '../io/templates';
import { SOCKET_WORDS } from '../mcp/tools';
import { KIND_INFO } from '../engine/families';
import { NODE_LIMITS } from './limits';

export interface HbItem {
  name: string;
  text: string;
  /** Page id this row links to. */
  link?: string;
  /** Anchor on this page (`setting-<key>`, `socket-<port>`), so a context menu can scroll to the row. */
  anchor?: string;
  /** A small tag: "needed", "advanced", "optional". */
  tag?: string;
}
export interface HbSection {
  heading: string;
  text?: string[];
  steps?: string[];
  items?: HbItem[];
  links?: { id: string; label: string }[];
  /** Templates that show it working (the panel offers to open them). */
  templates?: { id: string; title: string; description: string }[];
}
export interface HbPage {
  id: string;
  kind: 'index' | 'wires' | 'node' | 'wire';
  title: string;
  /** The small line above the title: the category, or "Wire type". */
  kicker: string;
  summary: string;
  sections: HbSection[];
  /** Lower-case words the search looks in. */
  words: string;
  /** Node pages: the page has a "How to use" guide. */
  hasGuide?: boolean;
}
export interface Handbook {
  pages: Map<string, HbPage>;
  nodeIds: string[];
  wireTypes: SocketType[];
  get(id: string): HbPage | undefined;
}

export const WIRE_TITLES = Object.fromEntries(Object.entries(KIND_INFO).map(([k, v]) => [k, v.name])) as Record<SocketType, string>;

const UNIT_WORDS: Record<string, string> = { px: 'pixels', norm: 'of the picture size (0 to 1)', deg: 'degrees', '%': 'percent', s: 'seconds', hz: 'Hz', db: 'dB', st: 'semitones', cycles: 'cycles per loop, or per second (the unit button)' };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const num = (n: number) => String(Math.round(n * 1000) / 1000);
const sentence = (s: string) => (/[.!?)]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

export const LIMITS_HEADING = 'Known limitations';
export const pageIdForNode = (type: string) => `node/${type}`;
export const pageIdForWire = (t: string) => `wire/${t}`;

function colorText(c: unknown): string {
  if (Array.isArray(c) && c.length >= 3) return '#' + c.slice(0, 3).map((x) => Math.round(Math.max(0, Math.min(1, Number(x))) * 255).toString(16).padStart(2, '0')).join('');
  return '';
}

/** "Default 4. From 0 to 10 pixels." / "Choices: A (what it does), B. Default A." for one setting. */
export function paramFacts(p: ParamDef): string {
  const parts: string[] = [];
  const unit = 'unit' in p && p.unit ? UNIT_WORDS[p.unit] ?? p.unit : '';
  switch (p.type) {
    case 'number':
      parts.push(`Starts at ${num(p.default)}${unit ? ` ${unit}` : ''}.`);
      if (p.min !== undefined && p.max !== undefined && Math.abs(p.min) < 1e5 && Math.abs(p.max) < 1e5) parts.push(`Goes from ${num(p.min)} to ${num(p.max)}${p.integer ? ', whole numbers only' : ''}.`);
      else if (p.min !== undefined) parts.push(`At least ${num(p.min)}.`);
      else if (p.max !== undefined) parts.push(`At most ${num(p.max)}.`);
      break;
    case 'vec2':
      parts.push(`Two numbers, starting at ${p.default.map(num).join(' and ')}${unit ? ` ${unit}` : ''}.`);
      if (p.min !== undefined && p.max !== undefined) parts.push(`Each goes from ${num(p.min)} to ${num(p.max)}.`);
      break;
    case 'bool':
      parts.push(`A switch, ${p.default ? 'on' : 'off'} to start with.`);
      break;
    case 'enum': {
      const choices = p.options.map((o) => {
        const h = p.optionHints?.[o.value];
        return h ? `${o.label} (${h.replace(/\.$/, '')})` : o.label;
      });
      parts.push(`Choices: ${choices.join('; ')}.`);
      const d = p.options.find((o) => o.value === p.default);
      if (d) parts.push(`Starts as ${d.label}.`);
      break;
    }
    case 'color': {
      const c = colorText(p.default);
      parts.push(`A color${c ? `, starting at ${c}` : ''}.`);
      break;
    }
    case 'string':
      parts.push(p.default ? `Text, starting as "${p.default.length > 40 ? `${p.default.slice(0, 40)}…` : p.default}".` : 'Text.');
      break;
    case 'palette':
      parts.push(`A list of colors (${p.default.length} to start with).`);
      break;
    case 'assets':
      parts.push('Your own files: drop them on the node or choose them here.');
      break;
    case 'device':
      parts.push('A device chosen from the ones connected to this computer.');
      break;
    case 'curve':
      parts.push('A curve you draw over the length of the loop.');
      break;
    default:
      break;
  }
  return parts.join(' ');
}

/** What a node's `requires` means for the reader (the app's own wording is in src/ui/lib/requirements.ts). */
const REQUIRES_LIMITS: Record<Capability, string> = {
  desktop: 'Works only in the desktop app.',
  'local-server': 'Needs the desktop app or a local copy of RSMPS run with its local server (npm run dev:lan); the hosted web version cannot run it.',
};

/** Everything known to limit a node: what the host must offer, then the hand-kept lines in limits.ts. */
export function limitsOf(def: Pick<AnyNodeDef, 'id' | 'requires'>): string[] {
  return [...(def.requires ?? []).map((c) => REQUIRES_LIMITS[c]), ...(NODE_LIMITS[def.id] ?? [])];
}

function settingItems(def: AnyNodeDef): HbItem[] {
  const out: HbItem[] = [];
  for (const [key, p] of Object.entries(def.params as Record<string, ParamDef>)) {
    if (key.startsWith('__') || p.rateOf !== undefined || p.internal) continue;
    const hint = p.hint ? sentence(p.hint.replace(/\s+/g, ' ')) : '';
    const facts = paramFacts(p);
    const text = [hint, facts].filter(Boolean).join(' ') || 'Set it in the panel and watch what changes.';
    out.push({ name: p.label ?? key, text, anchor: `setting-${key}`, ...(p.advanced ? { tag: 'advanced' } : {}) });
  }
  return out;
}

function socketItems(entries: [string, InputDef | OutputDef][], inputs: boolean): HbItem[] {
  return entries.map(([port, d]) => {
    const inp = d as InputDef;
    const bits = [SOCKET_WORDS[d.type] ? cap(SOCKET_WORDS[d.type]) : d.type];
    if (inputs && inp.multi) bits.push('Takes several wires');
    return {
      name: (d.label ?? port).replace(/\s*\(optional\)\s*/i, ''),
      text: `${bits.join('. ')}.`,
      link: pageIdForWire(d.type),
      anchor: `socket-${port}`,
      ...(inputs ? { tag: inp.required ? 'needed' : 'optional' } : {}),
    };
  });
}

const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const stem = (w: string) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);

function relatedByWords(def: AnyNodeDef, all: AnyNodeDef[], n: number): string[] {
  const mine = new Set([...(def.keywords ?? []), ...tokens(def.title)].map((w) => stem(w.toLowerCase())).filter((w) => w.length > 2));
  return all
    .filter((o) => o.id !== def.id && o.category === def.category && !o.hidden)
    .map((o) => ({ id: o.id, n: [...new Set([...(o.keywords ?? []), ...tokens(o.title)].map((w) => stem(w.toLowerCase())))].filter((w) => mine.has(w)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.id.localeCompare(b.id))
    .slice(0, n)
    .map((x) => x.id);
}

function nodePage(def: AnyNodeDef, all: AnyNodeDef[], ids: Set<string>, templates: readonly Template[]): HbPage {
  const cat = (CATEGORIES as Record<string, { title: string }>)[def.category]?.title ?? def.category;
  const g = def.guide;
  const sections: HbSection[] = [];
  const desc = def.description.replace(/\s+/g, ' ').trim();
  if (g) {
    sections.push({ heading: 'How to use', steps: g.steps });
    if (g.needs?.length) sections.push({ heading: 'Needs to be wired', items: g.needs.map((n) => ({ name: (def.inputs[n.input]?.label ?? n.input).replace(/\s*\(optional\)\s*/i, ''), text: n.hint, anchor: `socket-${n.input}`, tag: 'needed' })) });
  }
  if (g && desc !== g.does.trim()) sections.push({ heading: 'In more detail', text: [desc] });
  const settings = settingItems(def);
  sections.push({ heading: 'Settings', text: settings.length ? undefined : ['This node has no settings. Wire it up and it does its job.'], items: settings.length ? settings : undefined });
  const allIns = Object.entries(def.inputs as Record<string, InputDef>);
  const ins = allIns.filter(([, d]) => !d.stopOf);
  // the dots on the color rows are one line here, not 32
  const stopIns = allIns.filter(([, d]) => d.stopOf);
  const outs = Object.entries(def.outputs as Record<string, OutputDef>);
  sections.push({ heading: 'Wires in', text: ins.length ? undefined : ['Nothing goes in: this node makes its result by itself.'], items: ins.length || stopIns.length ? [...socketItems(ins, true), ...(stopIns.length ? [{ name: 'Color rows', text: `A picture or a color wired into the dot on a color row replaces that color (up to ${stopIns.length} rows).`, link: pageIdForWire('image'), anchor: `socket-${stopIns[0][0]}`, tag: 'optional' }] : [])] : undefined });
  sections.push({ heading: 'Wires out', text: outs.length ? undefined : ['Nothing comes out: this node is an end point (it shows or saves what it gets).'], items: outs.length ? socketItems(outs, false) : undefined });
  const limits = limitsOf(def);
  if (limits.length) sections.push({ heading: LIMITS_HEADING, text: limits });
  const next = (g?.seeAlso?.length ? g.seeAlso : relatedByWords(def, all, 4)).filter((id) => ids.has(id));
  if (next.length) sections.push({ heading: 'Connect next', links: next.map((id) => ({ id: pageIdForNode(id), label: all.find((d) => d.id === id)!.title })) });
  const tpl = templates.filter((t) => t.graph.nodes.some((n) => n.type === def.id)).slice(0, 3);
  if (tpl.length) sections.push({ heading: 'See it working', text: ['These templates use it. Open one and press play.'], templates: tpl.map((t) => ({ id: t.id, title: t.title, description: t.description })) });
  const guideText = g ? [g.does, ...g.steps].join(' ') : '';
  return {
    id: pageIdForNode(def.id),
    kind: 'node',
    title: def.title,
    kicker: cat,
    summary: g ? g.does : desc,
    sections,
    hasGuide: !!g,
    words: [def.id, def.title, cat, ...(def.keywords ?? []), desc, guideText, ...settings.map((s) => s.name)].join(' ').toLowerCase(),
  };
}

const WIRE_EXTRA: Partial<Record<SocketType, string>> = {
  image: 'Most nodes in RSMPS pass pictures along. A mask also fits where a picture is wanted (it becomes black and white), and a color becomes a flat picture.',
  mask: 'White means "yes, apply here", black means "no". A mask can go anywhere a picture is accepted.',
  number: 'Wire a number into the small socket beside a setting to make that setting follow it (for example a sound level moving a blur).',
  color: 'A color can be wired into any color setting. A picture wired into a color gives its average color.',
  audio: 'Sound travels on its own wires. Join it to Audio Output to hear it.',
  camera: 'A camera carries its point of view and also its light and floor, so the effect follows the wiring: only things wired through a camera use it.',
  motion: 'Where a 3D object is and how it is turned. Wire it from a physics or animation node into an object.',
};

function wirePage(type: SocketType, all: AnyNodeDef[]): HbPage {
  const makers = all.filter((d) => !d.hidden && Object.values(d.outputs as Record<string, OutputDef>).some((o) => o.type === type));
  const users = all.filter((d) => !d.hidden && Object.values(d.inputs as Record<string, InputDef>).some((i) => i.type === type));
  const sections: HbSection[] = [
    { heading: 'What it carries', text: [cap(SOCKET_WORDS[type]) + '.', ...(WIRE_EXTRA[type] ? [WIRE_EXTRA[type]!] : [])] },
    { heading: 'The rule', text: ['A wire joins an output to an input of the same type. Sockets are colored by type, and the app refuses a wire that does not fit.'] },
  ];
  if (makers.length) sections.push({ heading: `Nodes that make ${WIRE_TITLES[type].toLowerCase()} (${makers.length})`, links: makers.map((d) => ({ id: pageIdForNode(d.id), label: d.title })) });
  if (users.length) sections.push({ heading: `Nodes that take ${WIRE_TITLES[type].toLowerCase()} (${users.length})`, links: users.map((d) => ({ id: pageIdForNode(d.id), label: d.title })) });
  return {
    id: pageIdForWire(type),
    kind: 'wire',
    title: `${WIRE_TITLES[type]} wire`,
    kicker: 'Wire type',
    summary: cap(SOCKET_WORDS[type]) + '.',
    sections,
    words: `${type} ${WIRE_TITLES[type]} wire socket ${SOCKET_WORDS[type]}`.toLowerCase(),
  };
}

export function buildHandbook(registry: Pick<Registry, 'list'>, templates: readonly Template[] = []): Handbook {
  const all = registry.list() as AnyNodeDef[];
  const ids = new Set(all.map((d) => d.id));
  const pages = new Map<string, HbPage>();
  const nodeIds: string[] = [];
  for (const d of all) {
    pages.set(pageIdForNode(d.id), nodePage(d, all, ids, templates));
    nodeIds.push(d.id);
  }
  const wireTypes = Object.keys(SOCKET_WORDS) as SocketType[];
  for (const t of wireTypes) pages.set(pageIdForWire(t), wirePage(t, all));

  pages.set('wires', {
    id: 'wires',
    kind: 'wires',
    title: 'Wire types',
    kicker: 'Handbook',
    summary: 'Every wire carries one kind of thing. A wire only joins an output and an input of the same kind.',
    sections: [{ heading: 'All wire types', items: wireTypes.map((t) => ({ name: `${WIRE_TITLES[t]} wire`, text: cap(SOCKET_WORDS[t]) + '.', link: pageIdForWire(t) })) }],
    words: 'wire wires socket types connect',
  });

  const byCat = new Map<string, AnyNodeDef[]>();
  for (const d of all) {
    if (d.hidden) continue;
    byCat.set(d.category, [...(byCat.get(d.category) ?? []), d]);
  }
  const catOrder = Object.keys(CATEGORIES);
  const cats = [...byCat.keys()].sort((a, b) => (catOrder.indexOf(a) + 1 || 99) - (catOrder.indexOf(b) + 1 || 99));
  pages.set('index', {
    id: 'index',
    kind: 'index',
    title: 'Node handbook',
    kicker: 'Help',
    summary: 'Every node, in plain words: what it does, how to use it, what each setting means and what to connect next. Search for a word such as "blur", "glow" or "sound".',
    sections: [
      { heading: 'Start here', text: ['Add a node, drag a wire from the output of one node to the input of the next, and watch the picture change. The wires page explains what each kind of wire carries.'], links: [{ id: 'wires', label: 'Wire types' }] },
      ...cats.map((c) => ({
        heading: `${(CATEGORIES as Record<string, { title: string }>)[c]?.title ?? c} (${byCat.get(c)!.length})`,
        items: byCat.get(c)!.sort((a, b) => a.title.localeCompare(b.title)).map((d) => ({ name: d.title, text: clip(d.guide?.does ?? d.description, 110), link: pageIdForNode(d.id) })),
      })),
    ],
    words: 'handbook index help all nodes',
  });
  return { pages, nodeIds, wireTypes, get: (id) => pages.get(id) };
}

const clip = (s: string, n: number): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 20))}…`;
};

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Search and topics                                                                                                              */
/* ------------------------------------------------------------------------------------------------------------------------------ */

/** Pages that match every word of the query, best first (title beats keywords beats description). */
export function searchHandbook(hb: Handbook, query: string, limit = 30): HbPage[] {
  const words = tokens(query).map(stem);
  if (!words.length) return [];
  const scored: { p: HbPage; s: number }[] = [];
  for (const p of hb.pages.values()) {
    if (p.kind === 'index' || p.kind === 'wires') continue;
    const title = p.title.toLowerCase();
    const id = p.id.toLowerCase();
    let s = 0;
    let all = true;
    for (const w of words) {
      let ws = 0;
      if (title === w || id.endsWith(`/${w}`)) ws = 100;
      else if (title.startsWith(w)) ws = 60;
      else if (title.includes(w) || id.includes(w)) ws = 45;
      else if (p.words.includes(w)) ws = 12;
      if (!ws) {
        all = false;
        break;
      }
      s += ws;
    }
    if (all) scored.push({ p, s: s + (p.kind === 'node' ? 1 : 0) });
  }
  return scored.sort((a, b) => b.s - a.s || a.p.title.localeCompare(b.p.title)).slice(0, limit).map((x) => x.p);
}

/** Which page, and which row of it, a "What's this?" request means. Falls back to the index when the thing has no page. */
export function resolveTopic(hb: Handbook, t: { kind: 'node'; type: string } | { kind: 'setting'; type: string; param: string } | { kind: 'socket'; type: string; port: string } | { kind: 'wire'; wireType: string } | { kind: 'page'; id: string }): { id: string; anchor?: string } {
  switch (t.kind) {
    case 'node':
      return { id: hb.get(pageIdForNode(t.type)) ? pageIdForNode(t.type) : 'index' };
    case 'setting':
      return { id: hb.get(pageIdForNode(t.type)) ? pageIdForNode(t.type) : 'index', anchor: `setting-${t.param}` };
    case 'socket':
      return { id: hb.get(pageIdForNode(t.type)) ? pageIdForNode(t.type) : 'index', anchor: `socket-${t.port}` };
    case 'wire':
      return { id: hb.get(pageIdForWire(t.wireType)) ? pageIdForWire(t.wireType) : 'wires' };
    case 'page':
      return { id: hb.get(t.id) ? t.id : 'index' };
  }
}

/** Every page id a page links to (for the "links resolve" test). */
export function linksOf(p: HbPage): string[] {
  return p.sections.flatMap((s) => [...(s.items ?? []).flatMap((i) => (i.link ? [i.link] : [])), ...(s.links ?? []).map((l) => l.id)]);
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Writers: Markdown, HTML, plain text                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------------------ */

/** File path of a page inside the handbook folder, with the given extension. */
export function fileFor(id: string, ext: 'md' | 'html'): string {
  if (id === 'index') return `index.${ext}`;
  if (id === 'wires') return `wires/index.${ext}`;
  const [kind, ...rest] = id.split('/');
  return `${kind === 'node' ? 'nodes' : 'wires'}/${rest.join('__')}.${ext}`;
}

/** Relative link from one page's file to another's. */
export function relLink(fromId: string, toId: string, ext: 'md' | 'html'): string {
  const from = fileFor(fromId, ext).split('/');
  const to = fileFor(toId, ext).split('/');
  from.pop();
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  return [...from.slice(i).map(() => '..'), ...to.slice(i)].join('/');
}

export function pageToMarkdown(hb: Handbook, p: HbPage, link: (toId: string) => string | null = (toId) => relLink(p.id, toId, 'md')): string {
  const title = (id: string, fallback: string) => hb.get(id)?.title ?? fallback;
  const ref = (id: string, label: string) => {
    const href = link(id);
    return href ? `[${label}](${href})` : `${label} [${id}]`;
  };
  const out: string[] = [`# ${p.title}`, '', `_${p.kicker}_`, '', p.summary, ''];
  for (const s of p.sections) {
    out.push(`## ${s.heading}`, '');
    for (const t of s.text ?? []) out.push(t, '');
    if (s.steps) out.push(...s.steps.map((x, i) => `${i + 1}. ${x}`), '');
    if (s.items) {
      for (const it of s.items) {
        const name = it.link ? ref(it.link, it.name) : `**${it.name}**`;
        out.push(`- ${name}${it.tag ? ` _(${it.tag})_` : ''}: ${it.text}`);
      }
      out.push('');
    }
    if (s.links) out.push(...s.links.map((l) => `- ${ref(l.id, l.label || title(l.id, l.id))}`), '');
    if (s.templates) out.push(...s.templates.map((t) => `- **${t.title}** (template): ${t.description}`), '');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const HTML_CSS = `body{font:16px/1.55 system-ui,sans-serif;max-width:46rem;margin:0 auto;padding:1rem;background:#16181d;color:#e6e8ec}a{color:#8fb8ff}h1{margin:.2rem 0}.k{color:#9aa3b2;font-size:.85rem;text-transform:uppercase;letter-spacing:.05em}h2{margin-top:1.6rem;font-size:1.1rem;border-bottom:1px solid #2c313a;padding-bottom:.2rem}li{margin:.3rem 0}.tag{font-size:.75rem;background:#2c313a;border-radius:4px;padding:0 .35rem;margin-left:.3rem}nav{margin-bottom:1rem}input{width:100%;box-sizing:border-box;padding:.6rem;font-size:1rem;background:#0f1115;color:inherit;border:1px solid #2c313a;border-radius:6px}#res li{list-style:none}`;

export function pageToHtml(hb: Handbook, p: HbPage, opts: { appUrl?: string } = {}): string {
  const root = relLink(p.id, 'index', 'html').replace(/index\.html$/, '');
  const ref = (id: string, label: string) => `<a href="${esc(relLink(p.id, id, 'html'))}">${esc(label)}</a>`;
  const body: string[] = [`<nav>${p.id === 'index' ? '' : ref('index', 'Node handbook')}${opts.appUrl ? ` · <a href="${esc(opts.appUrl)}">Open RSMPS</a>` : ''}</nav>`, `<div class="k">${esc(p.kicker)}</div>`, `<h1>${esc(p.title)}</h1>`, `<p>${esc(p.summary)}</p>`];
  if (p.id === 'index') body.push(`<input id="q" type="search" placeholder="Search nodes and words, such as blur or sound" autocomplete="off"><ul id="res"></ul><script>const R=${root ? JSON.stringify(root) : '""'};fetch(R+'search.json').then(r=>r.json()).then(d=>{const q=document.getElementById('q'),o=document.getElementById('res');q.oninput=()=>{const w=q.value.toLowerCase().split(/\\s+/).filter(Boolean);o.innerHTML='';if(!w.length)return;d.filter(e=>w.every(x=>e.w.includes(x))).slice(0,40).forEach(e=>{const li=document.createElement('li'),a=document.createElement('a');a.href=R+e.f;a.textContent=e.t;li.append(a,' ',document.createTextNode(e.s));o.append(li)})}})</script>`);
  for (const s of p.sections) {
    body.push(`<h2>${esc(s.heading)}</h2>`);
    for (const t of s.text ?? []) body.push(`<p>${esc(t)}</p>`);
    if (s.steps) body.push(`<ol>${s.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`);
    if (s.items) body.push(`<ul>${s.items.map((it) => `<li id="${esc(it.anchor ?? '')}">${it.link ? ref(it.link, it.name) : `<b>${esc(it.name)}</b>`}${it.tag ? `<span class="tag">${esc(it.tag)}</span>` : ''}: ${esc(it.text)}</li>`).join('')}</ul>`);
    if (s.links) body.push(`<ul>${s.links.map((l) => `<li>${ref(l.id, l.label)}</li>`).join('')}</ul>`);
    if (s.templates) body.push(`<ul>${s.templates.map((t) => `<li><b>${esc(t.title)}</b> (template): ${esc(t.description)}</li>`).join('')}</ul>`);
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(p.title)} - RSMPS handbook</title><style>${HTML_CSS}</style></head><body>${body.join('\n')}</body></html>\n`;
}

/** The search index the static site loads. */
export function searchIndex(hb: Handbook): { f: string; t: string; s: string; w: string }[] {
  return [...hb.pages.values()].filter((p) => p.kind === 'node' || p.kind === 'wire').map((p) => ({ f: fileFor(p.id, 'html'), t: p.title, s: clip(p.summary, 100), w: p.words }));
}

/** Plain text for the MCP tool: the Markdown, with links written as `[page id]`. */
export const pageToText = (hb: Handbook, p: HbPage): string => pageToMarkdown(hb, p, () => null);
