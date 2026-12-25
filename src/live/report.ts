/**
 * A small hidden report for trying a page on a real phone: five quick taps on the name in the corner, or #report in the
 * address, show the graphics chip, the picture size, the speed, the last error and the kilobytes loaded. Nothing is sent
 * anywhere.
 */
export interface ReportNumbers {
  width: number;
  height: number;
  frameMs: number;
  scale: number;
  firstFrameMs: number | null;
  error: string | null;
  /** 'stills' or 'live', and why. */
  mode?: string;
  note?: string;
  /** One picture timed on its own: the page's own work, then the wait for the graphics card. */
  alone?: { page: number; chip: number };
  /** Set by the box while it is open, to have the next picture timed. */
  probe?: boolean;
}

/** The lines of the box. Pure. */
export function reportLines(n: ReportNumbers, chip: string, screenRatio: number, cssWidth: number, kb: number): string[] {
  return [
    chip,
    `picture ${n.width} x ${n.height} (${(n.width / Math.max(1, cssWidth)).toFixed(2)} per point of ${screenRatio.toFixed(2)}, size ${Math.round(n.scale * 100)}%)`,
    `${n.frameMs > 0 ? Math.round(1000 / n.frameMs) : 0} pictures a second, ${n.frameMs.toFixed(1)} ms`,
    ...(n.alone ? [`one picture alone: page ${n.alone.page.toFixed(1)} ms, graphics chip ${n.alone.chip.toFixed(1)} ms`] : []),
    `first picture after ${n.firstFrameMs === null ? '-' : Math.round(n.firstFrameMs)} ms`,
    `${Math.round(kb)} KB loaded`,
    `error: ${n.error ?? 'none'}`,
    ...(n.mode ? [`showing: ${n.mode}${n.note ? ` (${n.note})` : ''}`] : []),
  ];
}

function chipName(gl: WebGL2RenderingContext): string {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

function loadedKb(): number {
  const all = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')] as PerformanceResourceTiming[];
  return all.reduce((sum, e) => sum + (e.transferSize || e.encodedBodySize || 0), 0) / 1024;
}

/** Returns what takes it all away again. */
export function mountReport(canvas: HTMLCanvasElement, gl: () => WebGL2RenderingContext | null, numbers: () => ReportNumbers): () => void {
  let box: HTMLElement | null = null;
  let timer = 0;
  let taps: number[] = [];
  const hide = () => {
    clearInterval(timer);
    box?.remove();
    box = null;
  };
  const show = () => {
    if (box) return;
    box = document.createElement('pre');
    box.setAttribute('role', 'status');
    Object.assign(box.style, { position: 'fixed', left: '8px', top: '50%', zIndex: '99', margin: '0', padding: '10px 12px', maxWidth: 'calc(100vw - 40px)', font: '12px/1.5 ui-monospace, monospace', whiteSpace: 'pre-wrap', color: '#fff', background: 'rgb(0 0 0 / 0.82)', borderRadius: '8px' });
    box.addEventListener('click', hide);
    document.body.append(box);
    const write = () => {
      const context = gl();
      const chip = context && !context.isContextLost() ? chipName(context) : 'no WebGL2';
      const now = numbers();
      now.probe = true;
      if (box) box.textContent = reportLines(now, chip, devicePixelRatio || 1, canvas.clientWidth, loadedKb()).join('\n');
    };
    write();
    timer = window.setInterval(write, 500);
  };
  const tap = (e: PointerEvent) => {
    const r = document.querySelector('.pl-me')?.getBoundingClientRect();
    if (!r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    taps = [...taps.filter((t) => e.timeStamp - t < 2500), e.timeStamp];
    if (taps.length >= 5) {
      taps = [];
      show();
    }
  };
  const hash = () => {
    if (location.hash === '#report') show();
  };
  addEventListener('pointerup', tap, true);
  addEventListener('hashchange', hash);
  hash();
  return () => {
    hide();
    removeEventListener('pointerup', tap, true);
    removeEventListener('hashchange', hash);
  };
}
