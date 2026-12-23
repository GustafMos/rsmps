/**
 * The handbook page "scene": the whole `make_scene` request language, compact, with two full examples. The word lists come from the
 * tables the code checks against, so the page cannot name a word the tool does not take.
 */
import { lookWords } from './looks';
import { IVY_KEYS, WEAR_KEYS, WEAR_WORDS, WHERE_WORDS } from './scene-wear';
import { CAMERA_KEYS, COPY_KEYS, LAMP_KEYS, MAX_LAMPS, MAX_PARTS_IN_ALL, PART_KEYS, PATH_KEYS, TOP_KEYS, type SceneInput } from './scene-request';

/** A lit room corner with a toy car rolling down a ramp. Unit: cm. */
export const ROOM_EXAMPLE: SceneInput = {
  name: 'Toy car in a room',
  unit: 'cm',
  seconds: 4,
  parts: {
    floor: { recipe: 'box 220 4 170 | at 0 -2 0', look: { base: 'matte', color: '#7d5a3c' } },
    backWall: { recipe: 'box 220 130 4 | at 0 65 87', look: { base: 'matte', color: '#c9bfae' } },
    sideWall: { recipe: 'box 4 130 170 | at -112 65 0', look: { base: 'matte', color: '#8fa3a8' } },
    rug: { recipe: 'slab (rrect 78 52 8) 0.6 | rot 90 0 0 | at 0 0.3 0', look: { base: 'matte', color: '#8c2f2a' } },
    ramp: {
      recipe: 'slab (poly -74,0 -74,26 -68.2,19.7 -64.6,12.8 -57.2,5.4 -50.3,1.8 -40,0) 26 | bevel sharp 0.4 1',
      look: { base: 'matte', color: '#d9a866' },
    },
    car: {
      parts: {
        body: { recipe: 'box 9 3.4 18 | at 0 4.2 0 | bevel sharp 1.1 3', look: { base: 'plastic', color: '#d4241c', roughness: 0.18 }, springs: 0.5 },
        cabin: { recipe: 'box 7.6 3.4 8 | taper 0.72 | at 0 7.4 -1.2 | bevel sharp 0.6 2', look: { base: 'glass', color: '#27333d', roughness: 0.05 }, springs: 0.5 },
        roof: { recipe: 'box 6 0.7 5.4 | at 0 9.2 -1.2 | bevel sharp 0.3 2', look: { base: 'plastic', color: '#d4241c', roughness: 0.18 }, springs: 0.5 },
        lamps: { recipe: 'sphere 0.9 12 | at 2.8 4.4 9 | mirror x', look: 'warm light', springs: 0.5 },
        wheel: { recipe: 'cyl 2.6 1.8 28 | bevel sharp 0.45 2 | rot 0 0 90', look: 'rubber', roll: 2.6, copies: { list: [[5.8, 2.6, 5.6], [-5.8, 2.6, 5.6], [5.8, 2.6, -5.6], [-5.8, 2.6, -5.6]] } },
        hub: { recipe: 'cyl 1.2 2.1 16 | rot 0 0 90 | add (box 2.3 0.35 1.9)', look: 'chrome', roll: 2.6, copies: { list: [[5.8, 2.6, 5.6], [-5.8, 2.6, 5.6], [5.8, 2.6, -5.6], [-5.8, 2.6, -5.6]] } },
      },
      path: {
        points: [[-68.2, 19.7, 0], [-64.6, 12.8, 0], [-57.2, 5.4, 0], [-50.3, 1.8, 0], [-40, 0.6, 0], [0, 0.6, 0], [34, 0.6, 0]],
        ease: 'gravity',
        smooth: 0.5,
        speed: 0.35,
        start: 0.4,
        end: 3.8,
        wheelbase: 11.2,
        up: 'path',
      },
    },
    table: {
      parts: {
        top: { recipe: 'cyl 17 2 40 | at 0 34 0 | bevel sharp 0.5 2', look: { base: 'plastic', color: '#3b2a20', roughness: 0.3 } },
        leg: { recipe: 'cyl 1.3 33 12 | at 0 16.5 0', look: { base: 'metal', color: '#b99b5a' }, copies: { ring: 3, radius: 11 } },
      },
      at: [62, 0, 48],
    },
    deskLamp: {
      parts: {
        base: { recipe: 'cyl 6 1.6 32 | at 0 0.8 0 | bevel sharp 0.4 2', look: 'brushed metal' },
        stem: { recipe: 'pipe 0.6 (path 0,1,0 0,18,0 -5,25,0 round=4)', look: 'brushed metal' },
        shade: { recipe: 'cone 8 4 9 32 | cut (cone 7.3 3.3 9 32 | at 0 -0.6 0) | at -7 23 0', look: { base: 'plastic', color: '#1f6f63', roughness: 0.3 } },
        bulb: { recipe: 'sphere 2.2 16', center: 'shade', at: [0, -2, 0], look: 'warm light' },
      },
      at: [62, 35, 48],
    },
    books: { recipe: 'box 16 3 11 | bevel sharp 0.4 1', look: { base: 'matte', color: '#2d5f8a' }, at: [30, 1.5, 58], copies: { list: [[0, 0, 0, 8], [0, 3, 0, -6], [0, 6, 0, 3]] } },
    frame: { recipe: 'box 44 32 1.5 | cut (box 38 26 4) | at 0 62 84', look: { base: 'matte', color: '#2a1d14' } },
    art: { recipe: 'box 38 26 0.6 | at 0 62 84.4', look: { base: 'matte', color: '#e3b566' } },
  },
  lights: {
    lampLight: { kind: 'spot', in: 'deskLamp', center: 'shade', at: [0, -3, 0], aim: [-24, -30, -18], cone: 115, color: '#ffb866', brightness: 0.8, reach: 170 },
    windowLight: { kind: 'area', at: [20, 110, -110], aim: [-30, 0, 20], color: '#a9c6ff', brightness: 0.3, reach: 380, width: 60, height: 50 },
  },
  sun: { from: [-40, 40], strength: 0.08 },
  ambient: 0.2,
  sky: { sky: 'studio', brightness: 0.18 },
  camera: { from: [34, 72, -150], to: [-2, 27, 14], lens: 39, blur: 0.15, focus: 'car' },
  finish: { bloom: 0.25, grain: 0.04 },
};

