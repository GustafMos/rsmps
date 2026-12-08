import { isBetaChannel } from './betaChannel';
import { isDesktop } from './desktop';

/** Whether this page should register the offline service worker: production web build, over http(s), not the desktop app. */
export function shouldRegisterWorker(opts: { prod: boolean; protocol: string; hasWorkerApi: boolean; desktop: boolean }): boolean {
  return opts.prod && opts.hasWorkerApi && !opts.desktop && (opts.protocol === 'https:' || opts.protocol === 'http:');
}

/**
 * Registers `sw.js` so the web app (and the Android app, which shows the same page) opens offline after the first visit.
 * Never in dev, never in the desktop app. The phone companion page (phone.html) has its own entry and never calls this.
 */
export function registerOfflineWorker(): void {
  const ok = shouldRegisterWorker({
    prod: import.meta.env.PROD,
    protocol: typeof location === 'undefined' ? '' : location.protocol,
    hasWorkerApi: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    desktop: isDesktop(),
  });
  if (!ok) return;
  const start = () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
    if (isBetaChannel(location.pathname)) void repairStableOfflineCopy();
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

/**
 * The beta page sits under the stable app's worker scope. On the very first visit that older worker answers the page request and
 * saves it as the stable app's own offline start page, so the stable app would open the beta page offline. Put the real stable
 * start page back (a failure just leaves things as they are; the next online visit to the stable app fixes it too).
 */
async function repairStableOfflineCopy(): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const stableIndex = new URL('../index.html', location.href).href;
    const names = (await caches.keys()).filter((n) => n.startsWith('rsmps-'));
    for (const name of names) {
      const cache = await caches.open(name);
      if (!(await cache.match(stableIndex))) continue;
      const res = await fetch(stableIndex, { cache: 'reload' });
      if (res.ok) await cache.put(stableIndex, res);
    }
  } catch {
    /* offline or blocked: nothing to repair now */
  }
}
