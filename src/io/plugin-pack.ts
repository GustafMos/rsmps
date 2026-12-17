/**
 * Plugin packs (format 2): one `.rsmps-plugin` file = a zip with `plugin.json`, `main.js` and `assets/**`.
 * This file only READS and VALIDATES a pack (pure, no browser needed). Strict on purpose: a pack comes from a stranger.
 */
import { strFromU8, unzipSync } from 'fflate';

export const PACK_EXT = '.rsmps-plugin';
export const PACK_LIMITS = {
  /** the whole file, and the whole unpacked content */
  maxBytes: 200 * 1024 * 1024,
  maxFiles: 2000,
  maxFileBytes: 100 * 1024 * 1024,
  maxMainBytes: 8 * 1024 * 1024,
  maxManifestBytes: 64 * 1024,
  maxPathLength: 200,
} as const;

export interface PluginLicence {
  kind: 'gumroad';
  productId: string;
  /** https only; shown to the user, never opened without a tap */
  buyUrl: string;
}

export interface PluginManifest {
  format: 2;
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  minApp: string;
  entry: string;
  licence?: PluginLicence;
  official?: boolean;
}

export interface ParsedPack {
  manifest: PluginManifest;
  /** the text of the entry module */
  main: string;
  /** asset path (as written in the zip, below `assets/`, e.g. `tokens/orc.png`) -> bytes */
  assets: Map<string, Uint8Array>;
  size: number;
}

export const PACK_ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const SEMVER_RE = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-[0-9A-Za-z.-]{1,30})?$/;
const PRODUCT_RE = /^[A-Za-z0-9_=-]{1,80}$/;

/** `a` compared with `b` by major.minor.patch (a pre-release tag is ignored). Negative: a is older. */
export function compareSemver(a: string, b: string): number {
  const pa = SEMVER_RE.exec(a);
  const pb = SEMVER_RE.exec(b);
  if (!pa || !pb) return 0;
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d) return d;
  }
  return 0;
}

export const isSemver = (s: unknown): s is string => typeof s === 'string' && SEMVER_RE.test(s);

/** A safe relative path: no `..`, no leading slash or drive letter, no backslashes, no empty or control characters. */
export function safePackPath(p: string): boolean {
  if (!p || p.length > PACK_LIMITS.maxPathLength) return false;
  if (p.startsWith('/') || p.includes('\\') || /^[A-Za-z]:/.test(p)) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(p)) return false;
  return p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

/** A https address (only the address; it is shown, never opened by itself). */
export function isHttpsUrl(s: unknown, max = 300): s is string {
  if (typeof s !== 'string' || s.length > max) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.username && !u.password && !!u.hostname;
  } catch {
    return false;
  }
}

const text = (v: unknown, what: string, max: number, min = 1): string => {
  if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw new Error(`plugin.json: "${what}" must be text of ${min} to ${max} characters.`);
  return v.trim();
};

