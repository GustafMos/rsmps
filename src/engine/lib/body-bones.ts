/**
 * A body pose as bones of fixed lengths (the mannequin's): blending two poses blends the bone DIRECTIONS, so no arm or leg gets
 * shorter halfway, and two-bone reaching (a foot onto its step, a palm onto the belly). Points are in the character's own frame
 * (faces +z, its left at +x), metres, centred between the hip joints.
 */
export type P3 = [number, number, number];
export type Points = P3[];

export const add = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: P3, k: number): P3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: P3): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: P3): P3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const mix = (a: P3, b: P3, k: number): P3 => add(a, mul(sub(b, a), k));
const mid = (a: P3, b: P3): P3 => mix(a, b, 0.5);

/** child point, parent: 'root' = between the hips, 'chest' = between the shoulders; and the bone's length. Parents come first. */
const BONES: [number, number | 'root' | 'chest', number][] = [
  [23, 'root', 0.085], [24, 'root', 0.085],
  [11, 'root', Math.hypot(0.19, 0.48)], [12, 'root', Math.hypot(0.19, 0.48)],
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i): [number, 'chest', number] => [i, 'chest', 0]),
  [13, 11, 0.29], [14, 12, 0.29], [15, 13, 0.26], [16, 14, 0.26],
  [17, 15, 0.0712], [18, 16, 0.0712], [19, 15, 0.0908], [20, 16, 0.0908], [21, 15, 0.0583], [22, 16, 0.0583],
  [25, 23, 0.42], [26, 24, 0.42], [27, 25, 0.41], [28, 26, 0.41],
  [31, 27, 0.2], [32, 28, 0.2], [29, 27, 0.0721], [30, 28, 0.0721],
];

const chestOf = (p: Points): P3 => mid(p[11], p[12]);

/** `a` blended toward `b` (0..1) bone by bone, every bone at the mannequin's length. `blendBones(a, a, 0)` just sets the lengths. */
export function blendBones(a: Points, b: Points, k: number): Points {
  const rootA = mid(a[23], a[24]), rootB = mid(b[23], b[24]);
  const out: Points = new Array(33);
  let chest: P3 | null = null;
  for (const [child, parent, length] of BONES) {
    const from = (p: Points, root: P3): P3 => sub(p[child], parent === 'root' ? root : parent === 'chest' ? chestOf(p) : p[parent]);
    const va = from(a, rootA), vb = from(b, rootB);
    const dir = unit(mix(unit(va), unit(vb), k));
    // the head's points keep their own distances from the shoulders (they are a face, not one bone)
    const l = length || len(va) + (len(vb) - len(va)) * k;
    if (parent === 'chest') chest ??= chestOf(out);
    const origin: P3 = parent === 'root' ? [0, 0, 0] : parent === 'chest' ? chest! : out[parent];
    out[child] = add(origin, mul(dir, l));
  }
  return out;
}

/** Turns `v` about a unit axis by `angle` radians. */
export function turn(v: P3, axis: P3, angle: number): P3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  const x: P3 = [axis[1] * v[2] - axis[2] * v[1], axis[2] * v[0] - axis[0] * v[2], axis[0] * v[1] - axis[1] * v[0]];
  return add(add(mul(v, c), mul(x, s)), mul(axis, dot(axis, v) * (1 - c)));
}

/**
 * Two bones from `root` to reach `target`: where the middle joint and the end go. The joint bends toward `pole`; a target out of reach
 * is reached for, straight.
 */
export function reach(root: P3, target: P3, upper: number, lower: number, pole: P3): { joint: P3; end: P3 } {
  const to = sub(target, root);
  const dir = unit(to);
  const d = Math.min(Math.max(len(to), Math.abs(upper - lower) + 1e-3), upper + lower - 1e-4);
  const along = (upper * upper - lower * lower + d * d) / (2 * d);
  const across = Math.sqrt(Math.max(0, upper * upper - along * along));
  const side = unit(sub(pole, mul(dir, dot(pole, dir))));
  return { joint: add(root, add(mul(dir, along), mul(side, across))), end: add(root, mul(dir, d)) };
}
