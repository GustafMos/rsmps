/**
 * Wire families: the one global colour system (owner's decision, December 2026).
 *
 * - A wire's COLOUR says its family (picture, value, motion...). Eight families, one token each in src/ui/tokens.css.
 * - A small MARK inside the socket dot says the exact kind within the family (plain dot, ring, target...).
 * - A node's colour strip is the family of the main thing it makes (its first output), see `nodeFamily`.
 *
 * Pure data: no GPU, no UI imports. Adding a SocketType without a family and a KIND_INFO entry fails to compile.
 * A new kind picks a family and a free mark; a new family needs the owner's OK (docs/UI_RULES.md section 4).
 */
import { CATEGORIES, type AnyNodeDef, type Category, type SocketType } from './types';

export type FamilyId = 'picture' | 'value' | 'motion' | 'sound' | 'space' | 'points' | 'found' | 'recipe' | 'project';

/** Shapes drawn inside a socket dot. First kind of a family is always the plain filled dot. */
export type Mark = 'dot' | 'ring' | 'target' | 'square' | 'diamond' | 'triangle' | 'half' | 'bar';

/** In the order marks are handed out inside a family. */
export const MARKS: readonly Mark[] = ['dot', 'ring', 'target', 'square', 'diamond', 'triangle', 'half', 'bar'];

/** `token` is the CSS custom property (src/ui/tokens.css) that holds the family colour. */
export const WIRE_FAMILIES: Record<FamilyId, { title: string; token: string }> = {
  picture: { title: 'Picture', token: '--fam-picture' },
  value: { title: 'Value', token: '--fam-value' },
  motion: { title: 'Motion and time', token: '--fam-motion' },
  sound: { title: 'Sound', token: '--fam-sound' },
  space: { title: '3D', token: '--fam-space' },
  points: { title: 'Points', token: '--fam-points' },
  found: { title: 'Found things', token: '--fam-found' },
  recipe: { title: 'Recipe', token: '--fam-recipe' },
  project: { title: 'Project', token: '--fam-project' },
};

/** The kinds of each family, in mark order (first = plain dot, second = ring, ...). */
export const FAMILY_KINDS: Record<FamilyId, readonly SocketType[]> = {
  picture: ['image', 'mask', 'page', 'surface', 'room'],
  value: ['number', 'color', 'vector', 'palette', 'curve', 'visitor', 'projects', 'part'],
  motion: ['motion', 'path', 'track', 'blast', 'plane'],
  sound: ['audio', 'midi'],
  space: ['model', 'camera', 'material', 'sky', 'sdf', 'water', 'terrain'],
  points: ['points', 'letters', 'crowd', 'blocks'],
  found: ['regions', 'body', 'face', 'animal', 'ragdoll'],
  recipe: [],
  project: [],
};

/** Typed over SocketType: a new SocketType without a family does not compile. */
export const FAMILY_OF: Record<SocketType, FamilyId> = {
  image: 'picture', mask: 'picture', page: 'picture', surface: 'picture', room: 'picture',
  number: 'value', color: 'value', vector: 'value', palette: 'value', curve: 'value', visitor: 'value', projects: 'value', part: 'value',
  motion: 'motion', path: 'motion', track: 'motion', blast: 'motion', plane: 'motion',
  audio: 'sound', midi: 'sound',
  model: 'space', camera: 'space', material: 'space', sky: 'space', sdf: 'space', water: 'space', terrain: 'space',
  points: 'points', letters: 'points', crowd: 'points', blocks: 'points',
  regions: 'found', body: 'found', face: 'found', animal: 'found', ragdoll: 'found',
};

