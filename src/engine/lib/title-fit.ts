/** Words that must fit a width and a number of lines: greedy lines at the largest scale that still fits. Pure. */
export function fitLines(words: readonly string[], widths: readonly number[], space: number, avail: number, maxLines: number): { scale: number; lines: string[] } {
  const wrap = (scale: number): string[] | null => {
    const lines: string[] = [];
    let width = 0;
    for (let i = 0; i < words.length; i++) {
      const w = widths[i] * scale;
      if (w > avail) return null;
      if (lines.length && width + space * scale + w <= avail) {
        lines[lines.length - 1] += ` ${words[i]}`;
        width += space * scale + w;
      } else {
        lines.push(words[i]);
        width = w;
      }
    }
    return lines.length <= Math.max(1, maxLines) ? lines : null;
  };
  let scale = 1;
  for (let i = 0; i < 200; i++, scale *= 0.98) {
    const lines = wrap(scale);
    if (lines) return { scale, lines };
  }
  return { scale, lines: [words.join(' ')] };
}
