import type { TextSpec } from '../engine/types';

/** Break `text` into lines: honours \n and wraps at spaces (or inside a word that is too long) to `maxWidth` (0 = no wrap). */
export function wrapLines(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    if (maxWidth <= 0) {
      out.push(paragraph);
      continue;
    }
    let line = '';
    for (const word of paragraph.split(/(\s+)/)) {
      if (word === '') continue;
      const candidate = line + word;
      if (measure(candidate) <= maxWidth || line === '') {
        line = candidate;
        // A single word wider than the box: split by characters.
        while (measure(line) > maxWidth && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && measure(line.slice(0, cut)) > maxWidth) cut--;
          out.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      } else {
        out.push(line.trimEnd());
        line = word.trimStart();
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

export function cssFont(spec: Pick<TextSpec, 'font' | 'sizePx' | 'weight' | 'italic'>): string {
  return `${spec.italic ? 'italic ' : ''}${Math.round(spec.weight) || 400} ${Math.max(1, spec.sizePx)}px ${spec.font || 'sans-serif'}`;
}

/** `text` drawn white on transparent, straight RGBA, with a margin round it. The one raster of live pages (main thread or page). */
export function rasterText(spec: TextSpec): { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number } | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const spacing = `${spec.spacingPx ?? 0}px`;
  const probe = new OffscreenCanvas(8, 8).getContext('2d')!;
  probe.font = cssFont(spec);
  if (spec.spacingPx) probe.letterSpacing = spacing;
  const measure = (s: string) => probe.measureText(s).width;
  const lines = wrapLines(spec.text, Math.max(0, spec.maxWidthPx), measure);
  const lineHeight = Math.max(1, spec.sizePx * (spec.lineHeight > 0 ? spec.lineHeight : 1.2));
  const pad = Math.ceil(spec.sizePx * 0.15) + 2;
  const textWidth = lines.reduce((w, l) => Math.max(w, measure(l)), 0);
  const width = Math.max(1, Math.ceil(Math.max(spec.maxWidthPx, textWidth) + pad * 2));
  const height = Math.max(1, Math.ceil(lines.length * lineHeight + pad * 2));
  if (width > 4096 || height > 4096) return null;
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  ctx.font = probe.font;
  if (spec.spacingPx) ctx.letterSpacing = spacing;
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = spec.align;
  const x = spec.align === 'left' ? pad : spec.align === 'center' ? width / 2 : width - pad;
  lines.forEach((line, i) => ctx.fillText(line, x, pad + lineHeight * (i + 0.5)));
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
}
