import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PluginInfo } from '../../io/api';
import { pluginHost } from '../../io/plugin-host';
import { Icon } from '../components/Icon';
import { pageIcon } from '../plugins/PageHost';
import { usePluginHost } from '../plugins/hooks';
import { shopLinksAllowed } from '../plugins/missing';
import '../plugins/plugins.css';
import { useApp } from '../store/context';
import { AddonsSection } from './AddonsSection';
import { AiModelsSection } from './AiModelsSection';
import { Dialog } from './Dialog';

const STATE: Record<NonNullable<PluginInfo['status']>, { text: string; tone: string }> = {
  running: { text: 'Running', tone: 'is-ok' },
  'needs-key': { text: 'Needs a licence key', tone: 'is-warn' },
  'check-needed': { text: 'Licence check needed', tone: 'is-warn' },
  revoked: { text: 'Licence switched off', tone: 'is-bad' },
  error: { text: 'Error', tone: 'is-bad' },
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** What a running pack added, in plain words. */
function addsLine(p: PluginInfo): string {
  const a = p.adds!;
  const parts = [plural(p.nodeIds.length, 'node'), a.templates ? plural(a.templates, 'template') : '', a.actions ? plural(a.actions, 'Do more button') : '', a.pages ? plural(a.pages, 'page') : ''].filter(Boolean);
  return `Adds ${parts.join(', ')}`;
}

function PluginRow({ p }: { p: PluginInfo }) {
  const { io, ed } = useApp();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const status = p.status ?? (p.error ? 'error' : 'running');
  const st = STATE[status];
  const pages = status === 'running' ? pluginHost.pages().filter((pg) => pg.packId === p.id) : [];
  const unlock = async () => {
    if (!key.trim() || busy) return;
    setBusy(true);
    try {
      const info = await io.plugins.enterKey(p.id, key);
      if (info.status === 'running') {
        setKey(''); // the key is kept by the app, not in this box
        ed.toast(`${info.name ?? 'The plugin'} is unlocked.`, 'ok');
      }
    } finally {
      setBusy(false);
    }
  };
  const check = async () => {
    setBusy(true);
    try {
      const info = await io.plugins.recheck(p.id);
      if (info?.status !== 'running') ed.toast('Could not check the licence yet. Connect to the internet and try again.', 'info');
    } finally {
      setBusy(false);
    }
  };
  const asksKey = !!p.licence && (status === 'needs-key' || status === 'revoked');
  return (
    <div className={`rs-plug${status === 'error' ? ' has-error' : ''}`} data-plugin={p.id} data-status={status}>
      <div className="rs-plug__main">
        <div className="rs-plug__name">
          <strong>{p.name ?? p.fileName}</strong>
          {p.version && <span className="rs-plug__meta">v{p.version}</span>}
          {p.official && <span className="rs-plug__badge is-official" title="Made by the maker of RSMPS">Official</span>}
          {p.format === 2 && <span className={`rs-plug__state ${st.tone}`}>{st.text}</span>}
        </div>
        {p.author && <span className="rs-plug__meta">by {p.author}</span>}
        {p.description && <span className="rs-plug__desc">{p.description}</span>}
        {p.error && status !== 'revoked' ? <span className="rs-plug__err">{p.error}</span> : p.format !== 2 ? <span className="rs-plug__ids rs-mono">{p.nodeIds.join(', ') || 'no nodes'}</span> : null}
        {status === 'running' && p.format === 2 && p.adds && <span className="rs-plug__meta">{addsLine(p)}</span>}
        {status === 'running' && p.licence?.email && <span className="rs-plug__meta">Licensed to {p.licence.email}</span>}
        {status === 'check-needed' && <span className="rs-plug__msg">Connect to the internet once to check your licence.</span>}
        {status === 'revoked' && <span className="rs-plug__err">{p.error ?? p.licence?.message ?? 'This licence is switched off.'}</span>}
      </div>
      <div className="rs-plug__btns">
        {pages.map((pg) => <button key={pg.id} className="rs-btn" onClick={() => { pluginHost.openPage(pg.id); ed.openDialog(null); }}><Icon name={pageIcon(pg.icon)} /> {pg.title}</button>)}
        {status === 'check-needed' && <button className="rs-btn rs-btn--primary" disabled={busy} onClick={() => void check()}>Check now</button>}
        {p.licence && shopLinksAllowed() && status !== 'running' && <a className="rs-btn" href={p.licence.buyUrl} target="_blank" rel="noopener noreferrer" title={`Opens ${p.licence.buyUrl}`}>Buy</a>}
        <button className="rs-btn rs-btn--danger" onClick={() => void io.plugins.remove(p.id)} title="Remove this plugin"><Icon name="trash" /> Remove</button>
      </div>
      {asksKey && (
        <form className="rs-plug__key" onSubmit={(e) => { e.preventDefault(); void unlock(); }}>
          <input type="text" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Licence key" aria-label="Licence key" autoComplete="off" autoCapitalize="off" spellCheck={false} />
          <button type="submit" className="rs-btn rs-btn--primary" disabled={busy || !key.trim()}>{busy ? 'Checking…' : 'Unlock'}</button>
          {p.licence?.message && status === 'needs-key' && <span className="rs-plug__msg" role="status">{p.licence.message}</span>}
        </form>
      )}
    </div>
  );
}

export function PluginsDialog() {
  const { io, ed } = useApp();
  const sub = useCallback((fn: () => void) => io.plugins.subscribe(fn), [io]);
  const ver = useRef(0);
  const version = useSyncExternalStore(
    useCallback((fn: () => void) => sub(() => { ver.current++; fn(); }), [sub]),
    () => ver.current,
  );
  usePluginHost();
  const list = useMemo(() => io.plugins.list(), [io, version]);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const install = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const info = await io.plugins.install(f);
      if (info.error) ed.toast(`${info.name ?? info.fileName}: ${info.error}`, 'error');
      else if (info.status === 'needs-key') ed.toast(`${info.name} is installed. Enter your licence key to switch it on.`, 'info');
      else ed.toast(info.format === 2 ? `Installed ${info.name}` : `Installed ${info.nodeIds.length} node${info.nodeIds.length === 1 ? '' : 's'} from ${info.fileName}`, 'ok');
    } catch (err) {
      ed.toast(`Plugin failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Plugins" onClose={() => ed.openDialog(null)} width={560}
      footer={<><button className="rs-btn" onClick={() => ed.openDialog(null)}>Close</button><button className="rs-btn rs-btn--primary" disabled={busy} onClick={() => file.current?.click()}><Icon name="plus" /> Install plugin…</button></>}>
      <input ref={file} type="file" accept=".js,.mjs,.rsmps-plugin,text/javascript" hidden onChange={(e) => { void install(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="rs-dlg__sec"><span className="rs-caps">Your plugins</span></div>
      <div className="rs-dlg__warn">
        <Icon name="warn" />
        <span>Plugins are code. They run inside this page with the same access as the app itself. Only install plugins from people you trust. A licence key switches a paid plugin on; it does not make the plugin safe.</span>
      </div>
      <p className="rs-dlg__note">
        Install a <code className="rs-mono">.rsmps-plugin</code> pack (nodes, templates, tools and pages) or a single <code className="rs-mono">.js</code> file of nodes. See <code className="rs-mono">docs/PLUGINS.md</code>.
      </p>
      {list.length === 0 ? (
        <div className="rs-empty" style={{ border: '1px dashed var(--line-strong)' }}>No plugins installed.</div>
      ) : (
        <div className="rs-dlg__list">
          {list.map((p) => <PluginRow key={p.id} p={p} />)}
        </div>
      )}
      <AddonsSection />
      <AiModelsSection />
    </Dialog>
  );
}
