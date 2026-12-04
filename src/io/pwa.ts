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
  const start = () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
