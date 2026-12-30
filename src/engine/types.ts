import type { ProjectItem } from './lib/project-list';
import type { ParsedModel } from './lib/gen-model';
/**
 * RSMPS engine v2 — the contract.
 *
 * A node is a pure function of (its params, the values on its input sockets,
 * the frame context). It knows nothing else: not the graph, not other nodes,
 * not the UI. Everything a node needs arrives through `ctx`.
 *
 * Read docs/ENGINE.md before adding a node.
 */
import type { AudioKernel, OutlinePathData } from './audio/types';
import type { WaveParams } from './lib/water';

/* ----------------------------------------------------------------------- */
/* Sockets and values                                                       */
/* ----------------------------------------------------------------------- */

/** The projects of a website on one wire (a Project List's `projects`). Pure data: its signature is its content. */
export interface ProjectsValue {
  kind: 'projects';
  items: ProjectItem[];
}

/** Some settings of one node type, on one wire (a part node's `part`, lib/part.ts). Pure data: its signature is its content. */
export interface PartValue {
  kind: 'part';
  /** The node type these settings belong to. */
  of: string;
  /** The part node type that made it (a target that numbers several of one kind tells them apart by it). */
  part: string;
  values: Record<string, unknown>;
}

/** What a visitor of a web page does, on one wire (Page Input's `visitor`). The keys are `VISITOR_NUMBERS` (lib/visitor.ts). */
export interface VisitorValue {
  kind: 'visitor';
  numbers: Record<string, number>;
}

export type SocketType = 'image' | 'mask' | 'palette' | 'number' | 'color' | 'vector' | 'motion' | 'regions' | 'camera' | 'material' | 'sdf' | 'water' | 'blast' | 'audio' | 'midi' | 'body' | 'face' | 'model' | 'terrain' | 'track' | 'blocks' | 'crowd' | 'ragdoll' | 'path' | 'sky' | 'animal' | 'letters' | 'points' | 'curve' | 'plane' | 'page' | 'surface' | 'room' | 'visitor' | 'projects' | 'part';

/** A clickable thing in a picture: which item it is, and its corners (x,y four times, 0..1 of the picture, top left origin). */
export interface Spot {
  item: number;
  label?: string;
  quad: number[];
  /** A tap on it on a live page flies this many sections on, instead of opening anything. */
  go?: number;
  /** A tap on it does not move the page: it only counts (Page Input Taps and Tapped thing). */
  stay?: boolean;
  /** A finger or mouse may take hold of it and pull (Page Input: Hold to grab). */
  hold?: boolean;
  /** While a project is open, only a tap on such a thing counts. */
  only?: boolean;
}

/**
 * A GPU image. RGBA8, sRGB-encoded, PREMULTIPLIED alpha, row 0 = top.
 * `unit` = how many texels one "unit pixel" covers in this image; the kernel
 * uses it to convert `unit: 'px'` params so the same graph looks the same on
 * a 480p and a 4K source (and on a half-resolution playback proxy).
 */
export interface ImageValue {
  kind: 'image';
  texture: GPUTexture;
  width: number;
  height: number;
  unit: number;
  /**
   * Art-grid marker (docs/ENGINE.md rule 28): this image is a crisp (nearest) upscale of an art grid, one art pixel covers
   * `cell` texels (>= 1, may be fractional). Absent or 1 = a normal image. Per-pixel pixel-art nodes work on the grid.
   */
  cell?: number;
  /**
   * Extra pictures that travel with this one (depth, normals, matte, motion). Absent = none, never `{}`. Their textures come from the pool
   * (gpu.alloc / gpu.pass) and are kept alive with the picture. See src/engine/lib/layers.ts.
   */
  layers?: Partial<Record<LayerName, ImageLayer>>;
  /**
   * Things in the picture that can be clicked on a live page, later ones on top. Plain data; travels on like `layers` through
   * nodes that keep the frame, and is dropped by nodes that move pixels.
   */
  spots?: Spot[];
  /** Only on the Projector Camera's hidden `picks` output: what a viewer overlay needs to draw and pick the model on the processor. */
  projector?: ProjectorPicks;
  /** Only on the Mesh Warp 3D's hidden `handles` output: what a viewer overlay needs to draw and drag the cage points. */
  warp3d?: MeshWarp3dHandles;
  /** A depth map that is only the quick guess (Live Depth or AI Depth without their model): a node that shades by it smooths it more. */
  quickGuess?: boolean;
}

/** The cage in use, the rest cage and the camera the picture was drawn with (scene units; point order: layer, row, column, x y z each). */
export interface MeshWarp3dHandles {
  cage: { cols: number; rows: number; layers: number; p: number[] };
  rest: { cols: number; rows: number; layers: number; p: number[] };
  camera: CameraValue;
  /** Frame size the picture was drawn at. */
  width: number;
  height: number;
  mode: 'sheet' | 'model';
}

/** The model's feature edges and vertices in world space, plus the solved camera, for the viewer's Projector overlay. */
export interface ProjectorPicks {
  /** Line list: 6 numbers per edge (ax ay az bx by bz), capped. */
  edges: Float32Array;
  /** Vertices of those edges (xyz each, welded, capped): what a tap snaps to. */
  vertices: Float32Array;
  camera: CameraValue;
  /** Solved from at least 4 points (false: the camera is the default front view). */
  solved: boolean;
  /** RMS error in pixels (0 when not solved) and per usable point, in the order of the `points` param (off points skipped). */
  rms: number;
  errors: number[];
  /** Frame size the errors are measured in. */
  width: number;
  height: number;
}

export type LayerName = 'depth' | 'normal' | 'matte' | 'motion';

/** One extra picture of an ImageValue, with the format it was drawn in. */
export interface ImageLayer {
  texture: GPUTexture;
  format: GPUTextureFormat;
}

/** A coverage mask. Same storage as an image; coverage lives in `.r` (rgb = coverage, a = 1). */
export interface MaskValue {
  kind: 'mask';
  texture: GPUTexture;
  width: number;
  height: number;
  unit: number;
}

/**
 * One stop of a color list: [r, g, b] in 0..1 sRGB, optionally followed by opacity (0..1, default 1) and a picture-stop flag
 * (1 = this stop has a picture socket on the node; set by the "+" on the stop in the inspector). Old saved stops with three numbers are full opacity.
 */
export type PaletteStop = [number, number, number, number?, number?];

/**
 * An ordered list of colours. Typed as [r, g, b] so older code keeps compiling, but a stop may carry opacity and the picture flag as a 4th and 5th
 * number (see PaletteStop); nodes that understand them read `stop[3] ?? 1` and `stop[4]`, every other node ignores the extra numbers.
 */
export interface PaletteValue {
  kind: 'palette';
  colors: [number, number, number][];
}

/** One detected / tracked area of the frame. */
export interface Region {
  /** Stable across frames when a tracker assigned it; otherwise the index within the frame. */
  id: number;
  /** Class or tag, e.g. "blob", "red", "person". */
  label: string;
  /** Confidence 0..1. */
  score: number;
  /** Bounding box in normalised frame coordinates: [x0, y0, x1, y1], (0,0) = top-left. */
  box: [number, number, number, number];
  /**
   * Optional landmarks in normalised frame coordinates. Face Tracker fills five, always in this order:
   * 0 = eye on the image's left, 1 = eye on the image's right, 2 = nose tip, 3 = mouth corner on the image's left,
   * 4 = mouth corner on the image's right. Nodes that move or copy regions must carry them along.
   * Animal Pose fills seventeen (the AP-10K order): 0 left eye, 1 right eye, 2 nose, 3 neck, 4 root of tail, 5 left shoulder,
   * 6 left elbow, 7 left front paw, 8 right shoulder, 9 right elbow, 10 right front paw, 11 left hip, 12 left knee, 13 left back paw,
   * 14 right hip, 15 right knee, 16 right back paw ("left" is the ANIMAL's left). See ANIMAL_POINTS in src/engine/lib/animal-pose.ts.
   * Points are always all there; a point the model is unsure of is still a best guess (see `pointScores`).
   */
  points?: [number, number][];
  /** Optional, one per point of `points` (Animal Pose): how sure the model is of that point, 0..1. Nodes that copy regions may drop it. */
  pointScores?: number[];
  /**
   * Optional outline of the thing inside the box (see src/engine/lib/region-shape.ts): a small bit mask relative to the box. Regions without one are plain boxes.
   * Nodes that copy or move regions must carry it along; it never changes when the box only moves.
   */
  shape?: RegionShape;
}

/** A thing's outline as a small yes/no grid stretched over its box: `w` x `h` cells (at most 64 each), row 0 on top, bit `y * w + x` (least significant bit first) is 1 inside the thing. `key` names these exact bits (cache keys use it, never the bits). */
export interface RegionShape {
  w: number;
  h: number;
  bits: Uint8Array;
  key: string;
}

/** Detected regions of the current frame. Turn them into a mask to drive any maskable effect. */
export interface RegionsValue {
  kind: 'regions';
  items: Region[];
}

/**
 * One person's body pose, as the Body Pose node found it in one frame. 33 points in MediaPipe BlazePose order
 * (0 nose, 11/12 left/right shoulder, 13/14 elbows, 15/16 wrists, 23/24 hips, 25/26 knees, 27/28 ankles, 31/32 foot tips;
 * "left" is the PERSON's left). See BODY_POINTS in src/engine/lib/body-pose.ts.
 */
export interface BodyPerson {
  /**
   * 3D points in metres, centred between the hips. Axes in RSMPS scene convention: +x = right in the picture,
   * +y = up, +z = toward the camera. Length 33.
   */
  world: [number, number, number][];
  /** The same points in the picture, normalised 0..1 (x right, y DOWN, row 0 = top). Length 33. */
  image: [number, number][];
  /** How sure the model is that each point is visible, 0..1. Length 33. */
  visibility: number[];
  /** Overall confidence that this is a person, 0..1. */
  score: number;
  /**
   * Optional. Metres the hips sit above (+) or below (-) their standing height, for a person about 1.83 m tall (the Animation moves set
   * it: a crouch, a kneel, a roll, the dip before a jump). A 3D Character moves its whole body by it, scaled to its own size.
   * Missing = 0, and the Body Pose (camera) node leaves it missing, so a camera person is placed as before.
   */
  hipsLift?: number;
  /**
   * Optional. Metres the hips have moved across the ground from where the person stands, [x, z] in the points' own axes (a kneel
   * lands ahead of the feet, a fall goes sideways). A 3D Character moves its whole body by it. Missing = none.
   */
  hipsShift?: [number, number];
}

/** Body poses found in one frame (empty when nobody is found). */
export interface BodyValue {
  kind: 'body';
  people: BodyPerson[];
}

/**
 * One animal's pose, as the Animal Pose node found it in one frame. 17 points in AP-10K order (0 left eye, 1 right eye, 2 nose, 3 neck,
 * 4 tail root, 5 left shoulder, 6 left elbow, 7 left front paw, 8 right shoulder, 9 right elbow, 10 right front paw, 11 left hip,
 * 12 left knee, 13 left back paw, 14 right hip, 15 right knee, 16 right back paw; "left" is the ANIMAL's left).
 */
export interface AnimalOne {
  /** The points in the picture, normalised 0..1 (x right, y DOWN). Length 17. */
  points: [number, number][];
  /** How sure the finder is of each point, 0..1. Length 17. */
  scores: number[];
  /** The animal's box, normalised: [x0, y0, x1, y1]. */
  box: [number, number, number, number];
  /** Overall confidence that this is an animal, 0..1. */
  score: number;
  /** Picture width / height, so angles can be measured true (the points are normalised on both axes). */
  aspect: number;
}

/** Animal poses found in one frame (empty when no animal is found). */
export interface AnimalValue {
  kind: 'animal';
  animals: AnimalOne[];
}

/**
 * One face as the Face Capture node found it in one frame (face motion capture).
 */
export interface FacePerson {
  /**
   * Expression weights 0..1 under the 52 standard blend shape names used by face trackers and avatar files
   * (eyeBlinkLeft, jawOpen, mouthSmileRight, browInnerUp, ...; see FACE_EXPRESSIONS in src/engine/lib/face-capture.ts).
   * "Left" is the PERSON's left. Missing names = 0.
   */
  expressions: Record<string, number>;
  /**
   * Head turn as a unit quaternion [x, y, z, w] in RSMPS scene axes (+x right in the picture, +y up, +z toward the camera).
   * Identity = looking straight into the camera, upright.
   */
  head: [number, number, number, number];
  /** Where the face is in the picture: box normalised 0..1 (x, y = top-left, y down). */
  box: { x: number; y: number; w: number; h: number };
  /** The face mesh points in the picture, normalised 0..1 (x right, y down). 478 points in the tracker's order (may be empty). */
  points: [number, number][];
  /** Overall confidence, 0..1. */
  score: number;
}

/** Faces found in one frame (empty when no face is found). */
export interface FaceValue {
  kind: 'face';
  faces: FacePerson[];
}

/**
 * One mesh in a 3D Model wire: real triangles, as loaded or built, plus where it stands in the scene.
 * Values are immutable once output: a node that changes vertices (a posed character) outputs a NEW `mesh` object.
 */
export interface ModelPart {
  /** Optional name the source gave this part (a mesh or object name in a file), shown in lists; absent = "Part N". */
  name?: string;
  /**
   * The id path of the node that made the part (`group/node` inside groups). The engine stamps it on the parts of a node's model result that
   * have none, so a node that spreads an input part keeps it. Used to name unnamed parts after their node (lib/model-save.ts `namedParts`).
   */
  from?: string;
  /** Triangles, normals, uvs, colours, materials (and textures) in the model's own space. Never mutate it. */
  mesh: ParsedModel;
  /** Model -> scene transform, column-major 4x4 (16 numbers), in the scene units the 3D nodes share. */
  matrix: number[];
  /** Optional Material wire the part was drawn with (null = the file's own materials). */
  material?: MaterialValue | null;
  /** How the part was shaded by its source node; renderers may honour it. */
  shading?: 'smooth' | 'flat' | 'unlit';
  /** Optional colour multiply (straight sRGB rgba) and mode, matching the source node's Color param. */
  tint?: { mode: 'model' | 'tint' | 'override'; color: [number, number, number, number] };
  /**
   * Optional body info of a posed 3D Character, for nodes that dress or drape it (Cape, Cloth). Everything is in SCENE units, after the
   * part's own `matrix`, for the pose of this frame; set only when the 3D Character's 3D Model output is wanted.
   */
  body?: ModelBody;
  /**
   * A catcher (3D Object "Catch light and shadows"): the part is not drawn itself; the 3D Scene draws only the sun's shadow and fire light
   * falling on it, as a darkening / brightening layer over what is behind the picture. Other nodes treat it as a normal part.
   */
  catcher?: boolean;
  /**
   * A speckle on this part's surface (Group 3D's Speckle): cells `size` scene units wide, fixed in the scene, each a little darker or
   * lighter. Drawn by the 3D Scene's rasteriser only (and not for a lamp's shine or the raytraced picture).
   */
  speckle?: { amount: number; size: number };
  /**
   * One layer of a layered material, drawn over its base part (the same triangles) where the surface mask says so. Set only by
   * lib/surface-mask-parts.ts, for the renderer. `reach` = 4 numbers per vertex, one per distinct term; `terms` say which of them this
   * layer multiplies (`high` = edges or top), `under` = the bottom material, for its Height map.
   */
  over?: { reach: Float32Array; terms: { slot: number; numbers: number[]; high: boolean }[]; heightBlend: number; raise?: number; under: MaterialValue };
  /** A sea (Water Surface's 3D Model): the 3D Scene mirrors in it about its calm level and adds its fine ripples. */
  sea?: SeaDetail;
  /**
   * Optional colour multiply of this one copy (rgb, on top of the file's colours, the tint and a Material), so instanced copies of one mesh
   * can differ (Model Array's Color variety). Absent = 1, 1, 1. The 3D Scene applies it, normal and raytraced.
   */
  vary?: [number, number, number];
  /**
   * Optional variant number. A model that carries several versions of one thing (a Tree with Variants: 5 holds five trees grown from
   * different seeds) numbers its parts: parts with the same number form one whole object. A node that places copies (Scatter on
   * Surface) gives each copy ONE variant, picked at random. No number on any part = the whole model is one object.
   */
  variant?: number;
  /**
   * Optional lighter copies of `mesh` (same look, fewer triangles), ordered from the heavier to the lightest: `lod[0]` is about a third
   * of the triangles, `lod[1]` about a tenth. Same model space, bounds roughly the same, same material and placement. A node that
   * places many copies (Scatter on Terrain) may draw a far-away copy with one of them and then leaves `lod` off its output parts.
   * A node that changes `mesh` itself must not carry `lod` over (it would no longer match).
   */
  lod?: ParsedModel[];
  /**
   * A Liquid 3D's liquid, carried as particles (the part's `mesh` is empty: there are no triangles). The 3D Scene draws it with the liquid
   * renderer, hidden behind models in front of it. `matrix` is its placement (only the move is used). Every other node ignores such a part.
   */
  liquid?: {
    /** Particle centres, x y z interleaved, in the liquid's own space (never mutate). */
    positions: Float32Array;
    /** Particle spacing at rest. */
    spacing: number;
    look: import('./lib/liquid/render').LiquidLook;
    /** Rain's falling drops, drawn as thin lines and not as part of the surface: head x y z, tail x y z for each; `width` in scene units; `look`: brightness and width of each. */
    streaks?: { data: Float32Array; width: number; look?: Float32Array };
    /** Rain's water on the wired things (laid on what the scene drew), drips and splashes. `positions` is then only its pool. */
    wet?: import('./lib/liquid/wet').RainWet;
    /** Box the liquid lives in (model space), for framing a built-in camera. */
    box: { min: [number, number, number]; max: [number, number, number] };
  };
  /**
   * A gas or a fog, drawn INSIDE the 3D Scene (the part's `mesh` has no triangles; its `bounds` is the box it fills, so the built-in camera
   * frames it; `matrix` is the identity: the numbers are already in the scene's space). The 3D Scene marches it with its own camera and
   * sun, over its picture so far and hidden behind nearer models (and it hides what is behind it). Every other node ignores such a part.
   * `gas` = Smoke & Fire 3D / Explosion 3D for this one frame: the field as a pooled picture of tiles (kept and freed with the value, see
   * `texturesOf` in engine.ts). `fog` = Fog 3D: plain numbers (no simulation). Exactly one of the two is set.
   */
  volume?: {
    gas?: {
      /** The field as tiles, one per slice (lib/gas/render.ts `GasAtlas`). */
      atlas: ImageValue;
      cols: number;
      nx: number;
      ny: number;
      nz: number;
      lo: [number, number, number];
      hi: [number, number, number];
      look: import('./lib/gas/render').GasLook;
      sparks?: import('./lib/gas/render').GasSpark[];
      /** Seconds, for the noise. */
      time: number;
      maxSteps: number;
      /** Lights the objects of the scene it is in (default on: only `false` turns it off). */
      lights?: boolean;
    };
    fog?: import('./lib/fog').FogParams;
  };
  /**
   * A 3D Light's lamp, in the part's OWN space: `matrix` moves, turns and scales it, so every node that transforms parts moves lamps too.
   * The part's `mesh` has no triangles and never changes how a scene is framed. The 3D Scene lights its models with it (lib/lights.ts);
   * the lamp itself is not drawn. Every other node ignores such a part.
   */
  light?: {
    kind: 'point' | 'spot' | 'area' | 'sun';
    pos: [number, number, number];
    /** Unit vector the lamp shines along (spot and area). */
    dir: [number, number, number];
    /** Linear rgb, already times the brightness. */
    color: [number, number, number];
    /** No light beyond this distance. */
    reach: number;
    /** Spot: cosines of the half angles where the fade starts and ends. */
    coneCos: [number, number];
    /** Radius of the glowing disc, or half the longer side of an area light: how soft its shadows are. */
    size: number;
    /** Area light: its sides and their unit axes. */
    width: number;
    height: number;
    right: [number, number, number];
    up: [number, number, number];
    shadows: boolean;
  };
  /**
   * The visible body of a lamp (the Light node's "Show lamp"): drawn like any part, but it casts no shadow, takes no part in the traced
   * picture's light and does not change how a scene is framed.
   */
  lampBody?: boolean;
}