/** A window of a house: frame with bars, and dark glass set back in the wall. */
const windowParts = {
  frame: { recipe: 'box 1.5 1.5 0.24 | cut (box 1.2 1.2 1) | add (box 0.1 1.3 0.14) | add (box 1.3 0.1 0.14) | add (box 1.8 0.16 0.45 | at 0 -0.83 -0.06)', look: { base: 'matte', color: '#f4efe4' } },
  glass: { recipe: 'box 1.25 1.25 0.06 | at 0 0 0.04', look: { base: 'glass', color: '#35506a', roughness: 0.03 } },
};

/** One house: walls with gables, a pitched roof with overhang, chimney, door and windows. Front faces -z. */
const house = (plaster: string, roof: string, door: string): SceneInput['parts'][string] => ({
  hide: true,
  parts: {
    walls: { recipe: 'slab (poly -4,0 4,0 4,4.6 0,7.1 -4,4.6) 6', look: { base: 'matte', color: plaster } },
    roof: { recipe: 'slab (poly -4.9,4.25 0,7.3 4.9,4.25 4.9,4.6 0,7.75 -4.9,4.6) 7', look: { base: 'matte', color: roof } },
    plinth: { recipe: 'box 8.2 0.7 6.2 | at 0 0.15 0', look: { base: 'matte', color: '#6f6a63' } },
    chimney: { recipe: 'box 0.9 2.2 0.9 | add (box 1.1 0.25 1.1 | at 0 1.2 0) | at 2.3 6.6 1', look: { base: 'matte', color: '#8a4b38' } },
    door: { recipe: 'box 1.3 2.4 0.2 | add (sphere 0.09 8 | at 0.4 0 -0.14) | at 0 1.55 -3.04', look: { base: 'plastic', color: door, roughness: 0.4 } },
    step: { recipe: 'box 1.9 0.3 0.8 | at 0 0.25 -3.4', look: { base: 'matte', color: '#9a948a' } },
    win: { use: 'window', copies: { list: [[-2.4, 2.2, -3.02], [2.4, 2.2, -3.02], [0, 4.5, -3.02]] } },
    winSide: { use: 'window', turn: 90, copies: { list: [[-4.02, 2.4, -1], [4.02, 2.4, 1]] } },
  },
});

