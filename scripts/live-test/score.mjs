// Scoring for the live test: pure functions (stamp, matching, summary) plus the FFmpeg calls that decode and score.
import { spawn } from 'node:child_process';
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Height in pixels of the stamped strip at the top of the stream picture. It is cut from both pictures before scoring. */
export const STRIP = 16;
/** The stream sizes of the app (src/ui/store/stream.ts, STREAM_QUALITIES; score.test.mjs checks they still agree). */
export const QUALITIES = {
  '720p30': { width: 1280, height: 720, fps: 30, kbps: 3000 },
  '720p60': { width: 1280, height: 720, fps: 60, kbps: 4500 },
  '1080p30': { width: 1920, height: 1080, fps: 30, kbps: 4500 },
  '1080p60': { width: 1920, height: 1080, fps: 60, kbps: 6000 },
  v720p30: { width: 720, height: 1280, fps: 30, kbps: 3000 },
};
export const BURSTS = 5;
export const BURST_LENGTH = 8;

/* ------------------------------------------------------------------ stamp */

/** 24 cells for a frame number: 16 data bits, then an 8 bit check. Self-contained: run.mjs injects its source into the page. */
export function stampBits(id) {
  let crc = 0;
  for (const byte of [(id >> 8) & 255, id & 255]) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 128 ? ((crc << 1) ^ 7) & 255 : (crc << 1) & 255;
  }
  crc ^= 0x5a; // so that an all-black or all-white strip is never a valid number
  const bits = [];
  for (let i = 15; i >= 0; i--) bits.push((id >> i) & 1);
  for (let i = 7; i >= 0; i--) bits.push((crc >> i) & 1);
  return bits;
}

/** 24 grey levels (one per cell) back to the frame number, or null when a cell is unclear or the check is wrong. */
export function decodeCells(cells) {
  const bits = [];
  for (let i = 0; i < 24; i++) {
    const v = cells[i];
    if (v < 96) bits.push(0);
    else if (v > 160) bits.push(1);
    else return null;
  }
  const id = bits.slice(0, 16).reduce((n, b) => n * 2 + b, 0);
  return stampBits(id).every((b, i) => b === bits[i]) ? id : null;
}

/* --------------------------------------------------------------- matching */

/**
 * What arrived, against what was drawn.
 * ids/times: one per arrived picture (id null = unreadable). draws: Map id -> { source } where `source` names the app picture
 * that was drawn (null = unknown). startId..endId: the draws of the measured time.
 */
export function analyseArrived({ ids, times, draws, startId, endId, fps }) {
  const inside = (id) => id !== null && id >= startId && id <= endId;
  const first = ids.findIndex(inside);
  let last = -1;
  for (let i = ids.length - 1; i >= 0; i--) if (inside(ids[i])) { last = i; break; }
  if (first < 0) throw new Error('No frame number of the measured time could be read in the received video.');
  const seen = new Set();
  const pictures = new Set();
  let readable = 0;
  let unreadable = 0;
  let unknownSource = false;
  let runKey;
  let runStart = times[first];
  let freeze = 0;
  for (let i = first; i <= last; i++) {
    const id = ids[i];
    if (id === null) { unreadable++; continue; } // counts as "no change" for the freeze
    if (!inside(id)) continue;
    readable++;
    seen.add(id);
    const source = draws.get(id)?.source ?? null;
    if (source === null) unknownSource = true;
    const key = source ?? `id${id}`;
    pictures.add(key);
    if (key !== runKey) {
      if (runKey !== undefined) freeze = Math.max(freeze, times[i] - runStart);
      runKey = key;
      runStart = times[i];
    }
  }
  const end = times[last] + 1 / fps;
  freeze = Math.max(freeze, end - runStart);
  const seconds = end - times[first];
  const sent = endId - startId + 1;
  return {
    sent,
    arrived: seen.size,
    repeated: readable - seen.size,
    lost: sent - seen.size,
    unreadable,
    seconds,
    longestFreezeSeconds: freeze,
    newPicturesPerSecond: unknownSource ? null : pictures.size / seconds,
    firstIndex: first,
    lastIndex: last,
  };
}

/** Average, lowest and highest video bitrate (kbit/s) of the packets whose time is in [from, to). Only whole seconds count for low/high. */
export function bitrateStats(packets, from, to) {
  const inside = packets.filter((p) => p.pts >= from - 1e-6 && p.pts < to - 1e-6);
  const average = (inside.reduce((n, p) => n + p.size, 0) * 8) / (to - from) / 1000;
  const buckets = new Array(Math.floor(to - from + 1e-6)).fill(0);
  for (const p of inside) {
    const k = Math.floor(p.pts - from + 1e-6);
    if (k >= 0 && k < buckets.length) buckets[k] += (p.size * 8) / 1000;
  }
  return { average, lowest: buckets.length ? Math.min(...buckets) : null, highest: buckets.length ? Math.max(...buckets) : null };
}