/** The shape of a posed character's body (see `ModelPart.body`). "Left" and "right" are the character's own. */
export interface ModelBody {
  /** One capsule (a segment `a` to `b` swollen by `radius`) per bone piece: hips, spine, chest, neck, head, arms, hands, legs, feet. */
  capsules: { a: Vec3; b: Vec3; radius: number }[];
  /** Base of the neck, the shoulder joints and the hips. */
  neck: Vec3;
  leftShoulder: Vec3;
  rightShoulder: Vec3;
  hips: Vec3;
  /** Unit vector: the way the chest faces. */
  front: Vec3;
  /** Neck to the soles of the feet, the same in every pose (a character's size). */
  height: number;
}

/**
 * A Sky wire: a 360 degree picture of light (an equirectangular panorama) that lights and reflects in 3D nodes that take it.
 * `texture` is rgba16float, LINEAR (not sRGB), with a full mip chain (level n is a blurrier copy, used for rough surfaces);
 * u = atan2(x, z) / 2pi + 0.5 and v = 0.5 - asin(y) / pi for a direction (x, y, z) with y up. It is made once per picture
 * and cached (lib/sky.ts), so `key` names the picture, and `strength` / `turn` are plain numbers that never rebuild it.
 */
export interface SkyValue {
  kind: 'sky';
  texture: GPUTexture;
  width: number;
  height: number;
  /** Brightness multiplier (1 = as the picture). */
  strength: number;
  /** Turn of the sky around the vertical axis, radians. */
  turn: number;
  /** Which picture this is (a built-in sky's name, or the identity of the wired picture). */
  key: string;
  /** Second-order spherical harmonics of the picture's light (9 linear rgb triples, strength 1, turn 0): the soft light from all around. Absent = in `light`. */
  sh?: number[];
  /**
   * A sky made of a wired picture: the same light worked out on the GPU, a 10 x 1 rgba32float row (9 harmonics, then the even light of a
   * Material at this strength). `texture` and `light` are pooled ones made for this value then, and the kernel keeps them as long as it.
   */
  light?: GPUTexture;
  /** Number of mip levels of `texture`. */
  mips: number;
}

/** A 3D Model wire: one or more meshes travelling as real 3D (not a picture, not a math Solid). Empty `parts` = nothing. */
export interface ModelValue {
  kind: 'model';
  parts: ModelPart[];
}

/**
 * A closed racing road, for nodes that need to know where it is (Drive, Lap Counter). The centre line is `points.length` points
 * in world x / z, evenly spaced along the road; the last one joins the first. Point 0 is the start line and the road runs from it
 * toward point 1. Pure helpers live in lib/track.ts.
 */
export interface TrackValue {
  kind: 'track';
  /** Centre line [x, z], closed (the last point is NOT repeated). */
  points: [number, number][];
  /** Road width in scene units. */
  width: number;
  /** Total length of the centre line. */
  length: number;
  /** How the road looks (a Draw Track node draws it from this): straight sRGB colors and whether there is a checkered start line. */
  look?: { road: number[]; curbA: number[]; curbB: number[]; line: number[]; startLine: boolean };
  /** Identifies the settings that made this road, so a drawn mesh can be kept between frames. */
  key?: string;
}

/**
 * A block world for 2D dig-and-build games (Voxel World makes it; Platformer collides with it; Draw Blocks draws it). A grid of cells,
 * row 0 at the BOTTOM, `cells[y * w + x]` is a block id (0 = air). Pure helpers live in lib/block-world.ts.
 */
export interface BlocksValue {
  kind: 'blocks';
  w: number;
  h: number;
  cells: Uint8Array;
  /** Per column: the row of the top solid block the world was made with (before any digging). */
  surface: number[];
  /** Per block id: straight sRGB rgba, for the drawing node. */
  colors: number[][];
  /** Identifies this exact picture of the world (the seed and how many changes were made): equal keys mean equal cells. */
  key: string;
}

/**
 * A crowd for top-down survival games: a list of things with a place (Horde's enemies, Auto Attack's hits and shots, Gem Drops' gems).
 * Parallel arrays, all of length `n`. `v` is the thing's own number (enemy health left as a share 0..1, damage of a hit, size of a gem), `k` its kind,
 * `id` stays the same for the same enemy from frame to frame. `key` names this exact list (cheap to compare, see lib/horde.ts).
 */
export interface CrowdValue {
  kind: 'crowd';
  n: number;
  x: number[];
  y: number[];
  v: number[];
  k: number[];
  id: number[];
  key: string;
}

/** The parts of a body a ragdoll can be hit on. "left" and "right" are the CHARACTER's own sides. */
export type RagdollPart =
  | 'head' | 'chest' | 'belly' | 'hips'
  | 'leftShoulder' | 'rightShoulder' | 'leftArm' | 'rightArm' | 'leftHand' | 'rightHand'
  | 'leftLeg' | 'rightLeg' | 'leftKnee' | 'rightKnee' | 'leftFoot' | 'rightFoot';

/**
 * What a Ragdoll node tells a 3D Character: when it goes limp and how it is knocked. A character that has one wired is not
 * influenced at all before `startAt`; from then on a physics ragdoll built from its own bones takes over (lib/ragdoll/).
 */
export interface RagdollValue {
  kind: 'ragdoll';
  /** Project seconds at which the character goes limp (Infinity = not yet / never). Before it the value has no influence. */
  startAt: number;
  /** True when `startAt` was found by the Start now input going above 0 (informational). */
  startNow: boolean;
  /**
   * An optional knock at the start. `dir` is the direction the body part is pushed, in the CHARACTER's own frame:
   * +x = the character's left side, +y = up, +z = the way the character faces. [0, 0, -1] pushes it backward.
   * `strength` is the speed change in scene units per second (6 = a hard shove, 20 = a bullet-like knock).
   */
  hit: null | { part: RagdollPart; dir: [number, number, number]; strength: number };
  /** 0 = joints resist and spring back toward the start pose, 1 = fully limp. */
  floppy: number;
  /** 'feet' = the floor is where the standing character's feet are (or the wired camera's ground); 'custom' = floorHeight; 'off' = none. */
  floor: 'feet' | 'custom' | 'off';
  floorHeight: number;
  /** Scene units per second squared. */
  gravity: number;
  bounce: number;
  friction: number;
}

/** A virtual camera for 3D generator nodes. Each 3D object can take its own camera. */
export interface CameraValue {
  kind: 'camera';
  /** How rays leave the camera. 'panoramic' = full 360° equirectangular; 'cylindrical' = 360° around, straight verticals. */
  projection: 'orthographic' | 'perspective' | 'fisheye' | 'panoramic' | 'cylindrical';
  /** Field of view in degrees (perspective, fisheye; vertical extent for cylindrical). */
  fov: number;
  /** Visible height in scene units for orthographic. */
  orthoSize: number;
  /** Camera position in scene units (objects sit around the origin, roughly unit-sized). */
  position: [number, number, number];
  /** Point the camera looks at. */
  target: [number, number, number];
  /** Roll around the view axis, degrees. */
  roll: number;
  /** Lens shift in normalised frame units (moves the picture without changing perspective). */
  shift: [number, number];
  /**
   * Where the real floor is, as a y in scene units (y up), when the camera knows (World AR Camera: the surface the object was placed
   * on, lift and height included). 3D nodes with Ground shadow put their floor here instead of at the object's lowest point.
   */
  ground?: number;
  /**
   * The lens bend of the real camera, when it is known (Camera Tracker): the SIMPLE_RADIAL term k, with a point at radius r (in units of the
   * focal length, measured from the principal point = the picture centre plus `shift`) landing at r (1 + k r^2) in the footage. Negative =
   * barrel. 3D Scene and the model renderers ignore it (they draw straight); Lens Distortion reads it from its Camera input.
   */
  lensK?: number;
  /**
   * Spots of the room the camera really saw at this moment, x y z each in scene units (Camera Tracker: the solved tracking points in view
   * within 15 frames of now, at most 400, Adjust applied). Freeze into Points fits AI depth to real distances with them. Plain numbers.
   */
  known?: number[];
  /**
   * The light of the room, when the camera knows it (World AR Camera with light estimation). Angles are those of the 3D nodes'
   * Light azimuth / Light height; `ambient` 0..1 is the share of the light that comes from everywhere; `strength` is the brightness of
   * the main light (1 = as bright as the lamp the nodes assume). 3D nodes use it unless their "Light from camera" is off.
   */
  light?: { azimuth: number; elevation: number; ambient: number; strength: number };
  /**
   * Live physics clock, in seconds since the objects were placed or restarted (World AR Camera, while the AR view is open or in a take
   * recorded there). Physics nodes that get this camera follow it instead of the project's loop, so a fall carries on while you walk.
   */
  clock?: number;
}

/**
 * A surface material for the 3D nodes: plain numbers plus optional pictures. Made by the Material node, read by 3D Object,
 * Image to 3D and SDF 3D (docs/ENGINE.md, pending rules). `a`..`f` are packed uniform vectors, see lib/gen-material.ts.
 * Its pictures are the Material node's own inputs; the kernel keeps them alive as long as the material's cache entry lives.
 */
/** The numbers of the physical material (lib/gen-physical.ts). Colours are sRGB 0..1, angles degrees, lengths scene units. */
export interface MaterialPhys {
  ior: number;
  specularLevel: number;
  specularTint: [number, number, number];
  anisotropy: number;
  anisotropyAngle: number;
  transmission: number;
  absorbColor: [number, number, number];
  absorbDepth: number;
  subsurface: number;
  subsurfaceRadius: [number, number, number];
  subsurfaceScale: number;
  coat: number;
  coatRoughness: number;
  coatIor: number;
  coatTint: [number, number, number];
  sheen: number;
  sheenRoughness: number;
  sheenTint: [number, number, number];
  /** Thin film thickness in nanometres, 0 = none. */
  filmThickness: number;
  filmIor: number;
  /** The number settings a picture is wired into (their numbers above are replaced per pixel). */
  wired?: string[];
  /** Where the pictures sit on the surface. Absent: Scene size, Box, grain X, not turned. */
  mapFrame?: 'scene' | 'object';
  mapPlace?: 'box' | 'uv' | 'front' | 'wrap' | 'fit';
  /** Fit to pieces: bricks across and courses up in one copy of the pictures. */
  mapTiles?: [number, number];
  mapGrain?: 'x' | 'y' | 'z' | 'piece';
  /** Degrees. */
  mapTurn?: number;
  /** Set with `maps.relief`: the surface is moved (lib/mesh-displace.ts); 'both' also keeps the shape's own normals and bumps them. */
  reliefMode?: 'displace' | 'both';
  /** The steepest the moved surface runs, in degrees. Absent: 56. */
  reliefSlope?: number;
  /** Radius by which the hard convex edges of the moved surface are worn round, scene units. Absent: 0. */
  edgeRound?: number;
  /** The relief changes with time: the displaced mesh is made coarser in the viewer. */
  reliefMoves?: boolean;
}

/** One rule of a surface mask: which places of a model it marks (white), worked out from the model's own shape. Lengths are scene units. */
export interface SurfaceMaskTerm {
  /** edges: outer edges and corners. corners: inner ones, where dirt collects. top: faces looking up. low: near the model's lowest point. under: sheltered, below something that sticks out. picture: where `picture` is white. */
  where: 'edges' | 'corners' | 'top' | 'low' | 'under' | 'picture';
  /** How far it reaches from the edge, the ground or the ledge. Not used by top and picture. */
  width: number;
  /** 0..1: how much of the reach is covered. 0 = nothing. */
  strength: number;
  /** 0..1: how ragged the border is. */
  breakup: number;
  /** Size of the raggedness, scene units. */
  breakupSize: number;
  /** 0..1: how far the raggedness is drawn out up and down, as runs of water are. */
  streaks: number;
  /** 0..1: how soft the border is. */
  softness: number;
  seed: number;
  invert: boolean;
  /** What top, low and under call up: the model's own top (turns with it) or the scene's. */
  up: 'model' | 'world';
  /** corners and under only: the other still solid parts of the same scene count too (lib/surface-near.ts). Absent: off. */
  near?: boolean;
  /** where = picture only: laid on by the model's UVs, or from the front over the model's bounds when it has none. */
  picture?: ImageValue;
}

/**
 * A surface mask (Wear Mask): not a picture but the rules for one. Whoever receives it works it out on the model at hand (lib/surface-mask.ts),
 * so one mask fits every model its material is put on. The terms are multiplied.
 */
export interface SurfaceMaskValue {
  kind: 'surfaceMask';
  terms: SurfaceMaskTerm[];
}

/** A second material over the first, where its surface mask is white. */
export interface MaterialLayer {
  material: MaterialValue;
  mask: SurfaceMaskValue;
  /** 0..1: how much the Height map of the material underneath shapes the border (edges and top: its high places first; the others: its low places first). */
  heightBlend: number;
  /** Scene units: above 0 the layer lies on top with a thick edge, below 0 it lies deeper (chipped paint). Absent or 0: flat. Only the shading shows it. */
  raise?: number;
}

export interface MaterialValue {
  kind: 'material';
  /**
   * The id path of the node that made the material (`group/node` inside groups), stamped by the engine as `ModelPart.from` is. Used to name
   * the material in a saved 3D file (lib/model-save.ts `materialNamer`).
   */
  from?: string;
  /**
   * More materials laid over this one by surface masks, bottom to top (Mix Material with a surface mask). They never have layers of
   * their own. Whoever cannot draw them shows this material alone. Drawn by lib/model-render.ts through lib/surface-mask-parts.ts.
   */
  layers?: MaterialLayer[];
  /** Shading model: physical, lambert (matte, clay), soft (food, skin, wax), pbr (plastic, metal), glass, toon, emissive, hologram, matcap, wire. */
  model: 'physical' | 'lambert' | 'soft' | 'pbr' | 'glass' | 'toon' | 'emissive' | 'hologram' | 'matcap' | 'wire';
  /** The physical model's numbers; base, `a` = [roughness, metallic, specular level, opacity], emission and maps are shared with the others. */
  phys?: MaterialPhys;
  /** Set only by withPictureColor(null, picture): no Material was wired, the part just carries a picture. 3D Scene draws it with its plain shading and the picture as texture. */
  pictureOnly?: true;
  /** Glass that hides what stands behind it in the 3D Scene's normal picture (the Material's See-through is off: projects from before it). */
  solidGlass?: true;
  /** Structure flags that select the generated shader. */
  flags: { clay: boolean; triplanar: boolean; emission: boolean; rim: boolean; sky: boolean; envAmbient: boolean; mirrors?: boolean };
  base: [number, number, number];
  a: [number, number, number, number];
  b: [number, number, number, number];
  c: [number, number, number, number];
  d: [number, number, number, number];
  e: [number, number, number, number];
  f: [number, number, number, number];
  skyTop: [number, number, number];
  skyHorizon: [number, number, number];
  skyBottom: [number, number, number];
  /** `packA/B/C`: the Physical material's painted number settings (lib/mat-bake.ts); only present where something is wired. `height`: its Height map, read only by Mix Material. `relief`: how far the surface moves (r, scene units), only when Height does says so. */
  maps: { colorMap: ImageValue | null; normalMap: ImageValue | null; roughnessMap: ImageValue | null; emissionMap: ImageValue | null; matcap: ImageValue | null; environment: ImageValue | null; background: ImageValue | null; packA?: ImageValue | null; packB?: ImageValue | null; packC?: ImageValue | null; height?: ImageValue | null; relief?: ImageValue | null };
}

/** Straight (non-premultiplied) sRGB colour, 0..1. */
export type ColorValue = [number, number, number, number];

/** Ripples too small for a sea's mesh, drawn as normals (lib/model-render.ts). */
export interface SeaDetail {
  /** 0..1 how rough the surface is with them. */
  ripples: number;
  /** Length of the longest ripple, scene units. */
  size: number;
  /** Direction they travel, degrees, as the waves'. */
  windDeg: number;
  /** Loop phase 0..1 (or seconds when the waves run per second) and whole cycles of the longest ripple in it. */
  phase: number;
  cycles: number;
  /** The speed is per second: `phase` counts seconds and `cycles` need not be whole. */
  free?: boolean;
}

