import { useEffect, useMemo, useRef, useState } from 'react';
import { buildSite, type Site, type SiteSource } from '../../io/site/model';
import { musicGraph } from '../../io/site/bake';
import { upstream } from '../../engine/graph';
import { SITE_CSS, pageBody } from '../../io/site/html';
import { PAGE_TYPE } from '../../engine/lib/page-blocks';
import type { ImageValue } from '../../engine/types';
import { InDock, useIsPhone } from './toolDock';
import { openPageSheet } from '../inspector/pageSheet';
import { ExportWebsiteButton } from '../inspector/PagePanel';
import { useApp, useEd } from '../store/context';
import { LivePageView } from './LivePageView';
import './page-view.css';

/** Longest side of the preview pictures: plenty for a page column, cheap to read back every few frames. */
const PREVIEW_SIDE = 720;
const TICK_MS = 100;

/** The pages of the preview's site whose pictures are drawn, one canvas per media slot. */
function sourcesOf(site: Site, index: number): Map<number, SiteSource> {
  const out = new Map<number, SiteSource>();
  for (const b of site.pages[index].blocks) if (b.type === 'media' && b.source) out.set(b.slot, b.source);
  return out;
}

/**
 * A WAV of one loop of the page's music for the preview's player, made again when anything feeding it changes. It only plays when the
 * visitor's button is pressed (no autoplay), as on the exported page.
 */
function useMusic(source: SiteSource | null): string | undefined {
  const { io } = useApp();
  const graph = useEd((s) => s.graph);
  const [url, setUrl] = useState<string>();
  const key = useMemo(() => {
    if (!source) return '';
    const up = upstream(graph, source.node);
    up.add(source.node);
    const p = graph.project;
    return JSON.stringify([source, p.duration, p.loopLength, p.fps, graph.nodes.filter((n) => up.has(n.id)).map((n) => [n.id, n.params, n.bypass]), graph.edges.filter((e) => up.has(e.to.node))]);
  }, [graph, source]);
  const latest = useRef({ graph, source });
  latest.current = { graph, source };
  useEffect(() => {
    let dead = false;
    let made: string | undefined;
    const timer = window.setTimeout(() => {
      const { graph, source } = latest.current;
      if (!source) return;
      void io.audio
        .renderLoop(musicGraph(graph, io.registry, source))
        .then((blob) => {
          if (dead || !blob) return;
          made = URL.createObjectURL(blob);
          setUrl(made);
        })
        .catch(() => undefined); // a source that fails shows its error on its own node
    }, 400);
    return () => {
      dead = true;
      window.clearTimeout(timer);
      if (made) URL.revokeObjectURL(made);
      setUrl(undefined);
    };
  }, [key, io]);
  return url;
}

/**
 * The web page preview in the viewer: the HTML and CSS the website export writes (io/site/html.ts), inside a shadow root so the app's
 * styles stay out of it (not an iframe: the desktop app forbids frames). Its pictures are live frames of whatever is wired in.
 */
export function PageView({ nodeId }: { nodeId: string }) {
  const layout = useEd((s) => s.graph.nodes.find((n) => n.id === nodeId)?.params.layout);
  return layout === 'live' ? <LivePageView nodeId={nodeId} /> : <FlowPageView nodeId={nodeId} />;
}

function FlowPageView({ nodeId }: { nodeId: string }) {
  const { io, ed } = useApp();
  const graph = useEd((s) => s.graph);
  const phone = useIsPhone();
  const host = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(0);
  const site = useMemo(() => buildSite(graph, nodeId, io.registry), [graph, nodeId, io.registry]);
  const index = site && shown < site.pages.length ? shown : 0;
  useEffect(() => setShown(0), [nodeId]);

  const size = { width: graph.project.width, height: graph.project.height };
  const proxy = Math.min(1, PREVIEW_SIDE / Math.max(size.width, size.height));
  const track = site?.pages[index].blocks.find((b) => b.type === 'music');
  const music = useMusic(track?.type === 'music' ? track.source : null);
  const html = site ? pageBody(site, index, { media: (_s, slot) => (slot === 0 ? { kind: 'audio', src: music } : { kind: 'canvas', width: size.width * proxy, height: size.height * proxy }) }) : '';

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    // `html` is built by pageBody, which escapes every piece of user text and only lets checked links through
    root.innerHTML = `<style>:host{display:block;min-height:100%} .pg{min-height:100%}${SITE_CSS.replace('html, body { margin: 0; padding: 0; }\nbody { min-height: 100vh; display: grid; }\n', '')}</style>${html}`;
    // a link in the preview never leaves the app: a sub page link turns to that page, the rest do nothing
    const click = (e: Event) => {
      const a = (e.target as Element).closest?.('a');
      if (!a) return;
      e.preventDefault();
      const to = a.getAttribute('data-page');
      if (to !== null) setShown(Number(to));
    };
    root.addEventListener('click', click);
    root.addEventListener('auxclick', click);
    return () => {
      root.removeEventListener('click', click);
      root.removeEventListener('auxclick', click);
    };
  }, [html]);

  // Draw the wired pictures at the playhead. One at a time, and only when the frame or the graph changed.
  const latest = useRef({ site, index, proxy });
  latest.current = { site, index, proxy };
  useEffect(() => {
    let busy = false;
    let done = '';
    let stopped = false;
    let last: unknown = null;
    const draw = async () => {
      const { site, index, proxy } = latest.current;
      const root = host.current?.shadowRoot;
      if (busy || !site || !root || document.hidden) return;
      const sources = sourcesOf(site, index);
      if (!sources.size) return;
      const s = ed.state;
      const seconds = io.player.getState().seconds;
      const canvases = [...root.querySelectorAll('canvas[data-slot]')] as HTMLCanvasElement[];
      // a canvas that was just (re)written by the page has no stamp yet, so it is drawn even at the same frame
      const key = `${seconds}|${s.item}|${index}|${proxy}`;
      if (key === done && last === s.graph && canvases.every((c) => c.dataset.drawn)) return;
      busy = true;
      try {
        for (const canvas of canvases) {
          const src = sources.get(Number(canvas.dataset.slot));
          if (!src || stopped) continue;
          await io.evaluate(s.graph, src.node, {
            port: src.port,
            seconds,
            item: s.item,
            proxy,
            use: async (v) => {
              const image = v as ImageValue | null;
              if (!image || image.kind !== 'image') return;
              const px = await io.engine.gpu.read(image, true, true);
              if (canvas.width !== image.width || canvas.height !== image.height) {
                canvas.width = image.width;
                canvas.height = image.height;
              }
              const data = new ImageData(image.width, image.height);
              data.data.set(px);
              canvas.getContext('2d')?.putImageData(data, 0, 0);
            },
          }).catch(() => undefined); // a source that fails shows its error on its own node
          canvas.dataset.drawn = '1';
        }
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
    <div className="rs-pageview" data-pageview data-nodrag data-nomenu onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div className="rs-pageview__scroll">
        <div ref={host} className="rs-pageview__host" />
      </div>
      {graph.nodes.some((n) => n.id === nodeId && n.type === PAGE_TYPE) && (
        // under the page, never on it (in the bar under the picture on a phone)
        <InDock>
          <div className="rs-pageview__bar">
            {phone && <button className="rs-btn rs-pageview__edit" onClick={() => openPageSheet(nodeId)}>Edit page</button>}
            <ExportWebsiteButton nodeId={nodeId} />
          </div>
        </InDock>
      )}
    </div>
  );
}