/** The plain name people see for a kind, and the mark drawn in its socket dot. */
export const KIND_INFO: Record<SocketType, { name: string; mark: Mark }> = {
  image: { name: 'Picture', mark: 'dot' },
  room: { name: 'Room', mark: 'diamond' },
  mask: { name: 'Mask (one channel)', mark: 'ring' },
  surface: { name: 'Surface mask', mark: 'square' },
  number: { name: 'Number', mark: 'dot' },
  color: { name: 'Color', mark: 'ring' },
  vector: { name: 'Position (three numbers)', mark: 'target' },
  palette: { name: 'Color list', mark: 'square' },
  curve: { name: 'Curve', mark: 'diamond' },
  visitor: { name: 'Visitor', mark: 'triangle' },
  projects: { name: 'Projects', mark: 'half' },
  part: { name: 'Part', mark: 'bar' },
  motion: { name: 'Motion', mark: 'dot' },
  path: { name: 'Path', mark: 'ring' },
  audio: { name: 'Sound', mark: 'dot' },
  midi: { name: 'Notes (MIDI)', mark: 'ring' },
  model: { name: '3D model', mark: 'dot' },
  camera: { name: 'Camera', mark: 'ring' },
  material: { name: 'Material', mark: 'target' },
  sky: { name: 'Sky', mark: 'square' },
  sdf: { name: '3D shape (SDF)', mark: 'diamond' },
  water: { name: 'Water', mark: 'triangle' },
  terrain: { name: 'Landscape', mark: 'half' },
  points: { name: 'Points', mark: 'dot' },
  letters: { name: 'Letter effects', mark: 'ring' },
  crowd: { name: 'Crowd', mark: 'target' },
  regions: { name: 'Regions', mark: 'dot' },
  track: { name: 'Race road', mark: 'target' },
  blast: { name: 'Blast', mark: 'square' },
  plane: { name: 'Plane (tracked surface)', mark: 'diamond' },
  body: { name: 'Body poses', mark: 'ring' },
  face: { name: 'Faces', mark: 'target' },
  animal: { name: 'Animal poses', mark: 'square' },
  ragdoll: { name: 'Ragdoll', mark: 'diamond' },
  blocks: { name: 'Block world', mark: 'square' },
  page: { name: 'Web page', mark: 'target' },
};

/** "Mask (one channel) · Picture family": the tooltip of a socket. */
export function kindLabel(type: SocketType): string {
  const info = KIND_INFO[type];
  if (!info) return String(type);
  return `${info.name} · ${WIRE_FAMILIES[FAMILY_OF[type]].title} family`;
}

/**
 * Nodes that deal with the project itself (time, loops, caching, recording) rather than making a picture, sound or shape.
 * They get the Project strip whatever they output. Every id must exist in the registry (tested).
 */
export const PROJECT_NODE_TYPES: ReadonlySet<string> = new Set(['time', 'recorder', 'cache', 'repeat', 'loop', 'loop-sync', 'retime', 'time-offset']);

/**
 * The family a node's colour strip shows: the family of its first output. Nodes with no outputs, nodes in the Output
 * category and the project nodes above are 'project'. (Terrain nodes keep a black strip: the single exception, drawn
 * by the UI from `isTerrainNode`.)
 */
export function nodeFamily(def: Pick<AnyNodeDef, 'id' | 'category' | 'outputs'>): FamilyId {
  if (PROJECT_NODE_TYPES.has(def.id) || def.category === 'output') return 'project';
  const first = Object.values((def.outputs ?? {}) as Record<string, { type: SocketType }>)[0];
  if (!first) return 'project';
  return FAMILY_OF[first.type] ?? 'project';
}

/** Terrain nodes keep their black strip with the sand edge (owner's earlier request). */
export const isTerrainNode = (def: Pick<AnyNodeDef, 'category'>): boolean => def.category === 'terrain';

/** The section id of the Add menu's "Project" section (a view over the nodes whose family is 'project'; no category id is ever changed). */
export const PROJECT_SECTION = 'project' as const;

/**
 * Which section of the Add menu (and which section name anywhere the UI shows one) a node belongs to: "Project" for every node whose
 * strip is the Project family (see `nodeFamily`), else its category. `category` itself never changes: much code tests it.
 */
export function menuSection(def: Pick<AnyNodeDef, 'id' | 'category' | 'outputs'>): { key: Category | typeof PROJECT_SECTION; title: string } {
  if (nodeFamily(def) === 'project') return { key: PROJECT_SECTION, title: WIRE_FAMILIES.project.title };
  return { key: def.category, title: CATEGORIES[def.category]?.title ?? def.category };
}