/**
 * Three numbers on one wire: [x, y, z]. A plain bundle of numbers with no unit of its own (a position, a rotation in degrees, a
 * scale...): the socket it arrives at gives it meaning. 2D uses read x and y. See "Vector sockets" in docs/ENGINE.md.
 */
export type VectorValue = [number, number, number];

/** A rigid motion: where an object is and how it is turned (degrees, the Euler convention of the 3D nodes), optionally its size factor. */
export interface MotionValue {
  kind: 'motion';
  pos: [number, number, number];
  rot: [number, number, number];
  scale?: number;
  /**
   * The camera a Physics node received on its Camera input, passed on unchanged. A node driven by this motion that has a Camera input of
   * its own which is not wired renders with it, as if the camera were wired into it (the World AR camera's real floor and light included).
   */
  camera?: CameraValue;
  /**
   * The water a Physics node received on its Water input, passed on unchanged: a node driven by this motion that has an (unwired) Water input
   * draws itself in that water (the part under the surface tinted, a foam line, splash rings). Only a wire brings the water to an object.
   */
  water?: WaterValue;
  /** Set on a body that fell into the water: seconds since it first touched the surface (null before) and how hard it hit (0..1), where it hit (x, z). */
  splash?: WaterSplash;
  /** How fast it moves, scene units per second (x, up, z). Set by movers that know it (Walker); read by Locomotion to pick idle/walk/run. */
  vel?: [number, number, number];
  /** How far it has travelled since the start, scene units. Set by movers that know it (Follow Path); read by Action Sequence for the steps. */
  dist?: number;
  /** false while it is in the air (jumping or falling); undefined = unknown (treated as on the ground). */
  grounded?: boolean;
}

/** A splash: when a body first touched the water, how hard, and where. */
export interface WaterSplash {
  /** Seconds since the first touch; null = not touched yet (or it started in the water). */
  t: number | null;
  /** 0..1 from the entry speed. */
  strength: number;
  /** Where the body first touched the surface (scene x, z). */
  at: [number, number];
  /** The body sinks (leaves a trail of bubbles). */
  sinks?: boolean;
}

/**
 * Where a flat surface is now (Planar Track). Pure data, no texture. `h` (row-major 3x3) sends a point of the REFERENCE frame to
 * where it is in this frame; points are 0..1 of the picture, y down.
 */
export interface PlaneValue {
  kind: 'plane';
  h: [number, number, number, number, number, number, number, number, number];
  /** Top-left, top-right, bottom-right, bottom-left of the surface on the reference frame, and in this frame. */
  refCorners: [number, number][];
  corners: [number, number][];
  /** 0..1; 0 = lost (the last good shape is held). */
  confidence: number;
  /** The frame the corners were placed on. */
  refFrame: number;
  /** Names this exact plane (cache keys). */
  key: string;
}

/** An explosion as pure data (made by Explosion 3D, read by Physics): where, when and how hard it pushes. It does not change with time. */
export interface BlastValue {
  kind: 'blast';
  center: [number, number, number];
  /** project seconds */
  at: number;
  /** scene units */
  radius: number;
  /** units/s given to a body at the centre */
  speed: number;
}

/**
 * A water surface as pure data (made by Water Surface, read by Physics and by the 3D nodes it drives): the level, the wave table inputs
 * (`lib/water.ts` reproduces the same height anywhere at any phase), the pool bounds and the colors that tint things under the surface.
 */
export interface WaterValue {
  kind: 'water';
  /** Height of the calm surface (scene y). */
  level: number;
  waves: WaveParams;
  /** Loop phase (0..1) the surface was drawn at (0 when it does not move). */
  phase: number;
  /** Distance from the level down to the bottom. */
  depth: number;
  /** false = a square pool of `half` (half-width) around `center` [x, z]. */
  endless: boolean;
  half: number;
  center: [number, number];
  deep: [number, number, number];
  shallow: [number, number, number];
  clarity: number;
  foam: number;
  foamColor: [number, number, number];
  /** Only on the copy a body's Motion wire hands to an object: that body's splash. */
  splash?: WaterSplash;
}

/**
 * A signed-distance scene as pure data (docs/ENGINE.md, "SDF scenes"): a tree of shapes, combines, moves and modifiers whose numbers are
 * already resolved for the current frame. Made by SDF Shape / Combine / Move / Modify, rendered by SDF Scene. Ids are FLAT PATHS of the node
 * that produced each tree node (`scene/shape`, `outer/inner/shape`), so a picked surface point can be mapped back to a node.
 * The only non-data part is an optional picture (for Extruded picture shapes): the kernel keeps it alive like a material's pictures.
 * Helpers: lib/sdf-scene.ts.
 */
export type SdfShapeKind = 'sphere' | 'box' | 'rbox' | 'torus' | 'capsule' | 'cylinder' | 'cone' | 'plane' | 'octa' | 'pyramid' | 'image2d' | 'cloud';
export type SdfModKind = 'mirror' | 'repeat' | 'round' | 'shell' | 'twist' | 'bend' | 'displace';
export type Vec3 = [number, number, number];
export interface SdfShapeNode {
  t: 'shape';
  id: string;
  shape: SdfShapeKind;
  /** Position, scene units. */
  pos: Vec3;
  /** Rotation about x, y, z in degrees (Rz * Ry * Rx, as 3D Object). */
  rot: Vec3;
  /** Half sizes, `lib/sdf-prims.ts` (a = radius or half width, b = half height or tube radius, c = half depth). */
  size: Vec3;
  /** Uniform scale about the shape's own position. */
  scale: number;
  /** Straight sRGB 0..1. */
  color: Vec3;
  /** Only for `cloud`: the baked distance grid (lib/sdf-grid.ts). `size` is then [cell, n, 0]. */
  grid?: SdfGrid;
}
/**
 * A baked distance field on a cube of `n` x `n` x `n` cells, centred on the shape's own position (the "Metaballs" shape, `cloud`).
 * Cell (x, y, z) is at ((x - (n-1)/2) * cell, ...) in the shape's own frame; `d` = signed distance in scene units (negative inside),
 * `rgb` = the colour there (3 floats a cell). Both are x-fastest. Pure data: the scene renderer uploads it as one picture of tiles.
 */
export interface SdfGrid {
  n: number;
  cell: number;
  d: Float32Array;
  rgb: Float32Array;
}
export interface SdfCombineNode {
  t: 'combine';
  id: string;
  op: 'union' | 'subtract' | 'intersect';
  /** Blend radius, 0 = hard. Subtract removes every later child from the first. */
  smooth: number;
  children: SdfNode[];
}
export interface SdfMoveNode {
  t: 'move';
  /** Scale along the node's own X / Y / Z on top of `scale` (absent = 1). Not distance preserving, so distances are multiplied by the smallest. */
  stretch?: Vec3;
  id: string;
  pos: Vec3;
  rot: Vec3;
  scale: number;
  /** Row-major 3 x 3 rotation that replaces `rot` when present (a spinning scene). */
  matrix?: number[];
  child: SdfNode;
}
export interface SdfModNode {
  t: 'mod';
  id: string;
  mod: SdfModKind;
  /** mirror: which axes. */
  axes: [boolean, boolean, boolean];
  /** twist / bend: the axis (0 x, 1 y, 2 z). */
  axis: 0 | 1 | 2;
  /** Eight numbers; meaning per kind in lib/sdf-scene.ts (`MOD_NUMBERS`). */
  v: number[];
  child: SdfNode;
}
export type SdfNode = SdfShapeNode | SdfCombineNode | SdfMoveNode | SdfModNode;
export interface SdfValue {
  kind: 'sdf';
  /** null = an empty scene. */
  root: SdfNode | null;
  /** The picture Extruded picture shapes use (one per scene). */
  picture?: ImageValue | null;
}

/**
 * A landscape as a height map (made by the Terrain nodes: Mountains, Hills, Erosion, ...; drawn in 3D by Terrain 3D). Pure data on one wire:
 * a square GPU texture whose texels are evenly spaced over one square tile of land.
 *  - `texture`: rgba16float, `size` x `size`. `.r` = height: 0 = the lowest ground a generator makes, 1 = its tallest peak at default
 *    settings (values may go somewhat below 0 or above 1 after combining). `.g`, `.b`, `.a` are not used yet: write 0, ignore on read.
 *  - Row 0 is the FAR edge of the tile (north, away from a default camera), column 0 the left (west) edge, like a top-down picture.
 *  - The tile has no size in scene units of its own: Terrain 3D decides how wide and how tall it is drawn. Generators place their features
 *    in tile coordinates (0..1), so a terrain looks the same at every resolution; nodes with two terrains resample to the first one's size.
 *  - HEIGHT PRECISION: the height is stored split over two channels so the texture holds about 22 bits: `.r` = the height rounded to half
 *    float, `.g` = the remainder (h - r). The full height is `r + g` (WGSL: `th(sample)`; write with `tsplit(h)`; both in lib/terrain.ts).
 *    Readers that only use `.r` still work (half precision). `.b` and `.a` stay 0.
 *  - REGION: the land is a field over endless WORLD coordinates (1 unit = one default tile); the texture is a view of one square window of it
 *    (`region`, default {0,0,1}). Generators evaluate world coordinates, so Move X = 1 gives the neighbouring chunk and the two meet exactly.
 *  - `remake` makes the same land over ANY window at ANY resolution (see its doc).
 * Helpers (resampling, the shaded preview, noise): lib/terrain.ts.
 */
export interface TerrainValue {
  kind: 'terrain';
  texture: GPUTexture;
  /** Texels per side (width = height). */
  size: number;
  /** The window of the world this texture shows. Absent = {x: 0, y: 0, extent: 1}. */
  region?: TerrainRegion;
  /**
   * Makes the same land over another window at another resolution, by re-running this node's own GPU passes on its inputs' `remake`.
   * Texel i of the result sits at world x + (i + 0.5) / size * extent (row 0 = y = the far edge). It captures only the long-lived gpu
   * handle (never the render ctx), the node's params and the inputs' values. OWNERSHIP: the result is a new texture acquired from the
   * gpu pool in the CALLER's current temp scope; the caller frees it with `gpu.recycle({ texture })` as soon as it is done (or wraps the
   * work in `gpu.scoped()` and retains what it keeps). Never recycled by this node. Absent on terrains from nodes that cannot
   * re-make themselves: callers then resample `texture` (lib/terrain.ts `remakeTerrain` does this).
   */
  remake?: (region: TerrainRegion, size: number) => TerrainValue;
  /** Set only by Terrain 3D's Land output: where (and how tall) it draws exactly these heights, so a Walker can stand on what is drawn. */
  place?: { width: number; height: number; moveX: number; moveY: number; moveZ: number };
}

/** A square window of the world, in world units (1 = one default tile). x runs right, y toward the viewer; row 0 of a texture is the far edge (y). */
export interface TerrainRegion {
  x: number;
  y: number;
  extent: number;
}

/** Audio and MIDI values live in the stream domain; see src/engine/audio/types.ts. */
export interface AudioValue {
  kind: 'audio';
  node: unknown;
}
export interface MidiValue {
  kind: 'midi';
  bus: unknown;
}

/**
 * A curve in space: what Draw Path makes and the 3D path nodes follow. `pts` are dense samples EVENLY SPACED BY ARC LENGTH, in scene units
 * (so t 0..1 by distance is a plain index lookup: see lib/path.ts). A path drawn on the picture lies on the ground, 4 units across:
 * x = (u - 0.5) * 4, y = 0, z = (v - 0.5) * 4 (u right, v down, both 0..1). See docs/ENGINE.md "Path wire".
 */
export interface PathValue {
  kind: 'path';
  /** Dense samples, evenly spaced by arc length, scene units. A closed path does not repeat its first sample at the end. */
  pts: Vec3[];
  closed: boolean;
  /** Total length in scene units (a closed path includes the way back to the first sample). */
  length: number;
  /** The same samples in picture coordinates 0..1 (x right, y down). Present when the path was drawn on the picture. */
  frame?: [number, number][];
  /** Identity for caches, when the producer has one. */
  key?: string;
}

/** One letter effect, as the effect nodes hand it to the Text node (plain numbers; the time is already in it). See lib/letters.ts. */
export type LetterEffect =
  | { type: 'write-on'; mode: 'progress' | 'speed'; progress: number; speed: number; seconds: number; delay: number; by: 'letter' | 'word'; soft: number; cursor: boolean }
  | { type: 'offset'; vary: 'same' | 'random' | 'wave'; x: number; y: number; rotate: number; scale: number; seed: number; rate: number; waveLength: number; seconds: number }
  | { type: 'colors'; by: 'letter' | 'word' | 'line'; mode: 'cycle' | 'gradient' | 'random'; colors: [number, number, number][]; seed: number; speed: number; seconds: number };

/** The Letter effects wire: the effects chained so far, in order. The Text node applies them to each letter. */
export interface LettersValue {
  kind: 'letters';
  effects: LetterEffect[];
}

/**
 * One named value carried by every point of a Points wire: `size` numbers per point, interleaved (`data.length = count * size`).
 * Never mutate `data` once output: a node that changes a value makes a new array (copy, then write).
 */
export interface PointAttr {
  size: 1 | 2 | 3 | 4;
  data: Float32Array;
}

/**
 * A Points wire: a list of points, each carrying named values ("attributes"), the shared layer underneath 3D models, paths, terrains
 * and pictures (see docs/ENGINE.md "Points wire" and lib/points.ts). Positions are in SCENE units, the same space as the 3D Model wire
 * (y up). A picture turned into points stands upright facing the default camera: 4 units wide, centred on the origin, z = 0.
 *
 * Built-in attribute names (all optional except positions): `Cd` colour, straight sRGB rgba 0..1 (size 4); `size` point size in scene
 * units (1); `N` normal (3); `uv` (2); `id` stable number per point (1); `age` (1). Any other name is a custom value the user made.
 * Values are immutable once output.
 */
export interface PointsValue {
  kind: 'points';
  count: number;
  /** Positions, x y z interleaved, scene units. Length = count * 3. */
  P: Float32Array;
  /** Named values per point (see above). */
  attrs: Record<string, PointAttr>;
  /**
   * Optional faces joining the points, as triangles (3 point indices each). Present when the points came from a mesh or a terrain, so
   * turning them back (From Points, or a points wire into a 3D Model input) rebuilds the same surface with the moved points.
   * A node that deletes or adds points must drop or remap it.
   */
  tris?: Uint32Array;
  /**
   * Optional: what the points were made from, so they can be turned back into the same kind of thing. For a model, `ranges[i]` is the
   * [first point, point count] of `model.parts[i]` (positions already in scene space, i.e. after each part's matrix).
   */
  from?:
    | { kind: 'model'; model: ModelValue; ranges: [number, number][] }
    | { kind: 'picture'; width: number; height: number; step: number }
    | { kind: 'mask'; width: number; height: number; step: number }
    | { kind: 'path'; closed: boolean }
    | { kind: 'palette'; palette: PaletteValue }
    | { kind: 'regions'; regions: RegionsValue }
    | { kind: 'body'; body: BodyValue }
    | { kind: 'face'; face: FaceValue }
    | { kind: 'animal'; animal: AnimalValue }
    | { kind: 'terrain'; cols: number; rows: number; /** texels per side of the source land */ size?: number; /** where the land sat, so it turns back to the same place */ place?: { width: number; height: number; moveX: number; moveY: number; moveZ: number } };
  /** Identity for caches (GPU buffers of Draw Points, conversions), when the producer has one. */
  key?: string;
  /**
   * Optional: the points on the graphics card, as pooled textures, so a simulation's millions of points are drawn without a copy back.
   * Point i is texel i, row by row, `width` texels a row. `pos` (rgba32float) = x y z size; `col` (rgba32float) = straight sRGB rgba;
   * `vel` (rgba32float, optional) = velocity xyz + age in seconds. The kernel keeps them alive and recycles them like pictures.
   * When `gpu` is set, `P` and `attrs` may be EMPTY (length 0; `count` is still right) until a node that needs the numbers on the
   * processor calls `pointsOnCpu(ctx.gpu, value)` from lib/points-gpu.ts, which reads them back once and returns a full value.
   */
  gpu?: {
    width: number;
    pos: GPUTexture;
    col: GPUTexture;
    vel?: GPUTexture;
    /** Every other value per point (N, uv, id, a pick...), 4 floats a texture: `offset` counts floats over `tex`; a value never crosses two textures. */
    extra?: { layout: { name: string; size: 1 | 2 | 3 | 4; offset: number }[]; tex: GPUTexture[] };
    /** Values the textures hold only as filler (white colour, default size, zero velocity / age): the points never carried them. */
    made?: string[];
    /** A node whose result the processor path used to make: it is framed by its box, and filler values stay absent when read back. */
    cpuLike?: boolean;
  };
  /** Optional: set on a Screen Wall's Touches output only. What Screen Touch needs beyond the points (see engine/lib/wall-touches.ts). */
  touch?: WallTouches;
}

/** One reading of a Screen Wall room's fingers, all in WALL space (0..1 of the wall picture, y down). */
export interface WallTouches {
  /** 'none': no room; 'export': an export or headless run; 'closed': the room is not open here; 'live': fingers are being read. */
  state: 'none' | 'export' | 'closed' | 'live';
  /** The wall picture's pixels and how the picture lies on it. */
  pw: number;
  ph: number;
  fit: 'fill' | 'stretch';
  /** Fingers down, oldest first; `age` in seconds. */
  fingers: { x: number; y: number; id: number; screen: number; age: number }[];
  /** The newest finger (or where the last one was), and 1 for a moment after a tap. */
  x: number;
  y: number;
  tap: number;
}

/** What a Page node sends down its wire. It holds nothing: the site is read from the graph itself (io/site/model.ts), following wires. */
export interface PageValue {
  kind: 'page';
}

/** What a Room Set sends down its wire: one room as plain data (settings and asset ids), never anything on the graphics card. */
export interface RoomValue {
  kind: 'room';
  /** Stable: equal rooms have equal keys, so their geometry is made once. */
  key: string;
  data: import('./lib/rooms/data').RoomData;
}

