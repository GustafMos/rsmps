/**
 * The stills of a live page: one picture of every section at rest, shown under the canvas while the live picture is not there
 * (still loading, no WebGL2, a graphics card too slow or lost). The export writes one file for each window shape, the webp
 * files one after another in the order they are likely wanted, so each can be used as soon as its bytes are here.
 */

/** One file of stills: `order[slot]` is the section of piece `slot`, `sizes[slot]` its bytes. */
export interface StillsFile {
  file: string;
  order: number[];
  sizes: number[];
}

export interface StillSet {
  wide: StillsFile;
  tall: StillsFile;
}

/** A stills file starts with these bytes: a file that starts like a picture is taken for one by hosts, and refused. */
export const STILLS_HEAD = 'RSMPS-STILLS';

/** The sections by distance from the first: round (0, 1, n-1, 2, n-2 ...) or straight on. Pure. */
export function stillsOrder(sections: number, loop: boolean): number[] {
  const all = Array.from({ length: sections }, (_, i) => i);
  if (!loop) return all;
  const far = (i: number) => Math.min(i, sections - i);
  // (of two as far, the one ahead comes first)
  return all.sort((a, b) => far(a) - far(b) || a - b);
}

/** Feed it the chunks of a stills file as they arrive; it hands out each picture that is complete. Pure. */
export function cutter(sizes: readonly number[], head = STILLS_HEAD.length): (chunk: Uint8Array) => { slot: number; parts: Uint8Array[] }[] {
  let slot = 0;
  let parts: Uint8Array[] = [];
  let have = 0;
  return (chunk) => {
    const out: { slot: number; parts: Uint8Array[] }[] = [];
    let at = Math.min(head, chunk.length);
    head -= at;
    while (slot < sizes.length) {
      const take = Math.min(chunk.length - at, sizes[slot] - have);
      if (take > 0) {
        parts.push(chunk.subarray(at, at + take));
        at += take;
        have += take;
      }
      if (have < sizes[slot]) break;
      out.push({ slot: slot++, parts });
      parts = [];
      have = 0;
    }
    return out;
  };
}

/** Two sections and how far it is from the first (`a`) to the second (`b`). */
export interface StillPair {
  a: number;
  b: number;
  t: number;
}

/** The two stills around a position; `offset` is where in its section a still was drawn. Pure. */
export function stillPair(position: number, offset: number, sections: number, loop: boolean): StillPair {
  const q = loop ? position - offset : Math.min(sections - 1, Math.max(0, position - offset));
  const i = Math.floor(q);
  const t = q - i;
  const at = (n: number) => (loop ? ((n % sections) + sections) % sections : Math.min(sections - 1, n));
  if (t < 0.001) return { a: at(i), b: at(i), t: 0 };
  if (t > 0.999) return { a: at(i + 1), b: at(i + 1), t: 0 };
  return { a: at(i), b: at(i + 1), t };
}

/** What can be shown of a pair with the stills that are here: both, the nearer one alone, or (null) keep what is up. Pure. */
export function pickStills(pair: StillPair, has: (section: number) => boolean): StillPair | null {
  if (has(pair.a) && has(pair.b)) return pair;
  const near = pair.t < 0.5 ? pair.a : pair.b;
  return has(near) ? { a: near, b: near, t: 0 } : null;
}

/** How the two layers look: a page that turns up and down slides them, any other cross-fades (the second lies on top). Pure. */
export function stillLooks(t: number, upDown: boolean): [{ opacity: number; transform: string }, { opacity: number; transform: string }] {
  const pct = (v: number) => `translateY(${Math.round(v * 10000) / 100}%)`;
  if (upDown)
    return [
      { opacity: 1, transform: pct(-t) },
      { opacity: 1, transform: pct(1 - t) },
    ];
  return [
    { opacity: 1, transform: 'none' },
    { opacity: t * t * (3 - 2 * t), transform: 'none' },
  ];
}

export interface StillsOptions {
  canvas: HTMLCanvasElement;
  stills: StillSet;
  sections: number;
  offset: number;
  loop: boolean;
  upDown: boolean;
}

export interface Stills {
  /** Show the stills for this position. Not called while the poster is still right. */
  update(position: number): void;
  /** Stop the download at once; the pictures go when the canvas has faded in over them. */
  stop(): void;
}