/** A village on a hill by the sea, with boats and a lighthouse. Unit: metres. */
export const VILLAGE_EXAMPLE: SceneInput = {
  name: 'Village by the sea',
  seconds: 6,
  parts: {
    window: { hide: true, parts: windowParts },
    houseA: house('#f1e6d0', '#a4472f', '#2f5d7c'),
    houseB: house('#e8c0a0', '#5b4a50', '#6b3a2a'),
    houseC: house('#f4f1ea', '#c2673c', '#3f6b4f'),
    coast: { terrain: { start: 'island', shapeSize: 1.1, softness: 0.6, steps: [['erosion', { time: 0.7, strength: 0.65 }], ['cliffs', { from: 34, roughness: 0.6 }], ['coastline', { sea: 0.12, beach: 0.4 }]] }, width: 300, height: 85, colors: 'hills' },
    village: { use: ['houseA', 'houseB', 'houseC'], copies: { scatter: 26, area: [125, 100], gap: 13, seed: 4, vary: 0.12, steepest: 30, highest: 45, sink: 0.7 }, on: 'coast', at: [-10, 0, -30] },
    trees: { node: 'tree', params: { kind: 'oak', variants: 3, leafColor: '#3c6b24' }, size: 8, copies: { scatter: 90, area: [190, 170], gap: 6, seed: 9, vary: 0.35, sink: 0.4 }, on: 'coast' },
    lighthouse: {
      parts: {
        rock: { recipe: 'cyl 5.5 3 14 | bump 0.6 2.5 | at 0 1 0', look: { base: 'matte', color: '#77706a' } },
        tower: { recipe: 'cone 3.6 2.5 18 24 | at 0 11.5 0', look: { base: 'plastic', color: '#f3f0e8', roughness: 0.5 } },
        band: { recipe: 'cone 3.34 3.12 3.5 24 | at 0 10 0', look: { base: 'plastic', color: '#b9372c', roughness: 0.5 } },
        gallery: { recipe: 'cyl 3.4 0.5 24 | at 0 20.7 0', look: 'black plastic' },
        lantern: { recipe: 'cyl 1.8 2.4 16 | at 0 22.2 0', look: 'warm light' },
        cap: { recipe: 'cone 2.5 0.2 2 24 | at 0 24.4 0', look: { base: 'metal', color: '#7a3128' } },
      },
      on: 'coast',
      at: [72, 0, -62],
    },
    pier: { recipe: 'box 4 0.6 30 | at 0 1.2 0 | add (cyl 0.35 4 8 | at 1.6 -0.6 0 | array 5 0 0 3.2) | add (cyl 0.35 4 8 | at -1.6 -0.6 0 | array 5 0 0 3.2) | add (cyl 0.35 4 8 | at 1.6 -0.6 -12.8 | array 4 0 0 3.2) | add (cyl 0.35 4 8 | at -1.6 -0.6 -12.8 | array 4 0 0 3.2)', look: { base: 'matte', color: '#7a5a3e' }, at: [-26, 0, -133] },
    boat: {
      parts: {
        hull: { recipe: 'loft (ellipse 1.6 6.4) -0.4 (ellipse 3.2 8.6) 0.4 (ellipse 3.4 9) 1.1', look: { base: 'plastic', color: '#2e5f8c', roughness: 0.35 } },
        deck: { recipe: 'slab (ellipse 3 8.4) 0.15 | rot 90 0 0 | at 0 1.12 0', look: { base: 'matte', color: '#b98e5f' } },
        mast: { recipe: 'cyl 0.12 9 8 | at 0 5.5 0.5', look: { base: 'matte', color: '#e9e4d8' } },
        sail: { recipe: 'slab (poly 0,2 0,9.6 4.2,2) 0.08 | rot 0 90 0 | at 0 0 0.3', look: { base: 'matte', color: '#f7f2e6' } },
      },
      hide: true,
    },
    boats: { use: 'boat', floats: true, copies: { list: [[-44, 0, -146, 25], [6, 0, -158, -40], [48, 0, -130, 110]] } },
  },
  sea: { y: 0, waves: 0.35, color: '#12405a' },
  sun: { from: [-55, 24], strength: 0.85 },
  ambient: 0.3,
  sky: { clouds: 'puffy', cover: 0.45, wind: 3 },
  haze: { amount: 0.1, color: '#c9a69a', from: 300 },
  camera: { from: [82, 42, -300], to: [0, 14, -46], lens: 46, move: [[20, 36, -286]] },
  finish: { bloom: 0.08 },
};