export interface SocketValueMap {
  image: ImageValue;
  mask: MaskValue;
  palette: PaletteValue;
  number: number;
  color: ColorValue;
  vector: VectorValue;
  motion: MotionValue;
  visitor: VisitorValue;
  projects: ProjectsValue;
  part: PartValue;
  audio: AudioValue;
  regions: RegionsValue;
  camera: CameraValue;
  material: MaterialValue;
  sdf: SdfValue;
  water: WaterValue;
  blast: BlastValue;
  plane: PlaneValue;
  midi: MidiValue;
  body: BodyValue;
  terrain: TerrainValue;
  face: FaceValue;
  model: ModelValue;
  track: TrackValue;
  blocks: BlocksValue;
  crowd: CrowdValue;
  ragdoll: RagdollValue;
  path: PathValue;
  sky: SkyValue;
  animal: AnimalValue;
  letters: LettersValue;
  points: PointsValue;
  curve: CurveWireValue;
  page: PageValue;
  surface: SurfaceMaskValue;
  room: RoomValue;
}
export type Value = SocketValueMap[SocketType];

/* ----------------------------------------------------------------------- */
/* Node definition                                                          */
/* ----------------------------------------------------------------------- */

export interface InputDef {
  type: SocketType;
  label?: string;
  /** If true and nothing (or null) arrives, the kernel skips the node: `render` never sees null here. */
  required?: boolean;
  /** Accept several wires; the value is an array in wire order. */
  multi?: boolean;
  /**
   * For a `multi` picture input that is a layer stack: show the wires like a layer panel, the LAST wire (drawn on top) first
   * and the first wire (the bottom) last, with "Top" / "Bottom" labels. Presentation only: the wire order stays as it is.
   */
  order?: 'top-first';
  /** What the first wire does, shown after its row label: "Bottom · note" with `order: 'top-first'`, else "1 · note". E.g. "sets size". */
  firstNote?: string;
  /**
   * With `multi`: the first wire decides the frame. The wires after it are evaluated as if the project frame were the first picture's size,
   * so a color or a generator with nothing wired into its Size is made that big (Stack Layers: a color on top of a portrait picture covers
   * the portrait). Only what is wired into this input sees it; nothing else changes.
   */
  sizedByFirst?: boolean;
  /** With `sizedByFirst`: while this input is wired, ITS picture decides the frame instead, for every wire, the first one too. */
  sizedBy?: string;
  /**
   * With `multi`: a wire that carries nothing keeps its place as `null` in the array, so entry i is always wire i. For a node that stores
   * settings per wire (Stack Layers). Its `render` must skip the nulls.
   */
  keepGaps?: true;
  /** Text of the drop row of a `multi` input, instead of the default ('+ add on top' / '+ drop wire here'). E.g. '+ add shape'. */
  addLabel?: string;
  /**
   * Do not evaluate this input automatically: `ctx.in` holds null and the node fetches it with `ctx.pull`.
   * Use it for analysis that should run ONCE on a fixed frame (e.g. extracting a palette from the first frame of a
   * video): the node is then not re-rendered when the input changes from frame to frame, only when the upstream
   * nodes are edited. `required` on a lazy input means "must be wired".
   */
  lazy?: boolean;
  /**
   * With `multi` and `lazy`: the node takes EVERY batch item of each wired chain itself (`pull(input, { wire, item })`, `itemsOn`), so
   * files that only feed such inputs do not make the graph run once per file (`batchCount`). Match Cut's Pictures.
   */
  gathersItems?: true;
  /**
   * For a node with `usesPrevious` and `previousKey`: a wire here only changes how the kept picture is shown; it is left out of the chain of
   * previous frames. Wiring, changing or removing it then keeps the history (Sweep 360's camera). It stays part of the cache key.
   */
  notInHistory?: true;
  /**
   * A tracker's picture input. While its live source is held back (`ctx.holdLive`), `ctx.in` holds the held picture (what is shown: draw
   * the outputs from it) and `ctx.newest(input)` the newest one (look for things in it). The same picture while nothing is held.
   */
  freshLive?: true;
  /**
   * With `lazy`: a live source upstream (webcam, screen...) is stamped with a new tick on every frame so its picture is never served from
   * the cache. That makes a lazy input's identity change every frame and the node re-render. `freezeLive` leaves the tick out of the identity: the
   * node renders again only when something is edited (Palette: extract once, not 30 times a second). The pull still returns the live picture of that moment.
   */
  freezeLive?: boolean | ((params: Record<string, unknown>) => boolean);
  /**
   * The node's early part (its `slot` outputs) may not read this input: in that part `ctx.in` holds null for it and `ctx.pull` on it throws.
   * Only the main part sees it. Wiring one of the node's own slot outputs (through other nodes) back into it is legal. See `OutputDef.slot`.
   */
  afterSlot?: true;
  /** Show the socket only while this returns true (or while a wire is on it). Presentation only: hidden sockets still work. */
  visibleIf?: (params: Record<string, unknown>) => boolean;
  /**
   * This socket is the dot on a row of the named palette param (`stopSockets`), not a row of its own: the node face draws it on that stop's row.
   * See src/engine/lib/stop-pictures.ts.
   */
  stopOf?: string;
}

export interface OutputDef {
  type: SocketType;
  label?: string;
  /** Show the socket only while this returns true (or while a wire leaves it). Presentation only: hidden outputs are still computed when wired. */
  visibleIf?: (params: Record<string, unknown>) => boolean;
  /**
   * A DELAYED output: what a wire leaving it carries is the node's value from the PREVIOUS frame (frame - 1; nothing at frame 0 or after a
   * cold start). Such a wire is no dependency of the current frame, so a loop of wires that passes through one is legal (the editor accepts it,
   * the engine does not report a cycle). Loops without one stay refused. Use it for outputs whose picture is the node's own result, e.g.
   * Feedback's "Last result". The engine evaluates the node at frame - 1 for those wires (cached as usual); a preview that finds nothing
   * cached steps from at most 3 frames back, an export ('final') goes back as far as needed, so it stays exact and order-independent.
   */
  delayed?: boolean;
  /**
   * A SLOT output: part of the node's "early part". The engine evaluates the slot outputs as a unit of their own (`ctx.part === 'slot'`) that
   * may not read the node's `afterSlot` inputs, so a wire that leaves a slot output and re-enters the same node through an `afterSlot` input
   * is a legal loop (the editor accepts it, the engine reports no cycle). A slot output must be a function of the node's other inputs and of
   * time only (never of lastState / keepState / previous). In the early part `render` returns only slot outputs; in the main part only the
   * others. Cannot be combined with `delayed`. A node with slot outputs needs at least one `afterSlot` input and vice versa. See docs/ENGINE.md, "Slot outputs".
   */
  slot?: true;
}

/**
 * Units for number params. They drive both the inspector label and kernel conversion.
 *  - 'px'    lengths. Authored in unit pixels; `render` receives them ALREADY in texels
 *            of the node's reference image. Never scale them yourself.
 *  - 'norm'  0..1 fraction of the image (positions, sizes).
 *  - 'deg', '%', 's', 'hz', 'db', 'st' (semitones)  display only.
 *  - 'cycles' whole repetitions per loop, or (the user's choice) repetitions per second. Read it through `rateClock` (lib/rate-clock.ts).
 */
export type ParamUnit = 'px' | 'norm' | 'deg' | '%' | 's' | 'hz' | 'db' | 'st' | 'cycles';

interface ParamBase {
  label?: string;
  /** Plain or older words people may know this setting by. Shown only at the end of its hint ("Also called: ..."); never searched on its own. */
  aka?: string[];
  /**
   * The control is only offered on a computer (not on a phone: layout class `phone` with a coarse pointer). On such a phone the setting is not
   * shown, and the `visibleIf` of the OTHER settings is judged as if every `desktopOnly` setting had its default (a project made on a desktop
   * with the tick on still shows the settings that tick would hide, because the phone draws the normal picture). Presentation only: the value is kept.
   */
  desktopOnly?: boolean;
  /** `unit: 'cycles'` only: false = this setting cannot be counted per second (see lib/rate-clock.ts). */
  rate?: false;
  /** Set on the hidden per loop / per second companion of a speed setting: the id of that setting. */
  rateOf?: string;
  /** Shown only when the node's Advanced settings box is ticked. Presentation only. */
  advanced?: boolean;
  /**
   * Which of the node's wire dots this setting has before the user opens more. 'basic' = always among the first dots (a setting people
   * wire most); 'rare' = never in the first set (opens with Show all inputs, on drag, or from the setting's own menu). Absent = the
   * rule `basicPins` in `ui/lib/layout.ts`. Presentation only: a wired setting always keeps its dot.
   */
  wire?: 'basic' | 'rare';
  /** Collapsible inspector section. */
  group?: string;
  /** Hide the control unless this returns true. */
  visibleIf?: (params: Record<string, unknown>) => boolean;
  /** Hide the control while this input has a wire (a setting that stands in for what the wire would bring, e.g. the Cloth's "Shape underneath"). Presentation only. */
  hideWhenWired?: string;
  /** Show the control only while this input has a wire (a setting that only matters once the wire is there, e.g. Simulate Points' Grip); several = any of them. Presentation only. */
  showWhenWired?: string | readonly string[];
  hint?: string;
  /**
   * The value for a node that has NO value stored for this param, where that must differ from `default`. A new node gets every
   * `default` written into it (`addNode`), so a missing value means the node was saved before the param existed. Set it when a new
   * param's default would change what such old nodes do (a new look that is on by default): old projects then stay as they were.
   */
  absent?: unknown;
  /** Turns a value stored by an older form of this setting into one of the current values (an on/off switch that became a choice). */
  legacy?: (raw: unknown) => unknown;
  /**
   * This number is the size of ONE art pixel of the node's output picture, in unit pixels, on a grid anchored at the TOP-LEFT corner
   * (cell k covers [k*size, (k+1)*size)). The inspector then offers "Same pixel size as..." beside it: a dropdown of the nodes that give
   * a `pixelSize` output, which makes the real wire. `{ set }` lists the other settings the node needs for this number to apply
   * (a mode, an "On the pixel grid" switch); the dropdown sets them in the same undo step.
   */
  artPixel?: boolean | { set: Record<string, unknown> };
  /** Kept by the app for its own bookkeeping: never shown or described. */
  internal?: boolean;
}
export interface NumberParam extends ParamBase {
  type: 'number';
  /** A point on the timeline ("Go off at"), not a length of time: its row gets a Now button that takes the playhead time. */
  moment?: boolean;
  default: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: ParamUnit;
  /**
   * A picture or mask may be wired into this setting: the node reads it pixel by pixel from `ctx.numberMaps[key]`, brightness 0..1
   * running from `min` to `softMax` (or `max`). `ctx.params[key]` stays the node's own value; the node decides what to do with the picture.
   */
  perPixel?: true;
  /** Round to an integer. */
  integer?: boolean;
  /**
   * The number is counted in PROJECT frames, so a change of the project FPS rewrites it to keep the look's speed (lib/fps-retime.ts).
   * With r = new fps / old fps: 'count' = a number of frames (v * r; 0 stays, -1 stays where `min` is -1, signed counts keep their sign);
   * 'add' = an amount added every frame (v / r); 'multiply' = a factor applied every frame (v^(1/r)); 'lose' = a share lost every
   * frame (1 - (1 - v)^(1/r)); 'spread' = a blur radius added every frame (v / sqrt(r)). Always clamped to `min` / `max`.
   * Never for quality settings, a source's own frame rate, or print and export settings. Presentation and editing only: no render reads it.
   */
  perFrame?: 'count' | 'add' | 'multiply' | 'lose' | 'spread';
  /** With `perFrame`: the setting only counts frames while this is true (a unit choice, a look preset that overrides it). */
  perFrameWhen?: (params: Record<string, unknown>) => boolean;
  /** With `perFrame: 'count'`: values that mean "every frame" and stay as they are. */
  perFrameKeep?: readonly number[];
  /** With `perFrame: 'count'`: the number counts SAMPLES, spaced by this other setting's frames, so samples x spacing is what is kept. */
  perFrameStride?: string;
  /** 0 means Auto and values from 1 up to `autoUnder - 1` mean nothing: they snap to the nearer of 0 and `autoUnder` (so the field only shows 0 or `autoUnder` and up). */
  autoUnder?: number;
  /**
   * Largest value that is safe and sensible in normal use (sliders stop here). Typing a larger value is allowed
   * up to `max`, but the UI first asks "did you mean that?" because it may be very slow or exhaust memory.
   * Set it on every param whose cost grows with its value (resolutions, counts, iterations, radii).
   */
  softMax?: number;
  /**
   * How much of the value one long drag across the field (about 400 px) should cover, when that is far less than `min`..`max`.
   * Move X of a 3D object may go from -20 to 20, but the picture only shows about 3 units: without this a finger-width of drag
   * throws the object out of view. UI only: it changes no value and no limit.
   */
  scrubSpan?: number;
  /**
   * The number counts the items of what is wired into `input` (1 = the first item): the inspector then shows a dropdown of their names
   * instead of a number field, once that wire has been evaluated. `list` turns the wired value into the names. Presentation only; the stored
   * value stays the number. Without a wire (or before it is read) the plain number field shows.
   */
  namesFrom?: { input: string; list: (value: unknown) => string[] };
}
export interface BoolParam extends ParamBase {
  type: 'bool';
  default: boolean;
}
export interface EnumParam<T extends string = string> extends ParamBase {
  type: 'enum';
  default: T;
  options: readonly { value: T; label: string; /** Menu heading: the dropdown lists the options under it. */ group?: string }[];
  /** A plain one-line explanation (with an example) of each option, shown under the dropdown for the option that is picked. */
  optionHints?: Readonly<Partial<Record<T, string>>>;
}
export interface ColorParam extends ParamBase {
  type: 'color';
  default: ColorValue;
  /**
   * This node reads a wired picture pixel by pixel (through `ctx.colorMaps[key]`, usually via `colorSources` in `lib/color-source.ts`):
   * each pixel of the result takes the color of the picture under it. Without it a picture wired into this color gives its AVERAGE color
   * (the kernel does that for you, `ctx.params[key]` is then an ordinary color). With it and a wire carrying a picture,
   * `ctx.params[key]` stays the node's own stored color and the picture arrives in `ctx.colorMaps[key]`.
   *
   * `true`: per pixel for every picture wire that uses the default or the per-pixel way. `'new'`: the setting learned to read per pixel
   * after projects were already saved with it: only a wire that says so (`Edge.convert` 'picture-pixels' / 'mask-pixels') is per pixel,
   * a wire with no `convert` still gives the average (`readsPerPixel` in conversions.ts). Use `'new'` for any setting you convert later.
   */
  perPixel?: boolean | 'new';
}
export interface StringParam extends ParamBase {
  type: 'string';
  default: string;
  /**
   * What the text is, so the UI can offer the right picker instead of a bare text box.
   *  - 'font': a font family name: shown as a dropdown of available fonts, each previewed in itself, still typeable.
   *  - 'code': source code (WGSL): monospace editor that applies on blur / Ctrl+Enter, with an optional examples menu.
   */
  kind?: 'font' | 'code';
  /** For kind 'code': ready-made snippets offered in the editor's Examples menu. */
  examples?: readonly { label: string; code: string }[];
  /** For kind 'code': the word on the examples menu (default "Examples"). */
  examplesLabel?: string;
  /** For kind 'code': short pieces of text shown as tap chips under the editor; a tap inserts the piece at the cursor, so little typing is needed on a phone. */
  chips?: readonly string[];
  /** For kind 'code': the title of the full-screen editor on a phone (default: the setting's label). */
  editorTitle?: string;
  multiline?: boolean;
  /** For kind 'code': says in plain words what is wrong with the text (shown under the editor, in the warning colour), or null when it is fine. Display only. */
  problem?: (text: string, wired?: ReadonlySet<string>) => string | null;
  /** This text holds a web address the app will load from the internet. A shared look has it blanked, and a project file that has it opens with the node switched off until the user agrees. */
  remote?: true;
}
export interface Vec2Param extends ParamBase {
  type: 'vec2';
  /** The two numbers are the start and end of a range (start ≤ end): the UI shows one bar with two handles. */
  range?: boolean;
  default: [number, number];
  unit?: ParamUnit;
  min?: number;
  max?: number;
  step?: number;
}
/** A list of colours edited with the palette editor. */
export interface PaletteParam extends ParamBase {
  type: 'palette';
  default: [number, number, number][];
  /**
   * Each stop is a row with its own input dot on the node face (and a picture / color wired into it replaces that stop). The node declares the sockets
   * (`<prefix>1` .. `<prefix><max>`, each with `stopOf` set to this param): see `stopPictureInputs` and `STOP_SOCKETS` in lib/stop-pictures.ts.
   */
  stopSockets?: { prefix: string; max: number };
}
/** Asset ids chosen by the user (files, folders, recordings). Resolved through `ctx.host`. */
export interface AssetsParam extends ParamBase {
  type: 'assets';
  default: string[];
  accept: 'image-video' | 'audio' | 'midi' | 'model' | 'lut' | 'splat' | 'subtitles' | 'font' | 'any';
  /** false = the node uses the whole list as ONE set (Splat from Video's photos), so it does not make the project a batch of that many items. */
  batch?: boolean;
}
/** A hardware device chosen from a live list (system microphones, MIDI inputs). Value = device id; '' = system default / all. */
export interface DeviceParam extends ParamBase {
  type: 'device';
  default: string;
  device: 'audio-input' | 'midi-input' | 'video-input';
}
/** One key of an animation curve. */
export interface CurveKey {
  /** Position in the loop, 0..1 (phase), so curves scale with the project duration. */
  t: number;
  /** Value at the key. */
  v: number;
  /** How the segment AFTER this key is interpolated. */
  interp: 'linear' | 'hold' | 'smooth' | 'bezier';
  /** Bezier handles as offsets [dt, dv] from the key (used when interp = 'bezier'; incoming handle belongs to this key's left side). */
  in?: [number, number];
  out?: [number, number];
}
/** The Curve wire: a curve, marked like every other object on a wire. */
export interface CurveWireValue extends CurveValue {
  kind: 'curve';
}
/** A keyframed curve edited with the curve editor. */
export interface CurveValue {
  keys: CurveKey[];
}
export interface CurveParam extends ParamBase {
  type: 'curve';
  default: CurveValue;
  /** Suggested vertical range of the editor. */
  min?: number;
  max?: number;
  /** What the horizontal axis is. Default time (the loop). value = an input value 0..1; hue = the colour wheel, which wraps. */
  axis?: 'time' | 'value' | 'hue';
}
/** Free-form JSON for nodes with a custom inspector (strokes, curves…). Avoid when a typed param works. */
export interface JsonParam extends ParamBase {
  type: 'json';
  default: unknown;
}

