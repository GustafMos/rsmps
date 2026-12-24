// results.json and report.md of a live test run.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const num = (v, digits = 1) => (v === null || v === undefined || !Number.isFinite(v) ? 'not measured' : v.toFixed(digits).replace(/^-(0(\.0+)?)$/, '$1'));

/** The most new pictures a second there can be: the project's frame rate, or the stream's when that is lower. */
const wanted = (r) => Math.min(r.fps, r.projectFps);

export function summaryLine(r) {
  if (r.failed) return `${r.name}: FAILED: ${r.failed}`;
  return `${r.name}: quality ${num(r.arrived.vmaf)} (first encode ${num(r.first.vmaf)}), ${num(r.bitrate.average, 0)} kbit/s, ${num(r.stream.newPicturesPerSecond)} new pictures/s of ${wanted(r)}, lost ${r.stream.lost} of ${r.stream.sent}, longest freeze ${num(r.stream.longestFreezeSeconds, 2)} s`;
}

export function markdown(results) {
  const head = ['Case', 'Size', 'Bitrate kbit/s (average, lowest to highest second)', 'Preview', 'New pictures per second', 'Lost', 'Drawn at', 'Picture quality 0-100 (average / worst 5 %)', 'Points lost: first encode', 'Points lost: second encode', 'Points lost: preview size', 'Quality against full size'];
  const lines = ['# Live test', '', `| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`];
  const notes = [];
  for (const r of results) {
    if (r.failed) {
      lines.push(`| ${r.name} | FAILED: ${r.failed.replace(/\|/g, '/').replace(/\s+/g, ' ')} |${' |'.repeat(head.length - 2)}`);
      continue;
    }
    const drawn = Object.entries(r.drawnSizes).map(([s, share]) => `${s} (${Math.round(share * 100)} %)`).join(', ');
    const full = r.full.measured;
    lines.push(
      `| ${[
        r.name,
        `${r.size} @ ${r.fps}`,
        `${num(r.bitrate.average, 0)} (${num(r.bitrate.lowest, 0)} to ${num(r.bitrate.highest, 0)}), asked ${r.askedKbps}`,
        `${r.preview}, viewer: ${r.view}`,
        `${num(r.stream.newPicturesPerSecond)} of ${wanted(r)}`,
        `${r.stream.lost} of ${r.stream.sent}`,
        drawn,
        `${num(r.arrived.vmaf)} / ${num(r.arrived.vmafLow)}`,
        num(r.cleanSelf - r.first.vmaf),
        num(r.first.vmaf - r.arrived.vmaf),
        full ? num(r.cleanSelf - r.full.preview.vmaf) : `not measured: ${r.full.why}`,
        full ? num(r.full.total.vmaf) : `not measured: ${r.full.why}`,
      ].join(' | ')} |`,
    );
    notes.push(
      `## ${r.name}`,
      '',
      `![clean (left) and arrived (right)](${r.name}/side-by-side.png)`,
      '',
      'Left: the clean picture. Right: what arrived. Same moment, 100 % crop of the most detailed area.',
      '',
      `- Frames sent ${r.stream.sent}, arrived ${r.stream.arrived}, repeated ${r.stream.repeated}, lost ${r.stream.lost}, unreadable ${r.stream.unreadable}. Longest freeze ${num(r.stream.longestFreezeSeconds, 2)} s. The first picture arrived ${num(r.stream.blackAtStartSeconds, 2)} s after the stream began.`,
      `- Scored pictures: ${r.arrived.frames} (${r.matched} of ${r.captured} captured pictures found). SSIM ${num(r.arrived.ssim, 4)}, after the first encode ${num(r.first.ssim, 4)}.`,
      `- Clean picture against itself (the highest score possible here): ${num(r.cleanSelf)}.`,
      `- Colour, arrived minus clean (bt709), mean per plane: Y ${num(r.colour.difference.y, 2)}, U ${num(r.colour.difference.u, 2)}, V ${num(r.colour.difference.v, 2)}. ${r.colour.note}`,
      full ? `- Full size check: ${r.full.clear} of ${r.full.checked} pictures lined up clearly; only those are scored. The captured picture was up to ${r.full.mostRendersBehind} drawn pictures behind the newest.` : `- Full size check not measured: ${r.full.why}`,
      '',
    );
  }
  lines.push('', 'Quality is VMAF (default model). "Points lost" are the steps down from the highest score possible: first encode (the app\'s recording), then second encode (FFmpeg). Preview size is only measured with --full. The picture is scored without the 16 pixel frame-number strip. Bitrate is video only.', '', ...notes);
  return lines.join('\n');
}

export async function writeReport(out, results, info) {
  await writeFile(join(out, 'results.json'), JSON.stringify({ ...info, cases: results }, null, 2));
  await writeFile(join(out, 'report.md'), markdown(results));
}
