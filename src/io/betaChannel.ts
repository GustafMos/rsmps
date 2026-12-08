/**
 * The web beta lives at /rsmps/beta/ beside the stable web app at /rsmps/ (same browser origin, so the same localStorage and
 * IndexedDB). A beta can save things the stable version cannot read, so under /beta/ every saved setting and database gets
 * its own name ("beta:" / "beta-"): the beta never reads or overwrites the stable app's projects and settings.
 */
export const BETA_KEY_PREFIX = 'beta:';
export const BETA_DB_PREFIX = 'beta-';

/** True when the page is served from the /beta/ folder of the site. */
export function isBetaChannel(pathname: string): boolean {
  return /\/beta(\/|$)/.test(pathname);
}

/** Runs once, before any other module touches storage. Only does anything on a /beta/ page. */
export function installBetaStorage(): void {
  if (typeof location === 'undefined' || !isBetaChannel(location.pathname)) return;
  if (typeof Storage !== 'undefined') {
    const proto = Storage.prototype;
    for (const m of ['getItem', 'setItem', 'removeItem'] as const) {
      const orig = proto[m] as (this: Storage, key: string, value?: string) => unknown;
      (proto as unknown as Record<string, unknown>)[m] = function (this: Storage, key: string, value?: string) {
        const k = BETA_KEY_PREFIX + key;
        return m === 'setItem' ? orig.call(this, k, value) : orig.call(this, k);
      };
    }
  }
  if (typeof IDBFactory !== 'undefined') {
    const proto = IDBFactory.prototype;
    const open = proto.open;
    const del = proto.deleteDatabase;
    proto.open = function (this: IDBFactory, name: string, version?: number) {
      return open.call(this, BETA_DB_PREFIX + name, version);
    } as typeof proto.open;
    proto.deleteDatabase = function (this: IDBFactory, name: string) {
      return del.call(this, BETA_DB_PREFIX + name);
    };
  }
}

installBetaStorage();
