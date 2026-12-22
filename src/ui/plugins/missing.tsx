import './plugins.css';
import { useEffect, useReducer } from 'react';
import { androidFlavour } from '../../io/android';
import type { PluginInfo } from '../../io/api';
import { pluginHost } from '../../io/plugin-host';
import { Icon } from '../components/Icon';
import { useApp, useEd } from '../store/context';
import { usePluginHost } from './hooks';

/** May the app show a link to a shop? Not in the Google Play build (Play forbids outside payment links). */
export const shopLinksAllowed = (): boolean => androidFlavour() !== 'play';

export interface MissingPack {
  id: string;
  name: string;
  buyUrl?: string;
  /** not-installed, or why the installed pack is not running */
  state: 'not-installed' | 'needs-key' | 'check-needed' | 'revoked' | 'error';
  message?: string;
}

/** For a node whose type is not in the registry: which pack it came from and what is missing. Null when the type has no pack name (an old single-file plugin). */
export function useMissingPack(type: string): MissingPack | null {
  const { io } = useApp();
  const refs = useEd((s) => s.graph.plugins);
  usePluginHost();
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => io.plugins.subscribe(redraw), [io]); // installing, removing or unlocking a plugin changes what a node says
  const list = io.plugins.list();
  const owner = pluginHost.packOfType(type);
  if (!owner) return null;
  const ref = refs?.find((r) => r.id === owner.id);
  const inst: PluginInfo | undefined = list.find((p) => p.id === owner.id);
  if (!ref && !inst && !owner.info) return null;
  const name = inst?.name ?? owner.info?.name ?? ref?.name ?? owner.id;
  const buyUrl = inst?.licence?.buyUrl ?? owner.info?.buyUrl ?? ref?.buyUrl;
  if (inst && inst.status && inst.status !== 'running') return { id: owner.id, name, buyUrl, state: inst.status, message: inst.error ?? inst.licence?.message };
  return { id: owner.id, name, buyUrl, state: 'not-installed' };
}

const WHY: Record<MissingPack['state'], string> = {
  'not-installed': 'It is not installed on this device.',
  'needs-key': 'It needs a licence key. Open Plugins and enter it.',
  'check-needed': 'Connect to the internet once to check your licence.',
  revoked: 'Its licence is switched off.',
  error: 'It did not start.',
};

/** "Needs the <name> plugin" with the one next step: Get it (if the project knows the shop address) or open Plugins. */
export function MissingPluginNote({ type, compact }: { type: string; compact?: boolean }) {
  const { ed } = useApp();
  const m = useMissingPack(type);
  if (!m) return null;
  const host = m.buyUrl ? new URL(m.buyUrl).host : '';
  return (
    <div className="rs-missing" data-missing-plugin={m.id} role="note">
      <div className="rs-missing__head"><Icon name="plug" size={16} /><strong>Needs the {m.name} plugin</strong></div>
      {!compact && <p className="rs-insp__hint">{m.message ?? WHY[m.state]} The nodes and wires stay in your project; nothing else is affected.</p>}
      <div className="rs-missing__btns">
        {m.state === 'not-installed' && m.buyUrl && shopLinksAllowed() && (
          <button className="rs-btn rs-btn--primary" title={`Opens ${m.buyUrl} in a new tab`} onClick={() => window.open(m.buyUrl, '_blank', 'noopener,noreferrer')}>Get it{!compact && <span className="rs-missing__host"> ({host})</span>}</button>
        )}
        <button className="rs-btn" onClick={() => ed.openDialog('plugins')}><Icon name="puzzle" size={14} /> {m.state === 'needs-key' ? 'Enter key…' : 'Plugins…'}</button>
      </div>
    </div>
  );
}
