import { useEffect, useMemo, useRef } from 'react';
import { LIVE_WORDS_CSS, liveBody, liveClasses, liveVars, titleFontIds } from '../../io/site/live-page';
import { isItalic } from '../../io/font-style';
import { inlineGraph } from '../../engine/lib/part-inline';
import { buildSite } from '../../io/site/model';
import { mountPageUi } from '../../live/page-ui';
import { itemBox } from '../../live/spots';
import { previewState } from '../../engine/nodes/web/page-input.node';
import { upstream } from '../../engine/graph';
import type { GraphDoc, ImageValue } from '../../engine/types';
import { InDock, useIsPhone } from './toolDock';
import { openPageSheet } from '../inspector/pageSheet';
import { ExportWebsiteButton } from '../inspector/PagePanel';
import { useApp, useEd } from '../store/context';
import './page-view.css';

const PREVIEW_SIDE = 800;
const TICK_MS = 100;

/** Where the preview's fall is at this moment: what Page Input shows in the editor. */
function previewPosition(graph: GraphDoc, from: string | null, seconds: number): { position: number; stepAt?: number } {
  const up = from ? upstream(graph, from).add(from) : new Set<string>();
  const input = graph.nodes.find((n) => n.type === 'page-input' && up.has(n.id));
  if (!input) return { position: 0 };
  const p = graph.project;
  const loop = typeof p.loopLength === 'number' && p.loopLength > 0 && p.loopLength < p.duration ? p.loopLength : p.duration;
  const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);
  const stepAt = input.params.moves === 'step' ? num(input.params.restAt, 0.5) : undefined;
  const { position } = previewState({
    preview: input.params.preview === 'hand' ? 'hand' : 'time',
    position: num(input.params.position, 0.47),
    start: num(input.params.start, 0.1),
    sections: num(input.params.sections, 3),
    phase: loop > 0 ? (seconds % loop) / loop : 0,
    loopSeconds: loop,
    ...(stepAt === undefined ? {} : { restAt: stepAt, rest: 0.9 }),
  });
  return { position, stepAt };
}