/** Check a parsed plugin.json. Throws a plain-words error; unknown keys are dropped. */
export function validateManifest(raw: unknown, appVersion: string): PluginManifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('plugin.json must be an object.');
  const m = raw as Record<string, unknown>;
  if (m.format !== 2) throw new Error('plugin.json: "format" must be 2.');
  if (typeof m.id !== 'string' || !PACK_ID_RE.test(m.id)) throw new Error('plugin.json: "id" must be lowercase letters, digits and dashes (for example "rsmps-tabletop").');
  if (!isSemver(m.version)) throw new Error('plugin.json: "version" must look like 1.2.3.');
  if (!isSemver(m.minApp)) throw new Error('plugin.json: "minApp" must look like 1.2.3.');
  const entry = typeof m.entry === 'string' ? m.entry : 'main.js';
  if (!safePackPath(entry) || !/\.m?js$/.test(entry) || entry.startsWith('assets/')) throw new Error('plugin.json: "entry" must be a .js file such as "main.js".');
  const out: PluginManifest = {
    format: 2,
    id: m.id,
    name: text(m.name, 'name', 80),
    version: m.version,
    author: text(m.author, 'author', 80),
    description: text(m.description, 'description', 600, 0),
    minApp: m.minApp,
    entry,
  };
  if (m.licence !== undefined) {
    const l = m.licence as Record<string, unknown> | null;
    if (!l || typeof l !== 'object') throw new Error('plugin.json: "licence" must be an object.');
    if (l.kind !== 'gumroad') throw new Error('plugin.json: licence "kind" must be "gumroad".');
    if (typeof l.productId !== 'string' || !PRODUCT_RE.test(l.productId)) throw new Error('plugin.json: licence "productId" is not valid.');
    if (!isHttpsUrl(l.buyUrl)) throw new Error('plugin.json: licence "buyUrl" must be a https address.');
    out.licence = { kind: 'gumroad', productId: l.productId, buyUrl: l.buyUrl };
  }
  if (m.official === true) out.official = true;
  if (compareSemver(appVersion, out.minApp) < 0) throw new Error(`"${out.name}" needs RSMPS ${out.minApp} or newer (this is ${appVersion}). Update the app first.`);
  return out;
}

const ASSET_EXT = /\.(png|jpe?g|webp|gif|svg|glb|mp3|ogg|wav|m4a|flac|woff2?|ttf|otf|json|txt)$/i;

export const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
  glb: 'model/gltf-binary', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', json: 'application/json', txt: 'text/plain',
};
export const mimeOf = (path: string): string => MIME[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream';

/** Unpack and validate a pack. Throws a plain-words error. Nothing is run. */
export function readPack(bytes: Uint8Array, appVersion: string): ParsedPack {
  if (bytes.length > PACK_LIMITS.maxBytes) throw new Error('This plugin file is too big (the limit is 200 MB).');
  let files: Record<string, Uint8Array>;
  let count = 0;
  let total = 0;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (f.name.endsWith('/')) return false;
        if (++count > PACK_LIMITS.maxFiles) throw new Error(`This plugin has too many files (the limit is ${PACK_LIMITS.maxFiles}).`);
        if (!safePackPath(f.name)) throw new Error(`This plugin has a file with an unsafe path: "${f.name.slice(0, 60)}".`);
        if (f.originalSize > PACK_LIMITS.maxFileBytes) throw new Error(`"${f.name}" is too big.`);
        total += f.originalSize;
        if (total > PACK_LIMITS.maxBytes) throw new Error('This plugin is too big once unpacked (the limit is 200 MB).');
        return f.name === 'plugin.json' || f.name === 'main.js' || f.name.startsWith('assets/') || /\.m?js$/.test(f.name);
      },
    });
  } catch (err) {
    if (err instanceof Error && /^(This plugin|".*" is too big)/.test(err.message)) throw err;
    throw new Error('This is not a plugin file (it could not be opened as a .rsmps-plugin zip).');
  }
  const mf = files['plugin.json'];
  if (!mf) throw new Error('This plugin file has no plugin.json.');
  if (mf.length > PACK_LIMITS.maxManifestBytes) throw new Error('plugin.json is too big.');
  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(mf));
  } catch {
    throw new Error('plugin.json is not valid JSON.');
  }
  const manifest = validateManifest(raw, appVersion);
  const main = files[manifest.entry];
  if (!main) throw new Error(`The plugin has no "${manifest.entry}".`);
  if (main.length > PACK_LIMITS.maxMainBytes) throw new Error(`"${manifest.entry}" is too big (the limit is 8 MB).`);
  const assets = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(files)) {
    if (!name.startsWith('assets/')) continue;
    const rel = name.slice('assets/'.length);
    if (!ASSET_EXT.test(rel)) throw new Error(`"${name}" is not a picture, model, sound, font or json file.`);
    assets.set(rel, data);
  }
  return { manifest, main: strFromU8(main), assets, size: bytes.length };
}