export type ParamDef =
  | NumberParam
  | BoolParam
  | EnumParam
  | ColorParam
  | StringParam
  | Vec2Param
  | PaletteParam
  | AssetsParam
  | DeviceParam
  | CurveParam
  | JsonParam;

export type ParamValue<P extends ParamDef> = P extends NumberParam
  ? number
  : P extends BoolParam
    ? boolean
    : P extends EnumParam<infer T>
      ? T
      : P extends ColorParam
        ? ColorValue
        : P extends StringParam
          ? string
          : P extends Vec2Param
            ? [number, number]
            : P extends PaletteParam
              ? [number, number, number][]
              : P extends AssetsParam
                ? string[]
                : P extends DeviceParam
                  ? string
                  : P extends CurveParam
                    ? CurveValue
                    : unknown;

export type ParamSchema = Record<string, ParamDef>;
export type InputSchema = Record<string, InputDef>;
export type OutputSchema = Record<string, OutputDef>;

export type ParamsOf<P extends ParamSchema> = { [K in keyof P]: ParamValue<P[K]> };

type InValue<I extends InputDef> = I extends { multi: true }
  ? SocketValueMap[I['type']][]
  : I extends { required: true }
    ? SocketValueMap[I['type']]
    : SocketValueMap[I['type']] | null;
export type InputsOf<I extends InputSchema> = { [K in keyof I]: InValue<I[K]> };
export type OutputsOf<O extends OutputSchema> = { [K in keyof O]?: SocketValueMap[O[K]['type']] | null };

/** Host capabilities a node may depend on. See `NodeDef.requires`. 'desktop' = the packaged desktop app (it can run add-on programs). */
export type Capability = 'local-server' | 'desktop';

/** Node families, as in Blender's Add menu. The UI groups and colours nodes by category. */
export const CATEGORIES = {
  input: { title: 'Input', color: '#5b8def' },
  output: { title: 'Output', color: '#e0e0e0' },
  generate: { title: 'Generate', color: '#c77dff' },
  color: { title: 'Color', color: '#f2c14e' },
  filter: { title: 'Filter', color: '#f78154' },
  stylize: { title: 'Stylize', color: '#ef6f9c' },
  pixel: { title: 'Pixel Art', color: '#4dd6a8' },
  transform: { title: 'Transform', color: '#58c4dd' },
  composite: { title: 'Composite', color: '#8fd14f' },
  mask: { title: 'Mask', color: '#9aa7b1' },
  track: { title: 'Detect & Track', color: '#e85d75' },
  time: { title: 'Time', color: '#b08968' },
  math: { title: 'Math & Utility', color: '#7f8c9b' },
  'audio-source': { title: 'Audio Source', color: '#2ec4b6' },
  sdf: { title: 'SDF Modelling', color: '#7ad0b5' },
  'audio-fx': { title: 'Audio Effects', color: '#20a39e' },
  synth: { title: 'Synth & MIDI', color: '#ff9f1c' },
  terrain: { title: 'Terrain', color: '#111111' },
  curve: { title: 'Curves & Paths', color: '#7b6cff' },
  elements: { title: 'Fire, Smoke & Water', color: '#ff7849' },
  game: { title: 'Game', color: '#c8ff00' },
  environment: { title: 'Environment', color: '#5fae57' },
  points: { title: 'Points', color: '#f5f0a0' },
  web: { title: 'Web', color: '#8ab4ff' },
} as const;
export type Category = keyof typeof CATEGORIES;

/* ----------------------------------------------------------------------- */
/* Contexts                                                                 */
/* ----------------------------------------------------------------------- */

/** What a node summary may know about the project clock (see lib/loop-snap.ts): lets it say "speed 2 → 3 to loop". */
export interface LoopClockInfo {
  loop: boolean;
  /** Master loop length in frames. */
  frames: number;
  fps: number;
}

/** Frame clock. Reading any field marks the node time-dependent (the kernel re-renders it per frame). */
export interface TimeInfo {
  /** Seconds since project start. */
  readonly seconds: number;
  /**
   * The project time to ask a live source for (`Host.liveFrame`). Same as `seconds`, except inside a node that runs its input on its own
   * clock (Repeat, Loop Group): there a live picture is the present. A held moment (Retime, Time Offset) stays held.
   */
  readonly liveSeconds: number;
  /** Integer frame index. */
  readonly frame: number;
  readonly fps: number;
  /** Project length in seconds: how long the project runs. For anything that repeats use `loopSeconds`. */
  readonly duration: number;
  /** Master loop length in seconds (`ProjectSettings.loopLength`, or `duration` when that is absent). Reading it marks the node time-dependent. */
  readonly loopSeconds: number;
  /** Master loop length in frames (at least 1). */
  readonly loopFrames: number;
  /**
   * 0..1 position inside the master loop ((frame mod loopFrames) / loopFrames). ALWAYS animate from
   * `phase` with whole `cycles` (e.g. `sin(phase * TAU * cycles)`) so the result loops seamlessly.
   */
  readonly phase: number;
  /** True when the project is in loop mode. */
  readonly loop: boolean;
}

export interface CanvasInfo {
  /** Project frame size in texels at the current proxy scale. Generators without an image input render at this size. */
  width: number;
  height: number;
  unit: number;
}

export interface PassTextures {
  /** null/undefined entries are skipped (handy for optional inputs: guard the WGSL that uses them). */
  [name: string]: ImageValue | MaskValue | { texture: GPUTexture } | null | undefined;
}
export type UniformValue = number | boolean | readonly number[];

export interface PassOptions {
  label?: string;
  /** Output size. Pass an image to copy its size and unit. */
  size: { width: number; height: number; unit?: number };
  /** Bound as `texture_2d<f32>` globals under these names. Sample with `smp` (linear) or `smpNearest`. */
  textures?: PassTextures;
  /** Exposed as `u.<name>` (number → f32, bool → f32 0/1, arrays of 2/3/4 → vecNf). `u.size` (output size) is always there. */
  uniforms?: Record<string, UniformValue>;
  /**
   * WGSL that defines `fn fx(uv: vec2f, px: vec2f) -> vec4f`.
   * uv = 0..1 with (0,0) top-left; px = output texel centre coordinates. Return PREMULTIPLIED rgba.
   * A prelude with helpers is available: see src/engine/gpu/prelude.ts.
   */
  wgsl: string;
  /** 'rgba16float' for intermediate data that needs range/precision. Default 'rgba8unorm'. */
  format?: 'rgba8unorm' | 'rgba16float' | 'rgba32float';
}

/** GPU services handed to a node. Textures created here are tracked and recycled by the kernel. */
export interface NodeGpu {
  readonly device: GPUDevice;
  /** Run one full-screen fragment pass and get the result as an image. The workhorse. */
  pass(options: PassOptions): ImageValue;
  /** Like `pass`, typed as a mask. */
  passMask(options: PassOptions): MaskValue;
  /** A blank pooled texture wrapped as an image (for compute shaders or copies). */
  alloc(width: number, height: number, unit: number, format?: 'rgba8unorm' | 'rgba16float' | 'rgba32float'): ImageValue;
  /** Upload CPU pixels. `straight: true` (default) = data is non-premultiplied RGBA and gets premultiplied. */
  upload(data: Uint8Array | Uint8ClampedArray, width: number, height: number, unit: number, straight?: boolean): ImageValue;
  /** Read back to CPU as straight RGBA8 (premultiplication undone by default). SLOW: use only for analysis on small images. */
  read(image: ImageValue | MaskValue, straight?: boolean): Promise<Uint8ClampedArray>;
  /** Small lookup texture from float data (palettes, kernels, curves). width*height*4 floats, rgba16float, nearest. */
  dataTexture(data: Float32Array, width: number, height: number): { texture: GPUTexture };
  /**
   * Hand a temporary back to the pool NOW (instead of when the node's render ends). Use it in multi-pass loops
   * (`const prev = rec; rec = pass(...rec...); recycle(prev)`): without it every iteration stays alive until the render
   * returns, which turned a 78-pass sort of a 4K image into 5 GB of textures. Only for textures THIS render created and no longer
   * needs (never inputs, never anything you return). Queued GPU work that still reads it is safe.
   */
  recycle(image: { texture: GPUTexture }): void;
  /** Pooled, tracked buffer of at least `size` bytes (COPY_DST is always added). Contents are undefined unless `clear`. Give it back with `releaseScratch`. */
  scratch(size: number, usage: number, label?: string, opts?: { clear?: boolean }): GPUBuffer;
  releaseScratch(buffer: GPUBuffer): void;
  /** Pooled, tracked texture for attachments (multisampled colour, depth). Give it back with `releaseScratchTexture`. */
  scratchTexture(desc: { width: number; height: number; format: GPUTextureFormat; usage: number; sampleCount?: number; layers?: number; mips?: number; label?: string }): GPUTexture;
  /**
   * Resample any number of pictures into the layers of one texture array of `width` x `height` (layer k = images[k]); pass it in `textures` and the
   * pass declares it as `texture_2d_array<f32>`: `textureSampleLevel(name, smp, uv, layer, 0.0)`. One binding however many pictures. Give it back with
   * `releaseScratchTexture` right after the pass that reads it.
   */
  stack(images: readonly { texture: GPUTexture }[], width: number, height: number, fit?: 'stretch' | 'fit' | 'fill'): GPUTexture;
  /** A copy of a picture with a full mip chain, kept and recycled like any picture. */
  mipped(image: ImageValue): ImageValue;
  releaseScratchTexture(texture: GPUTexture): void;
  /** Cached default view of a texture (never call `texture.createView()` per frame). */
  view(texture: GPUTexture): GPUTextureView;
  /** Compute pipeline from WGSL, cached (bounded) by label + code. */
  computePipeline(label: string, code: string, entryPoint?: string): GPUComputePipeline;
  /** Tracked buffer that the node owns for a long time (vertex/index data of a model). Free it with `destroyBuffer`. */
  createBuffer(desc: GPUBufferDescriptor, category?: string): GPUBuffer;
  destroyBuffer(buffer: GPUBuffer): void;
  /** Tracked texture outside the pool that the node owns for a long time. Free it with `destroyTexture`. */
  createTexture(desc: GPUTextureDescriptor, category?: string): GPUTexture;
  destroyTexture(texture: GPUTexture): void;
}

/**
 * System-RAM tier for expensive cached results. The engine stays DOM-free: the IO layer injects an implementation. Pixels are
 * premultiplied RGBA8, row 0 on top; a store may compress them but MUST return exactly what it was given (lossless), because the
 * engine serves them back as if they had just been rendered.
 */
export interface ColdStore {
  put(key: string, pixels: { data: Uint8Array; width: number; height: number }): Promise<boolean> | boolean;
  get(key: string): Promise<{ data: Uint8Array; width: number; height: number } | null>;
  delete(key: string): void;
  has(key: string): boolean;
}

/** Services the application provides. The engine never touches files, the DOM or the network itself. */
export interface Host {
  /** Metadata for an asset id, or null if it is missing. */
  assetInfo(assetId: string): AssetInfo | null;
  /** Decoded frame of an image/video asset at `seconds`, at most `maxSide` texels on the long side (0 = full). */
  assetFrame(assetId: string, seconds: number, maxSide: number): Promise<{ texture: GPUTexture; width: number; height: number } | null>;
  /** Raw bytes of an asset (3D models and other files a node parses itself). Null when missing. */
  assetBytes?(assetId: string): Promise<ArrayBuffer | null>;
  /**
   * How often the content behind an asset id changed while the graph stayed the same (a live page: a small picture replaced by the
   * large one). Part of the cache key of the nodes that show it. Absent = never.
   */
  assetVersion?(assetId: string): number;
  /**
   * The bytes of a file the app ships (a path under public/, such as `skies/venice_sunset_1k.hdr`). Only a host without a web server has this
   * (the headless renderer reads them from disk); without it the node fetches the file next to the page. Null when the file is not there.
   */
  appFile?(path: string): Promise<Uint8Array | null>;
  /** Decode encoded image bytes (PNG/JPEG/WebP), e.g. a texture embedded in a model file. Null when not decodable or unavailable. */
  decodeImageBytes?(bytes: ArrayBuffer, mime: string): Promise<{ texture: GPUTexture; width: number; height: number } | null>;
  /** Can this device make raytraced pictures (the 3D Scene's Raytraced)? False on a phone (layout class `phone` and a coarse pointer). Absent = yes. */
  canRaytrace?(): boolean;
  /** May a picture that sharpens over several asks (Raytraced) work on it now? False while the player is playing, so playback keeps its frame rate. Absent = yes. */
  refineNow?(): boolean;
  /** Decoded PCM of an audio asset or a video's sound track (used by the audio engine, not by render nodes). */
  assetAudio?(assetId: string): Promise<{ sampleRate: number; channels: Float32Array[] } | null>;
  /**
   * Latest frame of a live picture source (webcam, network stream). Live-only: returns null when the source is
   * not running or in headless/export runs unless the host recorded it. `maxSide` as in assetFrame.
   * `at`: the project time (seconds) this render is for. Pass `ctx.time.liveSeconds`: when a time node asks for a moment that is
   * not the present, the host keeps the picture it took for that moment, so stop-motion holds work on a live source.
   */
  liveFrame?(source: LiveSource, maxSide: number, at?: number): Promise<{ texture: GPUTexture; width: number; height: number; nativeZoom?: boolean } | null>;
  /**
   * True while this live source cannot run at the moment (the device camera while the AR view owns it). A node that gets true
   * must not ask `liveFrame`: it gives a fully transparent picture of the canvas size instead, so what is merged over it
   * still shows. Remote sources (a phone link, a network address) are never blocked.
   */
  liveBlocked?(source: LiveSource): boolean;
  /** True while a device camera that takes turns with another has not had its first visit yet: the node gives a transparent picture instead of an error. */
  liveWaiting?(source: LiveSource): boolean;
  /**
   * The AR view's camera picture (World AR Camera's Picture output). Calling it also tells the host the picture is in use, so the
   * AR view only copies camera frames while something asks. `session` false = no AR view is open (use the ordinary camera);
   * `session` true with `access` false = the phone does not hand the camera picture over; `frame` null = none arrived yet.
   */
  arCameraFrame?(): { session: boolean; access: boolean; frame: { texture: GPUTexture; width: number; height: number } | null };
  /**
   * The AR view's depth picture (World AR Camera's Depth output): rgba16float, r = g = b = METRES from the phone along each viewing
   * ray, alpha 1 where the phone measured something (the node scales it into scene units). Calling it also tells the host the depth is
   * in use, and the AR view only asks the phone for depth (when it opens) and reads it while an output is wired. `session` false = no
   * AR view; `access` false = the phone gave no depth sensing; `frame` null = none arrived yet.
   */
  arDepthFrame?(): { session: boolean; access: boolean; frame: { texture: GPUTexture; width: number; height: number } | null };
  /**
   * Value of a named signal that a stream-domain (audio/MIDI) node publishes, at `seconds`:
   * loudness, pitch, note, gate… This is the bridge that lets sound drive picture parameters.
   * Live it returns the latest measured value; during export, the value analysed from the rendered audio.
   * Returns 0 when unknown.
   */
  signal?(nodeId: string, name: string, seconds: number): number;
  /**
   * Called once at the start of an evaluation: fixes the moment `signal` answers from for that evaluation, and returns a function
   * naming the live moment behind `seconds` (part of the cache keys of what depends on sound). Null when there is no play position
   * (nothing playing live, or an export).
   */
  signalMoments?(): ((seconds: number) => string) | null;
  /**
   * The other way across the bridge: a picture-domain node hands the sound side a drawing made from the picture of this frame
   * (Outlines to Audio). Live it goes to the audio engine; during an export the exporter keeps one drawing per frame (`seconds` says which)
   * and the sound is rendered from them. Optional: a host without sound (tests, the command line) ignores it.
   */
  publishPath?(nodeId: string, path: OutlinePathData, seconds: number): void;
  /**
   * Live catches of Freeze into Points ("Freeze now" on a live camera): hands the host the points of the frame just caught (`bytes` =
   * `packCatch`) so it stores them as a hidden project asset and adds the entry to the node's `catches` in ONE undo step. `nodePath` is the
   * node's full path id, `tick` the press that asked for it, `at` the project seconds. Resolves with the stored asset id, or null when
   * nothing was stored (no project, a host without storage): the node then keeps the catch for this session only. Optional: exports, the
   * command line and plain tests have no such host.
   */
  publishCatch?(nodePath: string, c: { tick: number; at: number; bytes: Uint8Array; count: number }): Promise<string | null>;
  /**
   * Is the press `tick` of "Freeze now" on the node at `nodePath` still waiting to be caught? The host remembers a press in memory when the
   * button is pressed and forgets it once `publishCatch` has stored the catch, so a slow frame never loses a press and no clock is read while
   * rendering. A project that is merely opened has no pending press. Optional: exports, the command line and plain tests answer nothing (= no).
   */
  catchPending?(nodePath: string, tick: number): boolean;
  /**
   * A picture that is already here, or null while the host fetches it (it raises `assetVersion` when it lands). Only a live page has this:
   * a node uses it for things that may pop in, so they never hold up a frame. Absent: await `assetFrame`.
   */
  assetFrameNow?(assetId: string, maxSide: number): { texture: GPUTexture; width: number; height: number; kind: 'image'; unit: number } | null;
  /** Load font files (assets) and answer the family name to ask `rasterizeText` for; null when they cannot be loaded. */
  fontFamily?(ids: readonly string[]): Promise<string | null>;
  /** Rasterise text to straight RGBA (browser canvas). Optional: missing in headless runs. */
  rasterizeText?(spec: TextSpec): { data: Uint8ClampedArray; width: number; height: number } | null;
  /**
   * Process mode (see `NodeDef.process`): what the scheduler is doing with this node right now ('queued' | 'running' | 'failed'),
   * or null when it is idle. Optional: a host without a scheduler (tests, a plain render) answers null for every node.
   */
  processLive?(nodeId: string): ProcessLive | null;
  /**
   * Gaussian splat reconstruction with external programs (COLMAP + Brush add-ons), desktop app only (`desktop/addons/splat-train.mjs`,
   * client `src/io/splat-train.ts`). Absent in the web version, the CLI and plain tests. Used by the Splat from Video node's process.
   */
  splatTrain?: SplatTrainHost;
  /**
   * Camera tracking with an external program (the COLMAP add-on only), desktop app only (`desktop/addons/camera-track.mjs`, client
   * `src/io/camera-track.ts`). Absent in the web version, the CLI and plain tests. Used by the Camera Tracker node's process.
   */
  cameraTrack?: CameraTrackHost;
  /**
   * 1..0.3: how much of the finer extras a node should draw (particles and the like). A live web page lowers it on a machine that
   * stays slow after the picture has already been made smaller. Absent or 1 = all of it. Nothing that changes what the picture says.
   */
  lightness?(): number;
}

