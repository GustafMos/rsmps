/** The `check_model` tool: measure 3D Modeler recipes (lib/recipe) and draw them, without a browser or a GPU. */
import { checkParts, type CheckInput } from '../engine/lib/recipe/check';
import { encodePng } from '../io/print/png';

export const CHECK_MODEL_DESCRIPTION =
  'Build and measure 3D shapes written as recipes (language: handbook page "recipe"). One line per part: size, min..max, faces, closed, volume, area, faults; errors give line and column. gaps: pairs to report as gap/touching/overlap. preview adds a small PNG. A part goes on a 3D Modeler as params {startShape:"recipe", recipe, rotX:0, rotY:0, objectScale:1}.';

export async function checkModelTool(args: CheckInput): Promise<{ ok: boolean; text: string; png?: Uint8Array }> {
  const r = await checkParts(args);
  return { ok: r.ok, text: r.text, png: r.image ? encodePng(r.image, { opaque: true }) : undefined };
}
