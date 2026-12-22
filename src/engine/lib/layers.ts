/**
 * Extra layers on a picture (ImageValue.layers): helpers. A layer is a pooled texture that travels with the picture; the engine keeps it
 * alive through `texturesOf` (engine.ts) and carries it through nodes that set `layers: 'keep'`.
 */
import type { ImageLayer, ImageValue, LayerName, MaskValue } from '../types';

/** The layers of a value (empty for anything that carries none). */
export function layersOf(value: unknown): Partial<Record<LayerName, ImageLayer>> {
  const l = value && typeof value === 'object' && (value as { kind?: string }).kind === 'image' ? (value as ImageValue).layers : undefined;
  return l ?? {};
}

/** A NEW image with these layers (the key is left out when there are none). Never writes onto `value`. */
export function withLayers<T extends ImageValue | MaskValue>(value: T, layers: Partial<Record<LayerName, ImageLayer>> | undefined): T {
  const { layers: _old, ...rest } = value as T & { layers?: unknown };
  void _old;
  if (!layers || Object.keys(layers).length === 0) return rest as T;
  return { ...rest, layers } as T;
}

/** Same frame geometry: size, unit (when both say) and art-grid cell (an absent cell is 1). */
export function sameGeometry(a: { width: number; height: number; unit?: number; cell?: number }, b: { width: number; height: number; unit?: number; cell?: number }): boolean {
  return a.width === b.width && a.height === b.height && (a.unit === undefined || b.unit === undefined || a.unit === b.unit) && (a.cell ?? 1) === (b.cell ?? 1);
}

/** The four layers a picture can carry (ImageValue.layers), with the words the user sees. */
export const LAYER_CHOICES = [
  { value: 'depth', label: 'Depth' },
  { value: 'normal', label: 'Normals' },
  { value: 'matte', label: 'Matte' },
  { value: 'motion', label: 'Motion' },
] as const;

/** "Depth", "Normals"... for a layer name. */
export const layerLabel = (name: string): string => LAYER_CHOICES.find((c) => c.value === name)?.label ?? name;


/**
 * The depth a node should use: the picture wired into its Depth input when there is one (a wire always wins), otherwise the Depth layer the
 * main picture carries, as a NEW plain picture (same size and unit as `picture`, no layers on it, the layer's own texture), otherwise null.
 * The layer rides the wire that is already plugged into the node's Image input, so using it adds no hidden connection.
 */
export function depthFor(wired: ImageValue | null | undefined, picture: ImageValue | null | undefined): ImageValue | null {
  if (wired) return wired;
  const layer = picture ? layersOf(picture).depth : undefined;
  if (!picture || !layer) return null;
  return { kind: 'image', texture: layer.texture, width: picture.width, height: picture.height, unit: picture.unit };
}