/** Share (0..1) of the measured draws per source size "WxH". */
export function sizeShares(draws) {
  const count = {};
  for (const d of draws) count[d.size] = (count[d.size] ?? 0) + 1;
  for (const k of Object.keys(count)) count[k] /= draws.length;
  return count;
}

/** For each burst frame the arrived picture with the same number (its first copy), or -1. */
export function matchShots(shots, ids) {
  const at = new Map();
  ids.forEach((id, i) => { if (id !== null && !at.has(id)) at.set(id, i); });
  return shots.map((s) => ({ ...s, index: at.get(s.id) ?? -1 }));
}

/** Fails the case when fewer than half of the burst frames are in the video. */
export function requireMatches(matched, what) {
  const found = matched.filter((m) => m.index >= 0).length;
  if (!matched.length) throw new Error('No clean pictures were captured while live.');
  if (found * 2 < matched.length) throw new Error(`Only ${found} of ${matched.length} captured pictures were found in the ${what}.`);
  return found;
}

/** Best of several candidates by error (lower is better); `clear` only when the runner-up is at least 25 % worse. */
export function bestAlignment(candidates) {
  const sorted = [...candidates].sort((a, b) => a.error - b.error);
  const [best, second] = sorted;
  if (!best) return { best: null, clear: false };
  return { best, clear: !!second && second.error > 0 && second.error >= best.error * 1.25 };
}

/* ---------------------------------------------------------------- summary */

export const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

export function percentile(values, p) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const at = (p / 100) * (s.length - 1);
  const lo = Math.floor(at);
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (at - lo);
}

/** Per-burst score lists to one summary; the first picture of each burst is left out (it has no motion reference). */
export function summarise(bursts) {
  const vmaf = bursts.flatMap((b) => b.vmaf.slice(1));
  const ssim = bursts.flatMap((b) => b.ssim.slice(1));
  return { vmaf: mean(vmaf), vmafLow: percentile(vmaf, 5), ssim: mean(ssim), frames: vmaf.length };
}

/* ----------------------------------------------------------------- ffmpeg */

/** Run FFmpeg, resolve with its standard output; reject with the end of its error text. */
export function run(ffmpeg, args, cwd) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const out = [];
    let err = '';
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`FFmpeg failed (${code}): ${err.trim()}`))));
  });
}

