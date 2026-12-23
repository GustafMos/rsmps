/** Which parts of a picture are plain or blown-out white, by name: a line a number like "81% blown out" cannot give. PURE. */
import type { GraphDoc } from '../engine/types';

const DEFAULT_COLOR = [0.9, 0.9, 0.95];
const some = (names: string[]): string => `${names.slice(0, 6).join(', ')}${names.length > 6 ? ` and ${names.length - 6} more` : ''}`;

/** `tone` is the picture's own line about white or black (cli/picture.ts). */
export function whiteParts(graph: GraphDoc, tone: string | undefined): string[] {
  const blank: string[] = [];
  const bright: string[] = [];
  for (const m of graph.nodes) {
    if (m.type !== 'material') continue;
    const into = graph.edges.filter((e) => e.to.node === m.id).map((e) => e.to.port);
    const wearers = graph.edges.filter((e) => e.from.node === m.id && e.to.port === 'material').map((e) => e.to.node);
    if (!wearers.length) continue;
    const color = (m.params.baseColor as number[] | undefined) ?? DEFAULT_COLOR;
    const pictured = into.includes('colorMap') || into.includes('baseColor');
    const glows = typeof m.params.emissionStrength === 'number' && m.params.emissionStrength > 1;
    if (!pictured && !glows && m.params.model !== 'glass' && DEFAULT_COLOR.every((v, i) => Math.abs(color[i] - v) < 0.005)) blank.push(...wearers);
    else if (glows || (!pictured && Math.min(...color.slice(0, 3)) >= 0.85)) bright.push(...wearers);
  }
  const lines = blank.length ? [`! ${some(blank)}: the Material has no colour and no picture, so it is plain white`] : [];
  if (tone?.includes('blown out') && bright.length) lines.push(`! The lightest or glowing parts, likely the blown-out ones: ${some(bright)}`);
  return lines;
}
