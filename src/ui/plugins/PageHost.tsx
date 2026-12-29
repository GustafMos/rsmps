import * as React from 'react';
import { pluginHost } from '../../io/plugin-host';
import { frameGraph } from '../graph/gestures';
import { Icon, type IconName } from '../components/Icon';
import { useOverlay } from '../lib/overlay';
import { useApp } from '../store/context';
import { PackBoundary } from './boundary';
import { usePluginHost } from './hooks';
import { makePluginEditor } from './runtime';
import './plugins.css';

/** A page's icon: one of the app's own icon names, or a stack when the pack named none. */
export const pageIcon = (icon: string | undefined): IconName => (icon && icon in ICONS ? (icon as IconName) : 'stack');
const ICONS: Record<string, true> = { stack: true, puzzle: true, image: true, folder: true, gear: true, palette: true, camera: true, layout: true, menu: true, play: true, eye: true, file: true, save: true, open: true, plug: true, keyboard: true };

/**
 * The page a plugin pack added (`api.pages.add`), shown instead of the node graph and filling the window. The graph keeps running underneath;
 * the page edits nodes through `ed` like the inspector does. Back (or Esc) returns to the graph.
 */
export function PluginPageHost() {
  const { ed } = useApp();
  usePluginHost();
  const id = pluginHost.openPageId();
  const page = id ? pluginHost.pages().find((p) => p.id === id) : undefined;
  if (!page) return null;
  return <Page key={page.id} id={page.id} title={page.title} icon={page.icon} pack={pluginHost.info(page.packId)?.name ?? page.packId} body={<PackBoundary what={`The page "${page.title}"`}><page.Component ed={makePluginEditor(ed)} close={() => pluginHost.openPage(null)} /></PackBoundary>} />;
}

function Page({ id, title, icon, pack, body }: { id: string; title: string; icon?: string; pack: string; body: React.ReactNode }) {
  const app = useApp();
  // a page that selected nodes (its own part of the graph) gets them shown when it goes back to the graph
  const [before] = React.useState(() => app.ed.state.selection);
  React.useEffect(() => () => {
    if (pluginHost.openPageId() || app.ed.state.selection === before || !app.ed.state.selection.length) return;
    requestAnimationFrame(() => frameGraph(app, true));
  }, [app, before]);
  useOverlay(() => pluginHost.openPage(null), true);
  return (
    <div className="rs-plugpage" role="dialog" aria-label={title} data-plugin-page={id}>
      <header className="rs-plugpage__head">
        <button className="rs-btn" onClick={() => pluginHost.openPage(null)} aria-label="Back to the node graph" title="Back to the node graph (Esc)"><Icon name="chevronLeft" size={16} /> Graph</button>
        <Icon name={pageIcon(icon)} size={18} />
        <span className="rs-plugpage__title">{title}</span>
        <span className="rs-plugpage__pack">{pack}</span>
      </header>
      <div className="rs-plugpage__body">{body}</div>
    </div>
  );
}
