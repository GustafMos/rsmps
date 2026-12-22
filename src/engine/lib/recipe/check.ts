/** Build several recipe parts and report on them in compact text, with an optional picture. Used by the MCP tool and the CLI. */
import type { RasterImage } from '../../../io/print/raster';
import type { EditMesh } from '../mesh-edit';
import { buildRecipe } from './index';
import { between, gapLine, measurePart, partLine } from './measure';
import { PART_COLORS, renderPreview, type PreviewView } from './preview';

export const MAX_PARTS = 16;
export const MAX_GAPS = 32;

export interface CheckInput {
  parts: Record<string, string>;
  gaps?: readonly (readonly string[])[];
  preview?: 'none' | PreviewView;
  size?: number;
}

export interface CheckResult {
  /** False when a part has an error or a gap names a part that is not there. */
  ok: boolean;
  text: string;
  image?: RasterImage;
}

export async function checkParts(input: CheckInput): Promise<CheckResult> {
  const names = Object.keys(input.parts);
  if (!names.length || names.length > MAX_PARTS) return { ok: false, text: `give 1 to ${MAX_PARTS} parts as { name: recipe }` };
  if ((input.gaps?.length ?? 0) > MAX_GAPS) return { ok: false, text: `at most ${MAX_GAPS} gap pairs` };
  const view = input.preview ?? 'none';
  const built = new Map<string, EditMesh>();
  const lines: string[] = [];
  let ok = true;
  for (const name of names) {
    try {
      const { mesh } = await buildRecipe(input.parts[name]);
      const color = view === 'none' ? '' : ` (${PART_COLORS[built.size % PART_COLORS.length].name})`;
      built.set(name, mesh);
      lines.push(partLine(`${name}${color}`, measurePart(mesh)));
    } catch (e) {
      ok = false;
      lines.push(`${name}: error ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  for (const pair of input.gaps ?? []) {
    const [a, b] = pair;
    const x = built.get(a);
    const y = built.get(b);
    if (pair.length === 2 && x && y) lines.push(gapLine(a, b, between(x, y)));
    else {
      ok = false;
      lines.push(`${pair.join('~')}: skipped (${pair.length === 2 ? `no built part "${x ? b : a}"` : 'a gap pair is two part names'})`);
    }
  }
  const image = view !== 'none' && built.size ? renderPreview([...built.values()], view, input.size ?? 256) : undefined;
  return { ok, text: lines.join('\n'), image };
}
