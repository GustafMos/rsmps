import type { AnyNodeDef, ParamDef } from '../../engine/types';
import { visibleParams } from './layout';

/**
 * The settings the inspector lists, for a computer or for a phone.
 *
 * A setting marked `desktopOnly` (3D Scene's Raytraced) is not offered on a phone (layout class `phone` and a coarse pointer: the same test as
 * `Host.canRaytrace`). The `visibleIf` of the OTHER settings is then judged as if every `desktopOnly` setting had its default: a project made on a
 * computer with the tick on still shows Shadows, Shininess and the rest on the phone, because the phone draws the normal picture.
 */
export function visibleParamsFor(def: AnyNodeDef, params: Record<string, unknown>, wiredInputs: ReadonlySet<string> | undefined, phone: boolean): [string, ParamDef][] {
  if (!phone) return visibleParams(def, params, wiredInputs);
  const all = def.params as Record<string, ParamDef>;
  const asDefault: Record<string, unknown> = { ...params };
  for (const [key, p] of Object.entries(all)) if (p.desktopOnly && 'default' in p) asDefault[key] = p.default;
  return visibleParams(def, asDefault, wiredInputs).filter(([, p]) => !p.desktopOnly);
}