/** Settings of one camera track (fixed choices only: nothing here reaches a command line as free text). */
export interface CameraTrackSettings {
  /** How COLMAP pairs frames: 'auto' = neighbours (video), 'exhaustive' = every pair (slow). */
  matcher: 'auto' | 'sequential' | 'exhaustive';
}

export interface CameraTrackRequest {
  settings: CameraTrackSettings;
  frameCount: number;
  /** Frame `index` (0-based, in time order) as straight RGBA. Called once per frame, in order; the host encodes and sends it. */
  frame(index: number): Promise<{ pixels: Uint8ClampedArray; width: number; height: number }>;
  signal: AbortSignal;
  onProgress(fraction: number, note: string): void;
}

export interface CameraTrackOutput {
  /** The solved model (`desktop/addons/camera-track.mjs` `trackModelJson`); the same shape as `CameraTrackModel` in `lib/camera-track.ts`. */
  model: { cameras: { id: number; model: string; width: number; height: number; params: number[] }[]; images: { name: string; q: [number, number, number, number]; t: [number, number, number]; cameraId: number }[]; points: number[]; tracks: number[]; error: number };
  report: Record<string, unknown>;
}

export interface CameraTrackHost {
  /** Is the add-on there? `missing` lists add-on ids ('colmap'). */
  status(): Promise<{ available: boolean; missing: string[] }>;
  track(req: CameraTrackRequest): Promise<CameraTrackOutput>;
}

/** Settings of one reconstruction (fixed choices only: nothing here reaches a command line as free text). */
export interface SplatTrainSettings {
  input: 'video' | 'photos' | 'scan';
  quality: 'draft' | 'normal' | 'high';
  matcher: 'auto' | 'sequential' | 'exhaustive';
  solver: 'auto' | 'incremental' | 'global';
  /** Keep the solved cameras so a re-run with other training settings skips COLMAP. */
  keepPoses: boolean;
  /** With input 'scan': refine the saved camera positions with a bundle adjustment (off: they are used as they are). */
  refine?: boolean;
  /** With input 'scan': 'room' = the scan was taken inside a room (no object to centre on); default 'object'. */
  scene?: 'object' | 'room';
}

export interface SplatTrainRequest {
  settings: SplatTrainSettings;
  frameCount: number;
  /** Frame `index` (0-based, in time order) as straight RGBA. Called once per frame, in order; the host encodes and sends it. */
  frame(index: number): Promise<{ pixels: Uint8ClampedArray; width: number; height: number }>;
  /**
   * Input 'scan': the saved camera model (COLMAP text, `scan-export.ts`) for the frames as they were sent, given their real pixel sizes
   * (the camera numbers are scaled to them). Called once, after the last frame.
   */
  known?(sizes: { width: number; height: number }[]): { cameras: string; images: string };
  signal: AbortSignal;
  onProgress(fraction: number, note: string): void;
}

export interface SplatTrainOutput {
  /** The trained cloud as Brush wrote it (standard 3DGS .ply, COLMAP's frame). */
  ply: ArrayBuffer;
  /** The solved model (`desktop/addons/splat-train.mjs` `modelJson`): cameras, image poses (world-to-camera), a sample of sparse points, stats. */
  model: { cameras: { id: number; model: string; width: number; height: number; params: number[] }[]; images: { name: string; q: [number, number, number, number]; t: [number, number, number]; cameraId: number }[]; points: number[]; stats: { cameras: number; points: number; parallax: number } };
  report: Record<string, unknown>;
}

export interface SplatTrainHost {
  /** Are the add-ons there? `missing` lists add-on ids ('colmap', 'brush'). */
  status(): Promise<{ available: boolean; missing: string[] }>;
  train(req: SplatTrainRequest): Promise<SplatTrainOutput>;
}

/**
 * What a Camera In node asks of the camera itself (not part of the stream's identity: it is applied to the live track).
 * Ranges the camera defines for itself are 0..1 (0 = its minimum, 1 = its maximum); zoom is x, exposureComp is EV, colorTemp is K, frameRate is fps.
 */
export interface CameraControls {
  frameRate?: number;
  zoom?: number;
  torch?: boolean;
  focus?: 'auto' | 'manual';
  focusDistance?: number;
  exposure?: 'auto' | 'manual';
  exposureTime?: number;
  exposureComp?: number;
  whiteBalance?: 'auto' | 'manual';
  colorTemp?: number;
  iso?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  sharpness?: number;
}

/** A live picture source for `Host.liveFrame`. */
export type LiveSource =
  | { kind: 'camera'; deviceId: string; width?: number; height?: number; facing?: 'user' | 'environment'; controls?: CameraControls; turns?: { clash: 'turns' | 'always' | 'stop'; role: 'auto' | 'main' | 'visited'; every: number; settle: number } }
  | { kind: 'url'; url: string; mode?: 'auto' | 'image' | 'mjpeg' | 'video' | 'hls'; refresh?: number }
  /** A phone streaming its camera through the LAN phone link (QR code). `session` is the pairing token. */
  | { kind: 'phone'; session: string }
  /** A screen, window or tab the user chose with Screen Capture. `id` names the kept stream (the node's `captureId`); the rest is asked of the stream, not part of its identity. */
  | { kind: 'screen'; id: string; frameRate?: number; capRate?: number; cursor?: 'always' | 'never' }
  /** A web page drawn by the desktop app (Browser Source node). `id` is the node's id (one hidden window per node); the rest is what the page is asked to be. */
  | { kind: 'webpage'; id: string; url: string; width: number; height: number; fps: number; transparent: boolean; css: string; zoom: number }
  /** Crowd Cameras: the picture made from the audience phones of a room (see io/crowd.ts). `pick` = phone id for show 'one'; `max` = most phones in the grid. */
  | { kind: 'crowd'; room: string; show: 'qr' | 'one' | 'grid' | 'auto'; pick: string; every: number; fit: 'fill' | 'fit'; max?: number; relay?: string };

export interface AssetInfo {
  id: string;
  name: string;
  kind: 'image' | 'video' | 'audio' | 'midi' | 'model' | 'lut' | 'splat' | 'subtitles' | 'font';
  width: number;
  height: number;
  duration: number;
  fps: number;
  hasAudio: boolean;
}

export interface TextSpec {
  text: string;
  font: string;
  sizePx: number;
  weight: number;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  maxWidthPx: number;
  /** Extra space between letters in pixels, kept with the font's kerning (where the browser can). */
  spacingPx?: number;
}

export interface RenderCtx<P extends ParamSchema, I extends InputSchema> {
  /** Resolved params: defaults applied, wired values substituted, 'px' units converted to texels. */
  readonly params: ParamsOf<P>;
  /** Values on the input sockets at the current frame. */
  readonly in: InputsOf<I>;
  /**
   * For each color param declared `perPixel: true` that has a picture (or mask) wired into it: that picture (a mask arrives as an image).
   * Keys without a wire are absent. Use `colorSources(ctx, keys)` from `lib/color-source.ts` instead of reading this directly.
   */
  readonly colorMaps: Record<string, ImageValue>;
  /** The pictures wired into number settings declared `perPixel` (`NumberParam.perPixel`). Keys without a wire are absent. */
  readonly numberMaps?: Record<string, ImageValue>;
  readonly gpu: NodeGpu;
  readonly time: TimeInfo;
  /** The document being rendered: the same object while nothing was edited. Absent in plain callers. */
  readonly doc?: object;
  /** The project's work mode (`ProjectSettings.workMode`): 'live' for stream / show / VJ, 'render' for making a file, undefined when not set. */
  readonly workMode?: 'live' | 'render';
  readonly canvas: CanvasInfo;
  /** Batch position. Reading it marks the node item-dependent. */
  readonly item: { readonly index: number; readonly count: number };
  readonly host: Host;
  /** 'final' for export, 'preview' for interactive work. Use only to trade quality for speed (iterations, samples). */
  readonly quality: 'preview' | 'final';
  /**
   * The player is playing and this is a picture for the screen (`EvalRequest.playing`). Only for a node that keeps a simulation going: at the
   * loop's seam it may carry on while playing, and start over (deterministic) when scrubbed or exported. Never change the look with it.
   */
  readonly playing?: boolean;
  /** When the picture has to be back (`performance.now()` ms), for a caller with a time limit (headless pictures). Absent = no limit. */
  readonly deadline?: number;
  /** Deterministic per-node seed base (stable across frames and sessions). */
  readonly nodeId: string;
  /** The node's full flat path id (`group/inner`). Reading it makes the result depend on the path (two copies of a node no longer share a cache entry). */
  readonly path: string;
  /** Playback proxy scale (1 = full resolution). Only source nodes need it, to decode smaller frames. */
  readonly proxy: number;
  /** Texels per unit pixel for a fresh image of this size. Source and generator nodes use it to stamp `unit`. */
  unitFor(width: number, height: number): number;
  /** Convert a length in unit pixels to texels of `ref` (rarely needed: 'px' params are already converted). */
  px(unitPixels: number, ref?: { unit: number }): number;
  /**
   * Re-evaluate an input at another time (seconds), or fetch a `lazy` input (omit `at` for the current frame).
   * For temporal nodes (echo, retime, loop cross-fade) and run-once analysis on a fixed frame.
   * `wire` picks one wire of a `multi` input (0 = the first, in wire order; default 0): a lazy multi input is how an editing
   * node evaluates only the sources it actually shows. The result is only valid during this render call.
   * `duration` / `loop`: what everything upstream sees as the project length and loop setting (`time.duration`, `time.phase`, `time.loop`), for a node that gives its input a loop of its own (Repeat). Default: the project's own.
   * `liveBy`: on a live source, how far back is measured: 'pictures' (default) counts the pictures drawn, 'clock' the seconds between them (lib/live-delay.ts).
   * `fractional`: keep sub-frame time (for motion blur); default rounds to the nearest frame. Upstream nodes still see a whole `time.frame`, but `time.seconds` and `time.phase` are fractional, so animation moves smoothly between frames.
   */
  pull<K extends keyof I>(input: K, at?: { seconds?: number; wire?: number; item?: number; proxy?: number; fractional?: boolean; duration?: number; loop?: boolean; liveBy?: string }): Promise<SocketValueMap[I[K]['type']] | null>;
  /**
   * The project canvas (width, height, unit) as it is at an absolute proxy factor (1 = full resolution), using the engine's own rounding.
   * With `pull(input, { proxy })`: `proxy` evaluates the input as if the whole evaluation ran at that factor (sources decode that small, lengths
   * follow). It is absolute, not relative to `ctx.proxy`, and clamped to 0.05..1. Cache entries made at a factor are shared by everyone who asks for it.
   */
  canvasAt(proxy: number): CanvasInfo;
  /**
   * Structural signature of everything upstream of an input (node types, stored params, wiring, project settings, frame
   * size). It changes only when the graph is edited, never from frame to frame, and does not evaluate anything. Empty string when
   * the input is not wired. Used by the Cache / Bake node to tell whether its baked sequence is still fresh.
   * With `{ ignoreLiveTick: true }` it is for "did the user change something upstream?" checks: a live source's per-frame stamp
   * (camera, screen, phone, live address) is ignored, so the text stays the same while only the live picture moves.
   */
  inputSignature(input: keyof I, opts?: { ignoreLiveTick?: boolean }): string;
  /**
   * The engine's own identity of what arrived on the inputs this time (the text its cache keys are made of) with the frame: equal text means
   * equal content, also when the values are new objects because a node upstream was drawn again. Null when that cannot be promised (a node
   * in this evaluation was provisional). Reading it does not make the node depend on time.
   */
  inputsKey?(): string | null;
  /**
   * The identity of what arrived on one input this time: equal text means equal content, and it changes whenever the content does (a
   * moving picture: every frame it differs). The key to keep something made FROM a picture by. Not `inputSignature`, which only names
   * the wiring and so stands still while a wired picture moves. Empty when nothing arrived.
   */
  inputKey?(input: keyof I): string;
  /**
   * True when what is wired into this input comes, directly or through other nodes, from a live source (camera, screen, phone, live
   * address). False when the input is not wired. Only about the node's own inputs.
   */
  inputIsLive(input: keyof I): boolean;
  /** How many wires go into this input (a `multi` one; a lazy one is then pulled wire by wire, `pull(input, { wire })`). */
  wires(input: keyof I): number;
  /** Batch items of what is wired into one wire of a `gathersItems` input: the items `pull(input, { wire, item })` may ask for. */
  itemsOn(input: keyof I, wire: number): number;
  /** Seconds of the longest video file behind that wire and item (0: no video there). */
  clipSeconds(input: keyof I, wire: number, item: number): number;
  /** The newest picture of a `freshLive` input (`ctx.in` holds the held one). A lazy one is pulled by this call. */
  newest(input: keyof I): Promise<unknown>;
  /** Ask that the live sources wired into this input are answered `pictures` behind, from the next evaluation on. Ask on every render; an ask not repeated is forgotten. */
  holdLive(input: keyof I, pictures: number): void;
  /** How many pictures behind the live sources of this input really are in this evaluation (0 when none is held). */
  liveHeld(input: keyof I): number;
  /** For a live source wired into `input`: the stamp of its newest picture and of the one shown (held), and which drawing of the graph this is. */
  liveStamps(input: keyof I): { newest: string; shown: string; view: string } | undefined;
  /** Counts evaluations: the same number twice is the same picture. */
  readonly pictureNumber: number;
  /**
   * The process state of every process node (AI Depth, Camera Tracker, ...) upstream of an input: state plus identity of the stored result
   * (`ProcessStatus.key`, never raw progress). `inputSignature` carries no process state, so a node that keeps something it pulled (Freeze into
   * Points) adds this to its own memo key to refresh when an analysis finishes. Empty string when nothing upstream is a process node.
   */
  inputProcessKey(input: keyof I): string;
  /**
   * Is this output used? True when a wire leaves it or it is the output being evaluated. Only meaningful for outputs listed in
   * `NodeDef.optionalOutputs` or `NodeDef.skippableOutputs` (the kernel then keys the cache by the answer); for any other output it is always true.
   */
  wants(output: string): boolean;
  /**
   * Which part of the node is being evaluated: 'slot' = the early part (only the `slot` outputs are wanted; `afterSlot` inputs are absent),
   * absent = the main part (only the non-slot outputs). Only meaningful for a node that declares slot outputs.
   */
  part?: 'slot';
  /**
   * True when what is wired to `input` changes with time (so frames differ), false when it is the same picture on every
   * frame (a still, a generator without motion). Valid for a normal input after evaluation and for a `lazy` input after its
   * first `pull`. A temporal node uses it to skip work: a static input needs ONE pull, not one per slice.
   */
  /** Frames at which something wired (directly or further up) into `input` jumps, e.g. camera cuts (`NodeDef.cutFrames`). Empty without one. */
  cutsUpstream?(input: keyof I): number[];
  inputVaries(input: keyof I): boolean;
  /**
   * This node's own first image output for the previous frame (frame - 1), when the engine still holds it and it was produced
   * by the same node, params and upstream graph at the same size/quality; otherwise null. Only offered to nodes with
   * `usesPrevious: true`. The node must produce identical pixels whether or not it is given (the fold is the fallback).
   * Reading it makes the node time-dependent. The result is only valid during this render call.
   * `wrap`: with the project's Loop on, frame 0 asks for the LAST frame of the loop (a node whose value is periodic by construction can then
   * continue across the seam). Without it frame 0 never has a previous one (the default: other nodes count on that).
   * `carry`: a second hidden picture the node returned under the output name `carry` last frame (see `usesPrevious`): extra state of the
   * recursion that is not an output. null when the previous frame has none.
   * `back`: how many frames to look back (default 1): this node's result for frame - back. With `wrap` and Loop on it wraps around the
   * loop (mod the frame count); otherwise frames before 0 give null. For a player that skips frames, so f - 1 was never rendered.
   */
  previous(opts?: { wrap?: boolean; carry?: boolean; back?: number }): ImageValue | null;
  /**
   * Only for `keepsState` nodes (null for any other). What this node returned under the reserved output `state` the last time it ran at an
   * EARLIER frame, with that frame: `dt = (ctx.time.frame - last.frame) / ctx.time.fps` (skipped frames integrate correctly). Asking for the
   * same frame again (a preview re-render) gives the state from before that frame, so nothing is stepped twice. null when nothing was kept,
   * after `Engine.resetState()`, or when time went back (scrub, restart): start from the initial values. Reading it makes the node time-dependent.
   */
  lastState<T = unknown>(): { state: T; frame: number } | null;
  /** Process mode: only present on nodes whose definition has `process`. See `ProcessView`. */
  readonly process?: ProcessView;
  /**
   * Call it when this render is a finished but NOT final picture of what was asked (a live simulation that is still catching up to the frame
   * and returns the newest frame it reached). `note` is plain words for the node's face ("Catching up · frame 12 of 90"). The engine then
   * never stores the result for a later ask (nor anything downstream of it), and `EvalResult.provisional` tells the player to ask again after a
   * short rest. Do not call it for 'final' quality (an export always gets the real frame).
   */
  provisional(note: string): void;
  /**
   * Call it when this render is what playback can afford, not the whole picture (the 3D Scene's smoothing waits for a standing view).
   * It is cached and shown as usual while playing; the first ask after playback draws it again.
   */
  playbackOnly?(): void;
  /**
   * Call it when this picture depends on what the node drew before, not only on the frame and the inputs (a simulation kept between
   * renders). The result is then never reused for a later ask (nor anything downstream of it), and `EvalResult.buildsOnPast` tells the
   * player to save and replay only frames of one unbroken run from the first frame. `startedOver`: this render could not go on from the
   * one before and began again from empty.
   */
  buildsOnPast?(startedOver?: boolean): void;
  /**
   * A steady line for the node's face about what this render did ("Raytraced pictures are made on a computer. Showing the normal picture.",
   * "Raytraced · done"). Unlike `provisional` it changes nothing about caching or asking again. The engine keeps one note per node (per path
   * inside a group) until that node renders again: a render that does not call `note` clears it, a cache hit keeps it. `EvalResult.notes`
   * carries them, and the player shows them where it shows `provisional` notes (those win while both exist).
   */
  note(text: string): void;
  /**
   * How many delayed wires (`OutputDef.delayed`) deep this render is: 0 when it was asked for directly, 1 when it is read as "last frame's" value
   * by a delayed wire, and so on. A node that limits its own history (Feedback's Memory) stops pulling its loop at a depth. Reading it makes the
   * result depend on the depth (the engine keeps one cached result per depth).
   */
  readonly delayDepth: number;
}