/** The live layout in the viewer: the running picture with the page's words over it, the same HTML and script as the export. */
export function LivePageView({ nodeId }: { nodeId: string }) {
  const { io, ed } = useApp();
  const graph = useEd((s) => s.graph);
  const phone = useIsPhone();
  const host = useRef<HTMLDivElement>(null);
  const site = useMemo(() => buildSite(graph, nodeId, io.registry), [graph, nodeId, io.registry]);
  const page = site?.pages[0];
  const media = page?.blocks.find((b) => b.type === 'media');
  const source = media?.type === 'media' ? media.source : null;
  const html = site && page ? `<div class="${liveClasses(page)}">${liveBody(site, { stills: new Map(), media: () => null })}</div>` : '';
  const vars = page ? liveVars(page, [], site) : '';
  const ui = useRef<ReturnType<typeof mountPageUi> | null>(null);

  // the project's own font files, under the name the stylesheet asks for
  const fonts = [...(page?.words.nameFont ?? []).map((id) => `PageName ${id}`), ...(page?.words.fontFiles ?? []).map((id) => `PageFont ${id}`), ...(page?.words.body?.files ?? []).map((id) => `PageBody ${id}`), ...(page ? titleFontIds(page).map((id, n) => `PageTitle${n} ${id}`) : [])].join('|');
  useEffect(() => {
    const made: FontFace[] = [];
    for (const entry of fonts ? fonts.split('|') : []) {
      const family = entry.slice(0, entry.indexOf(' '));
      const id = entry.slice(entry.indexOf(' ') + 1);
      void io.library.assetBytes?.(id)?.then((bytes) => {
        if (!bytes) return;
        const face = new FontFace(family, bytes, isItalic(io.library.assetInfo(id)?.name ?? '', new Uint8Array(bytes)) ? { style: 'italic' } : {});
        void face.load().then(() => {
          document.fonts.add(face);
          made.push(face);
        }, () => undefined);
      });
    }
    return () => made.forEach((f) => document.fonts.delete(f));
  }, [fonts, io]);

  useEffect(() => {
    const el = host.current;
    if (!el || !html) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    // `html` is built by liveBody, which escapes every piece of user text and only lets checked links through
    root.innerHTML = `<style>:host{display:block;height:100%} .stage{position:relative;height:100%;overflow:hidden;transform:translateZ(0);background:#0b0910} .stage>canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}${LIVE_WORDS_CSS}${vars}</style><div class="stage"><canvas></canvas>${html}</div>`;
    ui.current = mountPageUi(root.querySelector<HTMLElement>('.pl')!, { routing: false });
    return () => {
      ui.current?.destroy();
      ui.current = null;
    };
  }, [html, vars]);

  const latest = useRef(source);
  latest.current = source;
  useEffect(() => {
    let busy = false;
    let done = '';
    let stopped = false;
    let last: unknown = null;
    const draw = async () => {
      const src = latest.current;
      const root = host.current?.shadowRoot;
      const canvas = root?.querySelector<HTMLCanvasElement>('.stage>canvas');
      if (busy || !root || !canvas || document.hidden) return;
      const s = ed.state;
      const seconds = io.player.getState().seconds;
      const at = previewPosition(inlineGraph(s.graph, io.registry), src?.node ?? null, seconds);
      ui.current?.frame(at.position, undefined, at.stepAt);
      if (!src) return;
      // the picture takes the pane's shape, as the live page takes the window's
      const box = canvas.getBoundingClientRect();
      const aspect = box.width > 0 && box.height > 0 ? box.width / box.height : 16 / 9;
      const long = Math.max(s.graph.project.width, s.graph.project.height);
      const k = Math.min(1, PREVIEW_SIDE / long) * long;
      const width = Math.max(16, Math.round((aspect >= 1 ? k : k * aspect) / 2) * 2);
      const height = Math.max(16, Math.round((aspect >= 1 ? k / aspect : k) / 2) * 2);
      const key = `${seconds}|${s.item}|${width}x${height}`;
      if (key === done && last === s.graph && canvas.dataset.drawn) return;
      busy = true;
      try {
        await io.evaluate({ ...s.graph, project: { ...s.graph.project, width, height } }, src.node, {
          port: src.port,
          seconds,
          item: s.item,
          proxy: 1,
          use: async (v) => {
            const image = v as ImageValue | null;
            if (!image || image.kind !== 'image' || stopped) return;
            const px = await io.engine.gpu.read(image, true, true);
            if (canvas.width !== image.width || canvas.height !== image.height) {
              canvas.width = image.width;
              canvas.height = image.height;
            }
            const data = new ImageData(image.width, image.height);
            data.data.set(px);
            canvas.getContext('2d')?.putImageData(data, 0, 0);
            // the big title rides on the picture's own middle thing, as on the exported page
            const view = canvas.getBoundingClientRect();
            ui.current?.live({ open: 0, speed: 0, hover: -1, box: (item) => itemBox(image.spots, item, { left: 0, top: 0, width: view.width, height: view.height }, image.width, image.height) });
          },
        }).catch(() => undefined); // a source that fails shows its error on its own node
        canvas.dataset.drawn = '1';
        done = key;
        last = s.graph;
      } finally {
        busy = false;
      }
    };
    void draw();
    const timer = window.setInterval(() => void draw(), TICK_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [io, ed]);

  if (!site) return null;
  return (
    <div className="rs-pageview rs-pageview--live" data-pageview data-nodrag data-nomenu onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div className="rs-pageview__scroll">
        <div ref={host} className="rs-pageview__host" />
      </div>
      <InDock>
        <div className="rs-pageview__bar">
          {phone && <button className="rs-btn rs-pageview__edit" onClick={() => openPageSheet(nodeId)}>Edit page</button>}
          <ExportWebsiteButton nodeId={nodeId} />
        </div>
      </InDock>
    </div>
  );
}