/** The frame number of every picture of a video, in order (null = unreadable). */
export async function readIds(ffmpeg, file) {
  const raw = await run(ffmpeg, ['-i', file, '-map', '0:v:0', '-vf', `crop=iw:${STRIP - 4}:0:2,scale=24:1:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1']);
  const ids = [];
  for (let at = 0; at + 24 <= raw.length; at += 24) ids.push(decodeCells(raw.subarray(at, at + 24)));
  return ids;
}

/** Video packets { pts seconds, size bytes }, sorted by time (the order decoded pictures come out in). */
export async function readPackets(ffmpeg, file) {
  const text = (await run(ffmpeg, ['-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'framecrc', 'pipe:1'])).toString();
  const tb = /#tb 0: (\d+)\/(\d+)/.exec(text);
  if (!tb) throw new Error('Could not read the packet list of the video.');
  const unit = Number(tb[1]) / Number(tb[2]);
  return text
    .split('\n')
    .filter((l) => /^\s*0,/.test(l))
    .map((l) => l.split(',').map((s) => s.trim()))
    .map((f) => ({ pts: Number(f[2]) * unit, size: Number(f[4]) }))
    .sort((a, b) => a.pts - b.pts);
}

const frameBytes = (w, h) => (w * h * 3) / 2;
const toYuv = (matrix) => `scale=out_color_matrix=${matrix}:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p`;

/** A PNG as one yuv420p picture (limited range, the given matrix), strip cut off. */
export function cleanYuv(ffmpeg, png, matrix = 'bt709') {
  return run(ffmpeg, ['-i', png, '-vf', `crop=iw:ih-${STRIP}:0:${STRIP},${toYuv(matrix)}`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1']);
}

/** Chosen pictures (by index) of a video as yuv420p buffers, strip cut off, colours as they arrived. */
export async function videoFrames(ffmpeg, file, indexes, width, height) {
  const wanted = [...new Set(indexes)].sort((a, b) => a - b);
  const pick = wanted.map((i) => `eq(n\\,${i})`).join('+');
  const raw = await run(ffmpeg, ['-i', file, '-map', '0:v:0', '-vf', `select=${pick},crop=iw:ih-${STRIP}:0:${STRIP},scale=out_range=tv,format=yuv420p`, '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1']);
  const size = frameBytes(width, height - STRIP);
  if (raw.length !== size * wanted.length) throw new Error(`Expected ${wanted.length} pictures of ${width}x${height} from ${file}, got ${raw.length / size}.`);
  return new Map(wanted.map((i, k) => [i, raw.subarray(k * size, (k + 1) * size)]));
}

/** VMAF (default model) and SSIM of two equally long lists of yuv420p pictures. `dir` is a scratch folder. */
export async function scorePictures(ffmpeg, dir, distorted, reference, width, height, fps) {
  const h = height - STRIP;
  await writeFile(join(dir, 'dist.yuv'), Buffer.concat(distorted));
  await writeFile(join(dir, 'ref.yuv'), Buffer.concat(reference));
  const input = (f) => ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${width}x${h}`, '-r', String(fps), '-i', f];
  await run(ffmpeg, [...input('dist.yuv'), ...input('ref.yuv'), '-lavfi', '[0:v]split[a][b];[1:v]split[c][d];[a][c]libvmaf=log_fmt=json:log_path=vmaf.json:n_threads=4;[b][d]ssim=stats_file=ssim.txt', '-f', 'null', '-'], dir);
  const vmaf = JSON.parse(await readFile(join(dir, 'vmaf.json'), 'utf8')).frames.map((f) => f.metrics.vmaf);
  const ssim = (await readFile(join(dir, 'ssim.txt'), 'utf8')).trim().split('\n').map((l) => Number(/All:([\d.]+)/.exec(l)[1]));
  return { vmaf, ssim };
}

/** Mean of (a - b) per plane over pairs of yuv420p pictures. */
export function planeDifference(pairs, width, height) {
  const y = width * (height - STRIP);
  const sums = [0, 0, 0];
  for (const [a, b] of pairs) {
    for (let i = 0; i < a.length; i++) sums[i < y ? 0 : i < y * 1.25 ? 1 : 2] += a[i] - b[i];
  }
  return { y: sums[0] / (y * pairs.length), u: sums[1] / ((y / 4) * pairs.length), v: sums[2] / ((y / 4) * pairs.length) };
}

/** True when the luma of a yuv420p picture is (nearly) one value. */
export function isFlat(picture, width, height) {
  const n = width * (height - STRIP);
  let sum = 0;
  let squares = 0;
  for (let i = 0; i < n; i++) {
    sum += picture[i];
    squares += picture[i] ** 2;
  }
  return squares / n - (sum / n) ** 2 < 4;
}

/** Mean squared luma difference of two yuv420p pictures. */
export function lumaError(a, b, width, height) {
  const n = width * (height - STRIP);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (a[i] - b[i]) ** 2;
  return sum / n;
}

/** Top-left corner of the `cw` x `ch` area of a luma plane with the most edges. */
export function detailedArea(luma, width, height, cw, ch) {
  let best = { x: 0, y: 0, sum: -1 };
  const steps = (max) => { const out = []; for (let v = 0; v < max; v += 64) out.push(v); out.push(max); return out; };
  for (const y of steps(height - ch)) {
    for (const x of steps(width - cw)) {
      let sum = 0;
      for (let j = y; j < y + ch - 1; j += 4) {
        for (let i = x; i < x + cw - 1; i += 4) {
          const p = j * width + i;
          sum += Math.abs(luma[p] - luma[p + 1]) + Math.abs(luma[p] - luma[p + width]);
        }
      }
      if (sum > best.sum) best = { x, y, sum };
    }
  }
  return { x: best.x & ~1, y: best.y & ~1 };
}

/** One PNG, clean on the left and arrived on the right, both a 100 % crop of the most detailed area. */
export async function sideBySide(ffmpeg, dir, out, clean, arrived, width, height, matrix) {
  const h = height - STRIP;
  const cw = Math.min(640, width) & ~1;
  const ch = Math.min(480, h) & ~1;
  const { x, y } = detailedArea(clean, width, h, cw, ch);
  await writeFile(join(dir, 'a.yuv'), clean);
  await writeFile(join(dir, 'b.yuv'), arrived);
  const input = (f) => ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${width}x${h}`, '-i', f];
  const rgb = `scale=in_color_matrix=${matrix}:in_range=tv:flags=accurate_rnd+full_chroma_int,format=rgb24,crop=${cw}:${ch}:${x}:${y}`;
  await run(ffmpeg, [...input('a.yuv'), ...input('b.yuv'), '-filter_complex', `[0:v]${rgb},pad=${cw + 6}:${ch}:0:0:white[l];[1:v]${rgb}[r];[l][r]hstack`, '-frames:v', '1', '-update', '1', 'side.png'], dir);
  await copyFile(join(dir, 'side.png'), out);
}