/* ----------------------------------------------------------------------- */
/* Process mode                                                             */
/* ----------------------------------------------------------------------- */

/**
 * Where a node's process stands. Part of the node's cache key (together with the signature of the stored result), so finishing a job
 * invalidates exactly this node and what is downstream of it. Progress is NOT part of it.
 *  - none     never run (or cleared)
 *  - queued   waiting in the scheduler
 *  - running  the job is running (a previous result, if any, may still be served per the node's rules)
 *  - done     a result exists, its data is stored and it was made for the current params and upstream graph
 *  - stale    a result exists but params or the graph before the node changed since: kept and served per `standIn`, never re-run by itself
 *  - failed   the last job failed or was cancelled by an error (the message is in `ProcessLive.error`); not persisted
 *  - missing  a result is referenced but its stored data is gone (cleared storage, another machine)
 */
export type ProcessState = 'none' | 'queued' | 'running' | 'done' | 'stale' | 'failed' | 'missing';

/** What the node shows until its process is done. */
export type ProcessStandIn = 'bypass' | 'preview' | 'last' | 'placeholder';

/**
 * Does an export need this process to be done?
 *  - 'always'   yes: the stand-in is only an approximation (default)
 *  - 'once-run' only after the user has run it once (a result is referenced): an export must then not fall back to the stand-in
 *  - 'never'    the stand-in is exactly what the node computes anyway (Cache / Bake: live pass-through)
 */
export type ProcessRequired = 'always' | 'once-run' | 'never';

/** One thing a process stored. `id` is the stored asset (the same store as bakes). */
export interface ProcessItemRef {
  kind: 'sequence' | 'blob' | 'array';
  id: string;
  bytes: number;
  /** sequence */
  frames?: number;
  fps?: number;
  width?: number;
  height?: number;
  /** blob / array */
  mime?: string;
  /** array: element type and count */
  dtype?: 'f32' | 'f64' | 'i32' | 'u32' | 'i16' | 'u16' | 'i8' | 'u8';
  length?: number;
}

/** The handle of a finished process: written into the node's params, so it is saved with the project and used by exports. */
export interface ProcessResult {
  /** `ProcessDef.signature(...)` at the time the job started: compared with the current one to detect `stale`. */
  signature: string;
  items: Record<string, ProcessItemRef>;
  /** Small JSON the node wants back (frame size, quality, item...). */
  meta: Record<string, unknown>;
  bytes: number;
  createdAt: number;
  /** How long the job took. */
  seconds: number;
}

/** What the scheduler reports to the engine for a node that is not idle. */
export interface ProcessLive {
  state: 'queued' | 'running' | 'failed';
  /** 0..1. Never part of a cache key. */
  progress: number;
  note?: string;
  error?: string;
  /** The job is a background one (it works in the spare time between frames and the node does not run its expensive live version meanwhile). */
  background?: boolean;
}

export type ProcessArray = Float32Array | Float64Array | Int32Array | Uint32Array | Int16Array | Uint16Array | Int8Array | Uint8Array;

/** What `render` sees as `ctx.process` (only on nodes that declare `process`). */
export interface ProcessView {
  state: ProcessState;
  /** The stored result, also when it is stale (so a `last` stand-in can serve it); null when there is none or its data is missing. */
  result: ProcessResult | null;
  /** The stored data may be served: state 'done', or 'stale'/'running' with a result when `standIn` is 'last'. */
  servable: boolean;
  /**
   * A background job of this node is queued or running (`ProcessDef.backgroundInLive`): the node should NOT compute its expensive live
   * version. It shows its last stored result if it has one (even a stale one), else `standIn()` (a striped "caching" card with its percentage).
   * Part of the cache key as a flag (never the progress).
   */
  background: boolean;
  /** Decoded frame `index` of a stored sequence (`maxSide` as in `Host.assetFrame`; 0 = full). */
  frame(name: string, index: number, maxSide?: number): Promise<{ texture: GPUTexture; width: number; height: number } | null>;
  /** Stored bytes of a blob or array item. */
  bytes(name: string): Promise<ArrayBuffer | null>;
  /** A stored blob parsed as JSON (null when absent or not JSON). Memoised per result. */
  json<T = unknown>(name: string): Promise<T | null>;
  /** A stored typed array. */
  array(name: string): Promise<ProcessArray | null>;
  /**
   * The kernel's stand-in outputs: 'placeholder' = a striped "processing" card (one pass, canvas-sized, cached with the node);
   * every other mode = the first image / mask input passed through (a lazy input is pulled). `preview` and `last` nodes call it as
   * their fallback and normally do something better first.
   */
  standIn(): Promise<Record<string, Value | null>>;
}

/** GPU services of a job: read pictures back. Pulled pictures stay valid until `release()`. */
export interface ProcessGpu {
  /** The card in use RIGHT NOW: a different object after a lost card was replaced (a long job asks again after a failure). */
  readonly device: GPUDevice;
  read(image: ImageValue | MaskValue, straight?: boolean): Promise<Uint8ClampedArray>;
}

export interface ProcessPull {
  value: Value | null;
  /** What was pulled changes with time (as `RenderCtx.inputVaries`). Absent when it is still, or when the host does not say. */
  varies?: boolean;
  errors: Map<string, string>;
  /** Give the picture back. Always call it (the scheduler also does when the job ends). */
  release(): void;
}

/** Everything a process job gets. Pure data and functions: no DOM, no UI. */
export interface ProcessCtx<P extends ParamSchema = ParamSchema> {
  /** Resolved params (defaults applied; 'px' lengths in unit pixels, NOT texels: a job has no reference image). */
  readonly params: ParamsOf<P>;
  /** Options of this run (the Bake quality...), chosen by whoever started it. */
  readonly options: Record<string, unknown>;
  readonly nodeId: string;
  /** Project clock. */
  readonly fps: number;
  readonly frames: number;
  readonly duration: number;
  readonly loop: boolean;
  /** Master loop length in seconds (absent = `duration`). */
  readonly loopSeconds?: number;
  /** Frame size at full resolution. */
  readonly canvas: { width: number; height: number };
  /** Batch item this run is for. */
  readonly item: { index: number; count: number; /** The picture feeding the node can differ between batch items (a Media In with several files, an Item node). */ dependent: boolean };
  /** `ProcessDef.signature(...)` for the graph as it is now. Stored in the result by the scheduler. */
  readonly signature: string;
  readonly host: Host;
  readonly gpu: ProcessGpu;
  readonly signal: AbortSignal;
  /** Report progress (0..1). UI only: never invalidates a cache. `detail` is free-form numbers for panels (frame, frames, bytes). */
  progress(fraction: number, note?: string, detail?: Record<string, number>): void;
  /** Call between units of work: lets the UI breathe and waits while the user plays back or drags (the scheduler decides). Throws AbortError when cancelled. */
  yield(): Promise<void>;
  /**
   * Evaluate what is wired to input `input` of this node at any time, at a chosen size and quality (defaults: frame 0, full size, 'final').
   * `frame` or `seconds` picks the time; `wire` picks one wire of a multi input; `item` picks the BATCH ITEM (default: the item the job runs for),
   * so a job can evaluate the wired chain for every item of the set (Batch Palette, "every batch item"). Process jobs only: a render never sees other items.
   */
  pull(input: string, at?: { frame?: number; seconds?: number; wire?: number; item?: number; proxy?: number; quality?: 'preview' | 'final' }): Promise<ProcessPull>;
  /** How many wires go into an input; and, as `RenderCtx.itemsOn` / `clipSeconds`, what one wire of a `gathersItems` input holds. */
  wires(input: string): number;
  itemsOn(input: string, wire: number): number;
  clipSeconds(input: string, wire: number, item: number): number;
  /**
   * Evaluate one of THIS node's own outputs live, ignoring its stored result (a group bakes its outputs this way). Same options as `pull`.
   * Present when the host supports it (the app and the process tests do).
   */
  pullOutput?(output: string, at?: { frame?: number; seconds?: number; item?: number; proxy?: number; quality?: 'preview' | 'final' }): Promise<ProcessPull>;
  /** Encode a pulled picture ('lossless' = PNG, 'compressed' = high-quality WebP). */
  encodeImage(image: { texture: GPUTexture; width: number; height: number }, quality: 'lossless' | 'compressed'): Promise<Blob>;
  /**
   * Write results. Everything is STAGED and only becomes visible when `run` resolves, so a cancelled or failed job changes nothing and
   * the previous result stays. Same store as bakes.
   */
  readonly store: {
    sequence(name: string, frames: Blob[], opts: { fps: number; width: number; height: number; unit?: number }): void;
    blob(name: string, data: Blob | Uint8Array | ArrayBuffer | string, mime?: string): void;
    json(name: string, value: unknown): void;
    array(name: string, data: ProcessArray): void;
    /** Bytes staged so far. */
    readonly bytes: number;
  };
  /**
   * Where a long job keeps what it has finished, so a job that is cut short (the card was lost, the app was closed) can go on from there
   * instead of from zero. Unlike `store` it is written at once and kept until the job finishes. Only data written under the SAME signature
   * (and batch item) is ever read back. Absent when the host cannot keep it: a job then simply starts from zero.
   */
  readonly partial?: ProcessPartial;
}

export interface ProcessPartial {
  /** Names written earlier by an unfinished run of this same job, in the order they were first written. */
  names(): string[];
  /** The bytes written under `name`, or null. */
  read(name: string): Promise<Uint8Array | null>;
  /** Keep `data` under `name` (replaces the previous bytes of that name). Rejects when the host cannot store it. */
  write(name: string, data: ArrayBufferView): Promise<void>;
  /** Forget everything kept for this job. */
  clear(): Promise<void>;
}

/** What `run` hands back: the scheduler builds the `ProcessResult` (signature, refs, size, time) from it and the staged items. */
export interface ProcessOutput {
  meta?: Record<string, unknown>;
}

export interface ProcessDef<P extends ParamSchema = ParamSchema> {
  /** Button / badge title: "Bake", "Analyse clip". */
  title: string;
  /** Verb phrase for the inspector, e.g. "Analyse the whole clip once". */
  description?: string;
  standIn: ProcessStandIn;
  /** Does an export need it? Default 'always'. */
  required?: ProcessRequired;
  /** Start by itself when the node becomes stale or is new. Default false: the user presses Process. */
  auto?: boolean;
  /**
   * Does this node need its process with the settings it has now? Receives the node's raw params. False: the export does not wait for it and a Live
   * project does not say it needs it (Flag, Cape and Cloth need "Cache simulation" only while Solver is Neural). Default: always.
   */
  applies?(params: Record<string, unknown>): boolean;
  /** The job has nothing to do until this input is wired: unwired, the node has no process status and no export waits for it. */
  needsWire?: string;
  /** One GPU-heavy job runs at a time (default true). Set false for jobs that only do CPU work. */
  gpu?: boolean;
  /**
   * Params set in the same step as the result whenever a result is written (not when it is cleared). For a node whose playback only
   * reads the result when a setting says so: pressing the process button then also switches that setting, so one press is enough.
   */
  paramsOnDone?: Record<string, unknown>;
  /**
   * In a project set to "Live" (`ProjectSettings.workMode`), cache this node by itself in the background whenever it has no result or a stale
   * one, as long as it feeds something that is viewed or an output: the job runs only in the GPU's spare time between frames, never holds the
   * player and never clears its frame cache, and the node does not compute its expensive live version until the job is done (`ctx.process.background`).
   * Starts after the node has been unchanged for a moment. Nothing starts by itself in Render or Both projects. Default false.
   */
  backgroundInLive?: boolean;
  /** The long job. Must be deterministic in what it stores. */
  run(job: ProcessCtx<P>): Promise<ProcessOutput | void>;
  /**
   * Identity of what the result depends on: a string from the node's params and the structural signature of everything wired to each
   * input (`inputSignatures[inputName]`, the same string `ctx.inputSignature` gives; '' when unwired). Params that do not change the
   * result (display options) must be left out. Pure; called every frame the node renders, keep it cheap.
   */
  signature(params: ParamsOf<P>, inputSignatures: Record<string, string>): string;
  /** Cheap estimate for the panel before the user commits. */
  estimate?(params: ParamsOf<P>, project: ProjectSettings): { frames?: number; bytes?: number; note?: string };
  /**
   * Where the result handle lives in the node's params. Default: the reserved param `__process` (JSON). A node that stored its handle
   * in its own params before process mode (Cache / Bake: `baked*`) maps them here, so old projects keep working.
   */
  handle?: {
    read(params: Record<string, unknown>): ProcessResult | null;
    write(result: ProcessResult): Record<string, unknown>;
    clear(): Record<string, unknown>;
  };
}

/** A short "How to use" for a node, shown in the inspector. See src/ui/lib/guide.ts. Plain words for first-time users. */
export interface NodeGuide {
  /** One plain sentence: what the node does for the picture. */
  does: string;
  /** 2 to 4 short steps: what to wire where. */
  steps: string[];
  /** Inputs that must be wired for the node to do anything: each is listed as a to-do (with a fix button where one exists) until it is wired. `input` is an input port name. */
  needs?: { input: string; hint: string }[];
  /** Ids of related nodes. */
  seeAlso?: string[];
}

/** The mend `NodeDef.noteFix` offers: what is wrong (the node's own note says the same words), the button and the settings it sets. */
export interface NoteFix {
  note: string;
  /** At most 18 characters. */
  label: string;
  set: Record<string, unknown>;
}

export interface NodeDef<
  P extends ParamSchema = ParamSchema,
  I extends InputSchema = InputSchema,
  O extends OutputSchema = OutputSchema,