export function sceneReference(): string {
  return `MAKE_SCENE: one request for a whole scene. Write everything (positions, paths, lamps, camera) in ONE unit of your choice; x right, y up, z away from the camera (front = -z).
Request words: ${TOP_KEYS.join(', ')}.
parts: { name: part } (1 to ${MAX_PARTS_IN_ALL} in all). A group of many shapes of one look becomes one 3D Modeler, so give repeats the same look words. "separate": true at the top keeps every part its own: for saving as .glb with part names, or for wood whose grain must follow turned pieces. A part is ONE of:
  "recipe" (shape text, handbook page "recipe"; in "bump", ridge= is a whole number, 0 or 1) + "look", "shading": angle (default: round sides smooth, edges over 35 degrees crisp)|smooth|flat|auto
  "parts": { ... } a group, any depth; move it as one
  "use": "name" or ["a","b"] another part again (copies pick among several)
  "person": {} a low-poly person who walks and acts. {"clothes": {"coat","trousers","boots","skin","hair","hat","scarf": "#rrggbb"}, "height" (your unit), "actions": [[0,"walk"],[9.5,"idle"],[12,"kneel-down"],[13.2,"kneel",{"blend":0.3}],[18,"fall-side"],[19.7,"lie-side"]] (seconds, move; any Animation move too; {"blend","speed"}), "hurt" 0..1 (limp, bent over), "hand": belly|side|chest, "handSide": right|left}, "drips": {"from": belly|chest|hips|head|leftHand|rightHand|leftFoot|rightFoot, "color", "every" s, "start", "stop", "grow" (times as often at the end), "drop"/"stain" (times the usual), "spread" 0..1, "soak" 0..1, "pool" m} drops that stain the ground, "footprints": true|{"color","size","drag"}
    "parts": {bone: part} instead of or on top of clothes: bones hips, spine, chest, neck, head, upperArmLeft, lowerArmLeft, handLeft, upperLegLeft, lowerLegLeft, footLeft (and Right), extras "scarf@chest". Model them on a standing 1.75 figure in METRES, floor y 0, arms hanging, facing +z (its left is +x).
    With "path" it walks there and stops where the walking ends (give actions that long); "on": "land" sets its feet on the ground (path points then [x,z]). Without a path: "at" and "turn" (0 = facing front). Lamps "in" it sit at its chest; camera "to"/"follow"/"focus" take it.
  "spirit": {"of": person name, "pose": "float"|a move|"same", "start" s, "rise" (your unit), "seconds", "color", "stars", "size" (times the usual), "twinkle", "drift", "ghosts" 0..8, "fade" s} a part of its own: a figure of twinkling stars leaves the person, turns upright and rises, hidden behind what is in front.
  "node": "tree", "params": {..}, "size": longest side   any RSMPS node with a 3D Model output
  "terrain": {"start": island|mountain|volcano|plateau|mountains|hills|dunes, "steps": [["erosion",{..}],["cliffs",{}],["coastline",{"sea":0.3}],["terraces",{}],["smooth",{}]]}, "width", "height" (lowest to highest), "colors": hills|alpine|desert|autumn|snowy|volcanic (without "colors", a "look" of its own is the colour of all the land). The square of land is centred on the part's "at" in x and z. With a coastline the sea level is y = 0 of the part (give "sea": {"y": its at y}).
    "start": "flat" is level ground ("level": a number, its y inside the part, y 0 = the part's "at", -0.3 to 1.6 of "height"; with a coastline it starts under water, so stamps make the islands).
    "stamps": [{"recipe": shape, "at": [x,z], "turn": degrees, "use": "raise"|"press", "blend": 0..1}] press shapes into the land before the steps (so erosion weathers them): raise builds up to the shape's top, press digs to its underside. The shape stands as its recipe says, in your unit, y = 0 at sea level, at [x,z] from the middle of the land. Lay an outline flat with "slab (poly ...) 8 | rot 90 0 0 | at 0 2 0": its points are then [x, z] and its thickness is centred on y 0 before "at" (here the top is at y 6). "blend" 0 gives a sheer side, 0.3 a slope.
    "level": [same words, no "use"] applied after the steps: the land inside the outline becomes exactly the shape's top (a dry pad at y 3 for a quay or houses).
Part words: ${PART_KEYS.join(', ')}.
  at [x,y,z]; turn degrees or [x,y,z] (about the part's own 0 0 0); size factor; spin [turns per clip] or {"turns": t, "axis": "x"|"y"|"z", "steps": jumps a turn, "overshoot": 0..1} (a clock's second hand: {"turns": 0.066, "steps": 60}, part turns allowed)
  Turn signs: +x tips the front (-z) up, +y swings the front to the left as the camera sees it, +z turns counter-clockwise as the camera sees it.
  copies (${COPY_KEYS.join(', ')}): {"list": [[x,y,z,turn,size]]} (turn: degrees about the upright, or [x,y,z]) | {"row": n, "step": [x,y,z]} | {"grid": [nx,nz], "step": [dx,dz]} | {"ring": n, "radius": r} | {"along": [[x,y,z],...], "every": distance or "count": n} (along a line, each turned so its +z points the way the line goes, tipped on slopes: stitches, rivets, fence posts, road lamps; a line ending where it began is closed; round a curve give more points) | {"scatter": n, "area": [w,d], "gap": least distance, "seed", "vary": 0..1, "steepest" degrees, "lowest"/"highest" y, "sink"}. "vary" may also be {"color": 0..1, "size": 0..1, "turn": degrees, "height": 0..1 (stretched on its foot, windows too: stay near 0.2), "colors": {"walls": ["#c0392b", "#f3d9b1"]}} (each copy gives the part of that name one of its colors; a list may also hold looks, {"windows": ["glowing warm", "dark glass", "dark glass"]}: repeat one to get it more often). A scatter "area" is centred on the part's "at" (without "at": on the middle of the "on" part). Positions are where each copy's own 0 0 0 goes (model the part around 0 0 0).
  "center": "shade" (or "group.shade") puts the part's middle on that part's middle ("at" is then an offset); for a turned part it is the middle in its own axes, so it stays on a tilted shade's axis. Lamps take "center" too. Build symmetrical things (lampshade + bulb) upright around one axis in a group, then turn the group.
  "on": "name" stands the part (or each copy) on top of a part beside it; give at [x,0,z]. Copies on land with a sea stay dry.
  "unit": "mm"|"cm"|"m"|"in"|"ft" at the top says what your numbers are. Then a gravity path can run for real: "speed": "real" or 0.35 (slow motion), "push" start speed per second, "start"/"end" seconds (waits, goes, coasts to a stop). The report says how long it really takes.
  "springs": 0..1 on a part inside a group with a path: it hangs on springs (dips, pitches, leans) while its wheels stay down. Use it for car bodies and boards. "poses": [[0.5 or "2s", {"pitch", "roll", "yaw", "lift"}]] adds turns on the way (a manual, a kickturn, a hop); after the last one they come back to zero in 0.3 s unless "hold": true.
  Pose signs: +pitch = nose up (the nose is the +z it travels with), +yaw swings the nose to its right, +roll lifts its right side. Pitch turns about the thing's own 0 0 0; with "wheelbase" it is lifted so the lower axle stays on the ground.
  The report lists what cuts into what and wheels that hover or sink: fix every one.
  path (${PATH_KEYS.join(', ')}): {"points": [[x,y,z],...], "ease": "gravity", "wheelbase": axle distance, "up": "path" on ramps, "mode": once|bounce}. The part rides it, facing its +z along the way; model vehicles with their length along z and wheels touching y = 0. With "wheelbase" and "roll" wheels the path is the ground itself (also on ramps): do not raise it by the wheel's radius.
  "roll": wheel radius (in a part inside something with a path; axle along x).
  "floats": true (top level, needs sea; model the waterline at y 0). "hide": true for a part only used through "use".
Looks: ${lookWords()}; or {"base": word, "color": "#rrggbb", ...Material settings, "colorMap": "node.output" from "nodes"/"wires"}.
A preset as base takes color (its own color setting), roughness, bump (times the usual relief), scale (times the real pattern size), size (width of one copy, your unit) and its own setting labels (list_presets); it comes out in real size with "unit", and takes no picture maps.
Wood (oak, walnut, maple) runs along the longest side of every separate piece, tilted ones too: put boards together with add, as join makes them one piece. "Texture runs along": "x"|"y"|"z" in the look fixes one direction.
lights: { name: { ${LAMP_KEYS.join(', ')} } } (${MAX_LAMPS} at most). kind point|spot|area. brightness 1 = a white surface at a third of reach is lit like by the sun. "in": "part" makes the lamp part of that part (at/aim then in the part's own coordinates; it moves with it).
sun {from: [azimuth, height], strength 0..1, color "#rrggbb" (white; orange warms a sunrise, the disc too)}; ambient 0..1; sky studio|sunset|quarry|sunrise|beach|night|city|backdrop|none or {sky, brightness, turn}, or a cloud sky {clouds: puffy|wispy|overcast|storm|sunset, cover 0..1, wind 0..10, brightness, turn} (seen by the camera, lights the scene and mirrors in the sea; the sun in it is at sun.from; backdrop colours become its top and low sky); backdrop "#101622" or ["#top","#bottom"] behind everything. sky "backdrop" makes those colours the sky all round (top overhead, bottom at the horizon), so the sea and glossy things mirror it; with a sea that is the default when "sky" is not given.
wet: on a ground or street part with any look (presets too), 0..1 or {amount, puddles 0..1, puddleSize (your unit, 0.8 m), seed}: darker, glossier, with soft-edged mirror puddles; between laid stones (stone-setts for city paving, cobbles for round field stones) the water fills the joints first.\nwear: on a recipe part, group or use (a group's goes to its parts that have none): a word or a list, laid over the look in order: ${WEAR_WORDS.join(', ')} (grime runs under ledges, damp rises from the ground; each is sparing). Or {"kind": word, ${WEAR_KEYS.filter((k) => k !== 'kind').join(', ')}}: amount 0..1 (0.5 = usual), width and height (edge thickness) in your unit, where ${WHERE_WORDS.join('|')} or a list (all at once). 4 different places or widths per part at most. E.g. "wear": ["rust", {"kind": "dirt", "where": "low", "amount": 0.3}]
ivy: true or {${IVY_KEYS.join(', ')}} (reach, leaf in your unit): a climbing plant on that part. E.g. "ivy": {"plants": 8, "reach": 2.5, "where": "low"}\nsea {y, waves (height in your unit), color, ripples 0..1 (fine detail), wind (degrees), calm|choppy: true}; haze 0..1 or {amount, color, from}; weather "rain" or {type:"rain", amount 0..1, size (drop px), angle (degrees), splashes 0..1|false; rings on wet parts}, or "snow" or {type:"snow", amount 0..1, size (times a usual flake), wind -1..1, swirl 0..1} (3D flakes behind and before things); water "rain"|"pour" (real liquid); jelly true.
camera (${CAMERA_KEYS.join(', ')}): from [x,y,z]; to [x,y,z] or a part name (a moving part is watched), or over time {"keys": [[s, [x,y,z] or part name], ...]} (eased; a part = where it is then, so a shot can tilt up after a spirit; not with follow); lens mm (35 wide, 80 close); move [[x,y,z],..] travels on from "from"; follow "part" keeps its distance to a moving part (a "to" [x,y,z] beside it then aims that far off the part); focus [x,y,z] or a part name + blur 0..1 = depth of field (the focus follows a moving part), or fstop (2.8, 8, ...) instead of blur = the true depth of field of a full-frame camera with this lens at this distance (needs unit; close-ups blur strongly). No camera = everything except ground and sea is framed.
finish {bloom, grain 0..1, exposure stops, motionBlur 0..1 (0.5 = a film camera; many times slower to render)}; raytraced true; picture quick|good|none (with the server on your computer also best = raytraced in the background, and clip true = an mp4: both return a job for render_picture); times [0,1.5,3]; size "1280x800"; seconds; fps; save_to path.
camera.push metres toward "to" over the clip; "move" can be {points, from, to (seconds), ease smooth|linear|in|out}.
cameras {name: {from, to, lens, move, push, follow}} + cuts [[0,"wide"],[7,"feet"]] = shots (none = equal shots); each camera moves over its own shot; no focus/blur.
Light over time: sun.from, sun.strength, sun.color, ambient, backdrop, haze (amount, color), sky.brightness, finish.exposure, weather.amount, lamp brightness/color take {"keys": [[seconds, value], ...]}.
With sky "backdrop" a keyed sun.from is drawn as a disc behind the mountains (sun.disc degrees across, 0 = none). Sunrise: keys from [180,-4] to [180,12], camera looking +z.
style "psx" or {look:"psx", lines 240, bits 5, dither, wobble, warp, grain (0..1)}: retro 3D console look. A look's own "grain" 0..1 adds speckle.
Change a scene: make_scene {"change": "last" or the saved .rsmps.json / .scene.json path, ...only what differs}. Objects merge, lists are replaced, null removes: {"change":"last","lights":{"lamp":{"brightness":2}}}

EXAMPLE 1, a lit room corner with a toy car on a ramp (cm):
${JSON.stringify(ROOM_EXAMPLE)}

EXAMPLE 2, a village on a hill by the sea (m). Note how a house is built: walls with gables, roof with overhang, chimney, door, framed windows.
${JSON.stringify(VILLAGE_EXAMPLE)}`;
}
