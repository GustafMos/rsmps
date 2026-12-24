/**
 * A project's video standing where the picture shows its moving picture: the player is laid on the four corners the picture
 * gives for its window, so it tilts with the paper, with Stop and a way to YouTube under it. Only a youtube-nocookie address
 * or a file of the page itself is ever loaded.
 */

/** The matrix3d that lays a w by h box onto four points (top left, top right, bottom right, bottom left). Pure. */
export function onQuad(w: number, h: number, q: readonly number[]): string {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q;
  const [dx1, dx2, sx] = [x1 - x2, x3 - x2, x0 - x1 + x2 - x3];
  const [dy1, dy2, sy] = [y1 - y2, y3 - y2, y0 - y1 + y2 - y3];
  const den = dx1 * dy2 - dx2 * dy1 || 1;
  const g = (sx * dy2 - dx2 * sy) / den;
  const k = (dx1 * sy - sx * dy1) / den;
  return `matrix3d(${(x1 - x0 + g * x1) / w},${(y1 - y0 + g * y1) / w},0,${g / w},${(x3 - x0 + k * x3) / h},${(y3 - y0 + k * y3) / h},0,${k / h},0,0,1,0,${x0},${y0},0,1)`;
}

export interface CardPlayer {
  /** Every picture: where the window stands now. */
  place(quad: number[] | null): void;
  close(): void;
}

export function cardPlayer(root: HTMLElement, o: { title: string; youtube?: string; file?: string; onStop(): void }): CardPlayer {
  const doc = root.ownerDocument;
  const view = doc.defaultView!;
  const wide = Math.round(root.clientWidth * (root.clientWidth < root.clientHeight * 0.82 ? 0.86 : 0.61));
  const high = Math.round((wide * 9) / 16);
  const box = doc.createElement('div');
  box.className = 'pl-oncard';
  let media: HTMLElement;
  if (o.youtube !== undefined) {
    const f = doc.createElement('iframe');
    f.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
    f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    f.title = o.title;
    f.src = `https://www.youtube-nocookie.com/embed/${o.youtube}?autoplay=1&rel=0&playsinline=1`;
    media = f;
  } else {
    const v = doc.createElement('video');
    v.controls = true;
    v.autoplay = true;
    v.playsInline = true;
    v.src = o.file ?? '';
    media = v;
  }
  media.style.width = `${wide}px`;
  media.style.height = `${high}px`;
  media.style.visibility = 'hidden';
  const under = doc.createElement('div');
  under.className = 'pl-under';
  const stop = doc.createElement('button');
  stop.type = 'button';
  stop.className = 'pl-word pl-shut-video';
  stop.textContent = 'Stop';
  stop.addEventListener('click', o.onStop);
  under.append(stop);
  if (o.youtube !== undefined) {
    const a = doc.createElement('a');
    a.className = 'pl-word';
    a.textContent = 'YouTube';
    a.href = `https://www.youtube.com/watch?v=${o.youtube}`;
    a.target = '_blank';
    a.rel = 'noopener';
    under.append(a);
  }
  box.append(media, under);
  root.append(box);
  return {
    place(q) {
      if (!q) return;
      const at = root.getBoundingClientRect();
      const local = q.map((v, i) => v - (i % 2 ? at.top : at.left));
      media.style.transform = onQuad(wide, high, local);
      media.style.visibility = 'visible';
      under.style.left = `${(local[4] + local[6]) / 2}px`;
      under.style.top = `${Math.min((view.innerHeight || at.height) - 66, Math.max(local[5], local[7]) + 26)}px`;
    },
    close: () => box.remove(),
  };
}

/** Stands over the picture, under the page's words. */
export const CARD_PLAYER_CSS = `.pl-oncard > * { position: absolute; }
.pl-oncard { position: absolute; inset: 0; z-index: 6; pointer-events: none; }
.pl-oncard :is(iframe, video) { left: 0; top: 0; border: 0; background: #000; transform-origin: 0 0; pointer-events: auto; }
.pl-oncard .pl-under { display: flex; gap: 10px; transform: translateX(-50%); }
.pl-oncard .pl-under > * { pointer-events: auto; }
.pl.ui.pl-watching > :is(.pl-me, .pl-cap, .pl-nav, .pl-arrows, .pl-hint, .pl-foot) { visibility: hidden; }
`;
