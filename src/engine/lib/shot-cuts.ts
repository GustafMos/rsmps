/**
 * Shot cuts: where one camera hands over to the next (Camera Cut). A node with `cutFrames` says at which frames its picture jumps;
 * `ctx.cutsUpstream(input)` collects them along the wires, so a node that mixes frames (motion blur, echo, frame blend, smear) can leave
 * the frames of another shot out. Only what is wired in counts.
 */

/** One entry of the cut list: from `frame` on, camera number `camera` (0 = the first wired one). */
export interface Cut {
  frame: number;
  camera: number;
}

/**
 * The cut list: entries split by new lines or commas, each "<seconds> <camera>". A camera is its number (1 = first wired) or a name of
 * your own: names are given to the wired cameras in the order they first appear. No name = the next camera. An empty list splits the
 * time evenly, one shot per camera.
 */
export function parseCuts(text: string, cameras: number, duration: number, fps: number): Cut[] {
  const n = Math.max(1, cameras);
  const names: string[] = [];
  const cuts: Cut[] = [];
  for (const entry of text.split(/[\n,;]+/)) {
    const m = /^\s*(\d*\.?\d+)\s*s?\b\s*(.*?)\s*$/.exec(entry);
    if (!m) continue;
    const word = m[2].toLowerCase();
    let camera: number;
    if (!word) camera = cuts.length % n;
    else if (/^\d+$/.test(word)) camera = Math.min(n, Math.max(1, Number(word))) - 1;
    else {
      if (!names.includes(word)) names.push(word);
      camera = Math.min(n - 1, names.indexOf(word));
    }
    cuts.push({ frame: Math.max(0, Math.round(Number(m[1]) * fps)), camera });
  }
  if (!cuts.length) {
    for (let i = 0; i < n; i++) cuts.push({ frame: Math.round((i * duration * fps) / n), camera: i });
  }
  cuts.sort((a, b) => a.frame - b.frame);
  return cuts;
}

/** Index of the shot that frame `frame` belongs to (before the first entry: the first shot). */
export function shotAt(cuts: readonly Cut[], frame: number): number {
  let at = 0;
  for (let i = 1; i < cuts.length; i++) if (cuts[i].frame <= frame) at = i;
  return at;
}

/** True when no hard cut lies between two frames. `jumps` = the frames at which the picture jumps (`ctx.cutsUpstream`). */
export function sameShot(jumps: readonly number[], a: number, b: number): boolean {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return !jumps.some((j) => j > lo && j <= hi);
}

/** First frame of the shot that `frame` is in. */
export function shotStart(jumps: readonly number[], frame: number): number {
  let start = 0;
  for (const j of jumps) if (j <= frame && j > start) start = j;
  return start;
}