export function startStills(o: StillsOptions): Stills {
  const doc = o.canvas.ownerDocument;
  const frame = o.canvas.parentElement!;
  // its own stacking level under the canvas, so the layers' order never lifts them over it
  const box = doc.createElement('div');
  Object.assign(box.style, { position: 'absolute', inset: '0', overflow: 'hidden', zIndex: '0' });
  frame.insertBefore(box, o.canvas);
  /** Four elements: two on show, two to get the next pair ready in. */
  const layers = Array.from({ length: 4 }, () => {
    const img = doc.createElement('img');
    img.alt = '';
    img.style.opacity = '0';
    box.append(img);
    return { img, url: '', ready: false, used: 0 };
  });
  type Layer = (typeof layers)[number];
  let urls = new Map<number, string>();
  let old: string[] = [];
  let load: AbortController | null = null;
  let tall: boolean | null = null;
  let shown: [Layer, Layer] | null = null;
  let tick = 0;
  let over = false;

  const upright = () => frame.clientHeight > frame.clientWidth;

  async function fetchFile(file: StillsFile, signal: AbortSignal): Promise<void> {
    const res = await fetch(file.file, { signal });
    if (!res.ok) throw new Error(`${file.file}: ${res.status}`);
    const cut = cutter(file.sizes);
    const take = (chunk: Uint8Array) => {
      if (signal.aborted) return;
      for (const { slot, parts } of cut(chunk)) urls.set(file.order[slot], URL.createObjectURL(new Blob(parts as BlobPart[], { type: 'image/webp' })));
    };
    const reader = res.body?.getReader();
    if (!reader) return take(new Uint8Array(await res.arrayBuffer()));
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      take(value);
    }
  }

  /** The file for the window's shape. The layers on show stay up until the new ones are here. */
  function shape(): void {
    const now = upright();
    if (now === tall) return;
    tall = now;
    load?.abort();
    old.push(...urls.values());
    urls = new Map();
    load = new AbortController();
    const signal = load.signal;
    fetchFile(o.stills[now ? 'tall' : 'wide'], signal).catch((e) => {
      if (!signal.aborted) console.warn(`Stills: ${(e as Error).message}`);
    });
  }

  /** The layer that holds (or is getting) this picture. */
  function layer(url: string, keep: readonly Layer[]): Layer {
    let l = layers.find((x) => x.url === url && !keep.includes(x));
    if (!l) {
      const free = layers.filter((x) => !keep.includes(x) && !shown?.includes(x));
      l = free.sort((a, b) => a.used - b.used)[0] ?? layers.find((x) => !keep.includes(x))!;
      const mine = l;
      mine.url = url;
      mine.ready = false;
      mine.img.style.opacity = '0';
      mine.img.src = url;
      // decoded before it shows, so nothing stutters
      const done = () => {
        if (mine.url === url) mine.ready = true;
      };
      mine.img.decode().then(done, done);
    }
    l.used = ++tick;
    return l;
  }

  shape();
  return {
    update(position) {
      if (over) return;
      shape();
      const pick = pickStills(stillPair(position, o.offset, o.sections, o.loop), (i) => urls.has(i));
      const t = pick?.t ?? 0;
      let next: [Layer, Layer] | null = null;
      if (pick) {
        const a = layer(urls.get(pick.a)!, []);
        const b = layer(urls.get(pick.b)!, [a]);
        if (a.ready && b.ready) next = [a, b];
      }
      if (!next) return;
      shown = next;
      const [a, b] = next;
      const looks = stillLooks(t, o.upDown);
      for (const l of layers) if (l !== a && l !== b) l.img.style.opacity = '0';
      [a, b].forEach((l, i) => {
        l.img.style.zIndex = String(i + 1);
        l.img.style.opacity = String(looks[i].opacity);
        l.img.style.transform = looks[i].transform;
      });
    },
    stop() {
      if (over) return;
      over = true;
      load?.abort();
      // after the canvas's fade
      setTimeout(() => {
        box.remove();
        for (const url of [...old, ...urls.values()]) URL.revokeObjectURL(url);
        old = [];
        urls.clear();
      }, 800);
    },
  };
}
