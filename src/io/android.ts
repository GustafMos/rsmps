/**
 * Which Android build is running RSMPS. The Android app is a thin wrapper around the web app (a Trusted Web Activity) that opens
 * `…/rsmps/?app=play` (Google Play build) or `…/rsmps/?app=apk` (the file from GitHub / itch.io). The value is read once and kept
 * for the rest of the session so it survives in-app navigation that drops the query. Plain web and desktop give null.
 *
 * The Play build must not link to outside payment or donation pages (Google Play payments policy), so the support entries check this.
 */
export type AndroidFlavour = 'play' | 'apk';

const KEY = 'rsmps.android.flavour';

interface Env {
  search: string;
  store: Pick<Storage, 'getItem' | 'setItem'> | null;
}

function realEnv(): Env {
  let store: Storage | null = null;
  try {
    store = typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    store = null;
  }
  return { search: typeof location === 'undefined' ? '' : location.search, store };
}

/** The flavour named in `search`, or null. */
export function parseFlavour(search: string): AndroidFlavour | null {
  const v = new URLSearchParams(search).get('app');
  return v === 'play' || v === 'apk' ? v : null;
}

let cached: AndroidFlavour | null | undefined;

/** 'play' or 'apk' inside the Android app, otherwise null. Read once, then remembered. */
export function androidFlavour(env: Env = realEnv()): AndroidFlavour | null {
  const fromUrl = parseFlavour(env.search);
  if (fromUrl) {
    try {
      env.store?.setItem(KEY, fromUrl);
    } catch {
      /* storage unavailable: the in-memory copy still holds */
    }
    return fromUrl;
  }
  try {
    const kept = env.store?.getItem(KEY) ?? null;
    return kept === 'play' || kept === 'apk' ? kept : null;
  } catch {
    return null;
  }
}

/** The flavour of this page, read once per page load. */
export function currentFlavour(): AndroidFlavour | null {
  if (cached === undefined) cached = androidFlavour();
  return cached;
}

/** True when the page must not show links to outside payment or donation pages (the Google Play build). */
export function hideSupportLinks(): boolean {
  return currentFlavour() === 'play';
}

/** Test hook. */
export function resetFlavourCache(): void {
  cached = undefined;
}
