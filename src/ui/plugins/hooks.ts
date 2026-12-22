import { useSyncExternalStore } from 'react';
import { pluginHost } from '../../io/plugin-host';

/** Re-render when a plugin pack adds or drops templates, actions, panels, overlays or pages (or a page is opened). Returns a version number. */
export function usePluginHost(): number {
  return useSyncExternalStore(pluginHost.subscribe, pluginHost.version, pluginHost.version);
}