> {
  /**
   * The node is live only through its slot outputs (Screen Wall's Touches): the player stamps `liveTick` on it while one is wired
   * (io/live-stamp.ts, the param is not declared), and the engine leaves that tick out of the main part, so its picture stays cached.
   */
  liveSlot?: true;
  /** Unique, stable, kebab-case, namespaced for plugins: 'blur', 'myplugin/glitch'. Saved in graph files. */
  id: string;
  title: string;
  category: Category;
  description: string;
  /** Extra search words. */
  keywords?: string[];
  /** Plain "How to use" help shown in the inspector (what it does, what to wire where, which inputs are needed). */
  guide?: NodeGuide;
  inputs: I;
  outputs: O;
  params: P;
  /** Frame-domain implementation (images, masks, palettes, numbers). */
  render?: (ctx: RenderCtx<P, I>) => (OutputsOf<O> & { state?: unknown }) | Promise<OutputsOf<O> & { state?: unknown }>;
  /** Stream-domain implementation (audio, MIDI). See src/engine/audio/types.ts. */
  audio?: AudioKernel;
  /**
   * A "picture tap": `render` looks at the picture of every frame and hands the result to the SOUND side (`Host.publishPath`), and its only
   * outputs are sounds, so nothing in the picture graph ever asks for it. The host therefore evaluates it itself, for every frame it
   * shows or exports, as long as it has a picture wired in and its sound is wired somewhere. It still only reads what is wired into it.
   * See docs/ENGINE.md, "Picture to sound".
   */
  pictureTap?: boolean;
  /**
   * The frames at which this node's result jumps (a camera cut). Downstream nodes that mix frames ask with `ctx.cutsUpstream` and leave
   * the other shot out. `wires(input)` = how many wires this node has in that input.
   */
  cutFrames?: (params: ParamsOf<P>, info: { wires(input: string): number; duration: number; fps: number }) => number[];
  /** One line shown on the node body, e.g. "Bayer 8×8 · 16 colours". */
  /** `wired` = names of this node's inputs and param sockets that currently have a wire (when the caller knows). `clock` = the project's loop switch, length and frame rate (when the caller knows). */
  summary?: (params: ParamsOf<P>, wired?: ReadonlySet<string>, clock?: LoopClockInfo) => string;
  /**
   * Display only: a short word appended to the title where the node's name is shown ("SDF Shape" + "Torus"). Never used for ids, search or
   * lookups. `assetName` resolves a Media library asset id to its file name (undefined when it is not there). Null/empty = no suffix.
   */
  titleSuffix?: (params: ParamsOf<P>, lookup: { assetName: (id: string) => string | undefined }) => string | null;
  /**
   * The node accepts notes played by the user. While it is selected, the UI maps the computer keyboard
   * (and an on-screen piano) to MIDI notes and sends them to it.
   */
  playable?: boolean;
  /**
   * Things the node needs from where the app is running. If the host lacks one, the node still appears but the UI
   * marks it with a clear "only works in a local build" warning (e.g. on the hosted web version).
   *  - 'local-server': needs the app started locally with its own server (`npm run dev:lan`), e.g. the phone link.
   */
  requires?: readonly Capability[];
  /**
   * Outputs that cost extra work (a depth pass) and are only produced when something uses them: ask `ctx.wants(name)`.
   * The cache key includes which of them are wanted, so wiring one later re-renders the node once.
   */
  optionalOutputs?: readonly string[];
  /**
   * Main picture outputs that may be skipped when nothing uses them (a 3D part whose Image is not wired because the 3D Scene draws its 3D Model).
   * Like `optionalOutputs` for `ctx.wants` and the cache key, but the sockets stay visible and listed as usual: only the work is skipped.
   */
  skippableOutputs?: readonly string[];
  /** The output shown when this node is viewed without naming one, instead of the first output (for nodes whose first outputs are not pictures). */
  previewOutput?: string;
  /** The settings shown on the node body before the user pins any (default: the first few). `[]` = a bare node: title, sockets and summary only. */
  defaultPins?: readonly string[];
  /**
   * The Visitor wire (docs/ENGINE.md): for each setting or number input it drives, the key of `VisitorValue.numbers` it takes, or
   * `{ is: value }` for a fixed value while the wire carries something. The node declares an input `visitor` of type `visitor`.
   * A wire of the setting's own wins.
   */
  visitor?: Record<string, string | { is: unknown }>;
  /**
   * The Projects wire (docs/ENGINE.md): the settings a wired Project List gives this node. Keys left out (or undefined) keep the node's
   * own value. The node declares an input `list` of type `projects`; a setting's own wire still wins.
   */
  projects?: (items: readonly ProjectItem[]) => Record<string, unknown>;
  /** A part node (docs/ENGINE.md, lib/part.ts `definePart`): the node type whose settings it holds, and its short name on the "+" button. */
  partOf?: string;
  partLabel?: string;
  /** A part that is one of several numbered items: per slot, its own setting -> the target's (lib/part.ts `slots`). */
  partSlots?: readonly Record<string, string>[];
  /** See `PartSpec` (lib/part.ts): `context`, `sets` and `when`. */
  partContext?: Record<string, unknown>;
  partSets?: Record<string, unknown>;
  partWhen?: (target: Record<string, unknown>) => boolean;
  /**
   * A target of parts, optional: settings made from all its wired parts together, laid over the ordinary merge (later wire wins),
   * for parts that add up instead (several decor items become numbered slots).
   */
  partValues?: (parts: readonly PartValue[]) => Record<string, unknown>;
  /**
   * The inspector shows each X / Y / Z bundle (Position, Rotation) as ONE row of three number fields with one dot for the whole vector wire,
   * instead of three separate rows. Presentation only: the settings keep their names and each still takes its own wire.
   */
  compactBundles?: boolean;
  /** A row label that depends on the node's settings ("Body 3 · box"), or null for the plain label. Presentation only. */
  portLabel?: (dir: 'in' | 'out', port: string, params: Record<string, unknown>) => string | null;
  /**
   * A setting that is a poor choice on this device and the one tap that mends it, or null. Pure in the node's own settings and the device
   * class (it may also read what this computer has, told to the UI by lib/face-signal.ts). The UI shows `note` with a button on the node face,
   * in the phone node list and under the picture.
   */
  noteFix?: (params: ParamsOf<P>, device: { light: boolean }) => NoteFix | null;
  /** Set when `render` does heavy CPU work, so the UI can warn. */
  cpu?: boolean;
  /**
   * Fusion-style effect mask. When true the kernel adds a `mask` input and a `mix` param (0..1) and blends
   * the node's first image output over its first image input for you. Do NOT implement masking/mix yourself.
   * Only valid when output and input have the same size.
   */
  maskable?: boolean;
  /**
   * Opt out of "Only affect". Every picture effect (an `image` input and an `image` output, in the colour, filter, stylize, pixel, transform or
   * time group) gets the Only affect section from the kernel: channels, brightness range, invert, mix and a hidden mask socket (see
   * `src/engine/lib/only-affect.ts`). Set `limitable: false` where blending with the input makes no sense (a node that changes the picture
   * size, a source of other frames, an analysis). The list of opted-out nodes is pinned by `only-affect.test.ts`.
   */
  limitable?: false;
  /** Set by the kernel when it added the Only affect section to this node (never in a node's own definition). */
  onlyAffect?: true;
  /**
   * 'keep': the layers of the main picture input (the first image input) travel on to the main picture output (the first image output) when
   * that output has the same size. Set only on per-pixel nodes that keep the picture's geometry. Without it layers are dropped.
   */
  layers?: 'keep';
  /**
   * The node may call `ctx.previous()` (its own output for frame - 1). The engine then indexes this node's results by frame.
   * Such a node may also return an extra image under the reserved name `carry` (not declared in `outputs`, never shown or wired): it is kept
   * with the cache entry and handed back by `ctx.previous({ carry: true })`. Feedback keeps its second window there.
   * Not combinable with `maskable` (the cached output would already be mixed).
   */
  usesPrevious?: boolean;
  /**
   * The node remembers values between frames (a car's position): `render` may return an extra reserved `state` (any plain JSON-like value,
   * not in `outputs`, never wired or shown) and read it back with `ctx.lastState()`. The engine keeps it per node instance, outside the
   * result cache. See "Game state" under Pending rules in docs/ENGINE.md.
   */
  keepsState?: boolean;
  /**
   * Makes `keepsState` conditional: the node is stateful (never cached, state stored) only where this returns true for the project, so a node
   * that uses its state in one work mode (Track in Live) is still cached normally in the others. Without it `keepsState` always applies.
   * The engine asks through `statefulNow(def, project)`.
   */
  keepsStateIf?: (project: GraphDoc['project']) => boolean;
  /**
   * Saved state for live nodes. Needs `keepsState`. When the project is saved or autosaved, the editor asks each such node for a params patch
   * made from what the node last kept (`persistState(state)`, a pure function, e.g. `{ tokens: [...] }` with the positions a live node moved things to)
   * and writes it into the node's params WITHOUT an undo step (nothing is written when the patch equals the params already there). The node
   * starts from its params, so a reopened project begins where the last session ended. When the user changes the params (undo, inspector, overlay)
   * the node restarts from them: keep a signature of the params the state started from inside the state, and accept the state only while the
   * params still match that signature or the patch this very function made from it. Plugin UI reads the live state with `api.editor().stateOf(nodeId)`.
   * See "Saved state for live nodes" in docs/ENGINE.md.
   */
  persistState?: (state: unknown) => Record<string, unknown>;
  /**
   * With `keepsState` and Loop on: when the preview wraps from the last frame(s) to frame 0 the state is kept (`ctx.lastState()` returns it)
   * instead of starting over. The node must then not rely on frame numbers only going up. A real scrub back still starts fresh.
   */
  keepsStateAcrossLoop?: boolean;
  /**
   * The node holds one MOMENT of its input (Retime's stop-motion, Freeze, Hold Frame), not a fixed number of frames back. A live source keeps
   * the picture it took for such a moment itself (`Host.liveFrame(..., at)`), so these nodes keep asking it and are not answered from the
   * engine's live history (which is for "N frames ago": Echo, trails, smoothing).
   */
  holdsLiveMoments?: boolean;
  /**
   * A feedback node (Previous Value): the wire INTO it is not a dependency of this frame, so a loop through it is allowed (the engine skips it
   * when ordering and detecting cycles, and the editor accepts the wire). The node's `render` sees no inputs and outputs what the engine
   * stored for it from the previous frame (`ctx.lastState()`): after each evaluation the engine pulls the wired input and keeps it as the node's
   * state. Needs `keepsState`. See "Feedback nodes" under Pending rules in docs/ENGINE.md.
   */
  feedback?: boolean;
  /**
   * Name of an `enum` param whose option values are socket types: every `number` socket this node declares takes the chosen type
   * (resolved by `defOf`). One node for number, vector and motion instead of one per type.
   */
  retypeBy?: string;
  /**
   * With `usesPrevious`: the only params that identify the chain of previous frames. Changing any OTHER param keeps the history (the node
   * still gets `ctx.previous()`), instead of starting over. For a node whose history is live state that no later evaluation can rebuild
   * (Sweep 360: toggling Paint to Paused must not wipe the canvas). Absent: every param belongs to the chain, as for Feedback.
   * Input wires belong to the chain too, except those marked `InputDef.notInHistory`.
   */
  previousKey?: string[];
  /**
   * With `usesPrevious`: given the node's raw params, true when the chain of previous frames is identified by the STRUCTURE alone (node
   * types, wiring, project size/fps/length/loop, canvas, quality), with no params of this node or of any node upstream and no media info.
   * Edits then keep the history, so whatever changes live smears (Feedback's Live trail). Absent: as `previousKey`.
   */
  previousLoose?: (params: Record<string, unknown>) => boolean;
  /**
   * Which of its listed assets the node shows with these settings (a list it picks from). Only these take `Host.assetVersion` into
   * the cache key; without it every listed asset does.
   */
  shownAssets?: (params: Record<string, unknown>, wants: (output: string) => boolean) => string[];
  /**
   * What the result REALLY depends on, when that is less than the raw params: given the resolved params (wired values included), return
   * the values that go into the cache key instead of them. Score Text keys by the finished words, so a number that changes without
   * changing the words (a timer in whole seconds) is still a cache hit and the text is not drawn again. Must be pure and cheap.
   */
  keyParams?: (params: Record<string, unknown>) => Record<string, unknown>;
  /** Keep the node working in saved graphs but leave it out of the add menu (it was folded into another node). */
  hidden?: boolean;
  /**
   * Nodes of one family can be converted into each other in place (the UI shows a "Type" dropdown listing the family).
   * The ids of the families and how their inputs map are described in `src/ui/lib/convert.ts`. e.g. 'combine' = Merge, Mix, Stack, Switch.
   */
  family?: string;
  /**
   * Project length contributed by this node, in seconds, or null when it does not set one. When it returns a number the
   * whole project (playback and export) is exactly that long: `projectLength` is read ONLY by `effectiveDuration` in graph.ts,
   * which the editor store and the CLI apply to `project.duration`. Receives the node's resolved params and the project's loop length
   * (absent = the loop is the project length, so it must not be fitted to). Must be pure.
   */
  projectLength?: (params: ParamsOf<P>, project?: Pick<ProjectSettings, 'loopLength'>) => number | null;
  /**
   * Batch items this node creates by itself, from its resolved params (a sprite sheet that hands out one item per cell), or null when it
   * does not set a count (then only the `assets` lists decide). Read ONLY by `batchCount` in graph.ts: the batch size is the largest of
   * every `assets` list and every `batchSize`. Must be pure and cheap (it runs on every edit and when the viewer opens): no GPU, no
   * host, no reading of pictures. A count that needs the picture cannot be known here; keep a visible number param the user fills in.
   * A throw counts as null. The result is floored and clamped to 1..100000.
   */
  batchSize?: (params: ParamsOf<P>) => number | null;
  /**
   * Process mode: the node has a long job (analysis, bake, a model) that runs OUTSIDE the per-frame render path. Until it is done
   * `render` shows a stand-in (`ctx.process`). See docs/ENGINE.md (Pending rules, "Process mode") and src/io/processes.ts.
   */
  process?: ProcessDef<P>;
  /**
   * Heavy nodes: how this node behaves in a High quality render and in a Live project. Both are pure functions of the node's resolved
   * params (they see nothing else). See docs/ENGINE.md (Pending rules, "Heavy nodes") and `engine/lib/work-mode.ts`.
   */
  /**
   * What the node is made for: 'live' (stream, show, VJ), 'file' (a picture or video you save), 'game' (something you play). When the project
   * can do something already (its outputs, see lib/project-abilities.ts) but none of these, the node shows one plain line ("Made for live
   * shows. This project only makes a file."). A new empty project shows nothing. Text only: it changes nothing in the graph.
   */
  madeFor?: ('live' | 'file' | 'game')[];
  heavy?: {
    /** High quality render: the params to change so this node uses its best detail (e.g. `{ quality: 'ultra' }`). Only detail, never the design or look. Absent or `{}` = nothing to raise. Applied to a COPY of the graph for the render; the project never changes. */
    best?(params: ParamsOf<P>): Partial<Record<string, unknown>>;
    /** Live projects: a short plain sentence when this node, set like this, will not keep up live; null when fine. `cached` = its process result (bake) exists and is current. */
    liveWarning?(params: ParamsOf<P>, info: { cached: boolean }): string | null;
  };
}

/** Type-erased definition as stored in the registry. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyNodeDef = NodeDef<any, any, any>;

/* ----------------------------------------------------------------------- */
/* Graph document (what gets saved)                                         */
/* ----------------------------------------------------------------------- */

export interface ProjectSettings {
  /** Canvas for generators and the default export size. */
  width: number;
  height: number;
  fps: number;
  /** Project length in seconds: how long the project runs (playback, export). */
  duration: number;
  /** Master loop length in seconds: what everything that repeats follows. Absent = `duration` (files from before the split behave exactly as before). See lib/clock.ts. */
  loopLength?: number;
  /** One-click looping: every built-in animator repeats exactly over the loop length (`loopLength`, or `duration` when absent). */
  loop: boolean;
  /** Time keeps running and never starts over (like going live), so a Repeat with Keep running really keeps running. Exports still use Length x Loops. Absent = off. */
  keepGoing?: boolean;
  /**
   * 'high' = pictures between nodes are 16-bit floats (smoother gradients, about twice the memory). Absent = 8-bit, exactly as before
   * (so every old file is unchanged). Falls back to 8-bit on a device that cannot draw into and blend rgba16float. See `Gpu.facade`.
   */
  precision?: 'high';
  /**
   * 'relative' (default): 1 unit pixel = 1 texel on an image whose short side is `referenceSide`.
   *   Effects scale with the media, so mixed-resolution batches match.
   * 'absolute': 1 unit pixel = 1 texel always (native pixel-art work).
   */
  lengthMode: 'relative' | 'absolute';
  referenceSide: number;
  /** How many times the timeline plays in an exported video or sound file (whole number, 1..100; absent = 1). Changes no picture. */
  loops?: number;
  /** Show the game nodes (Pickups, Drive, Lap Counter...) in the Add menu on ordinary tabs. Game tabs always show them. Absent = off. */
  showGameNodes?: boolean;
  /** While a game plays: crop the picture to fill the screen instead of showing it whole with bars. Absent = off (the whole picture). */
  fillScreen?: boolean;
  /**
   * What the project is for. 'render' = making a file (nodes show what the final High quality render raises them to);
   * 'live' = stream, show, VJ (nodes that will not keep up live show a warning). Absent = both / not sure: behaves as before.
   */
  workMode?: 'live' | 'render';
}

export interface NodeInstance {
  id: string;
  type: string;
  x: number;
  y: number;
  params: Record<string, unknown>;
  bypass?: boolean;
  label?: string;
  collapsed?: boolean;
  /** Id of a frame (visual grouping box) this node sits in. */
  frame?: string;
  /** The node's Advanced settings box is ticked: its advanced settings show in the inspector. Presentation only. */
  showAdvanced?: boolean;
  /**
   * Settings the user turned ON for the node face (their dot and row stay there). Absent = the node's basic set. Saved with the
   * project; a wired setting shows whether or not it is listed. Presentation only.
   */
  pins?: string[];
  /** "Show all inputs" is on: every setting has its row and dot on the node face. Presentation only. */
  showAll?: boolean;
  /** The quality set on this node is part of the look: a High quality render leaves it as it is (lib/work-mode.ts). Absent = it may be raised. */
  keepQuality?: boolean;
}

export interface Edge {
  id: string;
  from: { node: string; port: string };
  to: { node: string; port: string };
  /**
   * Optional: which conversion this wire uses when its two ends are different kinds (an id from CONVERSIONS in conversions.ts).
   * Absent = the table's default for that pair. Set by tapping the wire's chip. Ignored when the ends are the same kind.
   */
  convert?: string;
}

export interface FrameBox {
  id: string;
  label: string;
  color: string;
  collapsed?: boolean;
}

/** A user-made folder in the media panel. `color` indexes the panel's small accent palette (0 = grey). */
export interface MediaBin {
  id: string;
  name: string;
  color: number;
}

/** How a project sorts its media into bins (UI only; the engine never reads it). Assets are referenced by id and may be gone. */
export interface MediaOrg {
  bins: MediaBin[];
  /** asset id -> bin id; an asset that is not listed is "Unsorted". */
  assign: Record<string, string>;
  /** Ids of library assets that belong to this project (the media panel's "This project" list). Optional: older files have none. */
  project?: string[];
}

export interface GraphDoc {
  schema: 'rsmps/graph';
  version: 2;
  /** The behaviour edition this project was made for (src/io/project-upgrade). Absent = 1: everything saved before editions existed. */
  edition?: number;
  /** The app version that last saved this project (plain text, e.g. "0.9.0"). */
  madeWith?: string;
  name: string;
  project: ProjectSettings;
  nodes: NodeInstance[];
  edges: Edge[];
  frames?: FrameBox[];
  /** Media panel bins of this project. */
  media?: MediaOrg;
  /** MIDI learn: controls bound to parameters (see lib/midi-map.ts). Carried through load and save; the engine never reads it. */
  midiMap?: import('./lib/midi-map').MidiMap;
  /** Number settings shown as faders on the viewer (lib/viewer-faders.ts). A shortcut to a setting; the engine never reads it. */
  faders?: import('./lib/viewer-faders').ViewerFader[];
  /** Plugin packs this project's nodes come from (name, version, shop address): lets a missing pack be named and found. Never a licence key. */
  plugins?: { id: string; name: string; version?: string; buyUrl?: string }[];
  /** Present only for games: the file opens as a game tab with a Play button. Absent = an ordinary project. */
  kind?: 'game';
  /** Present only in a "Try what's new" / "Test this beta" project: the tries shown in its Tries panel. The engine never reads it. */
  whatsNew?: import('../io/whats-new/types').WhatsNewInfo;
}

export const DEFAULT_PROJECT: ProjectSettings = {
  width: 1920,
  height: 1080,
  fps: 25,
  duration: 4,
  loop: true,
  lengthMode: 'relative',
  referenceSide: 1080,
};
