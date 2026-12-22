/**
 * Test helper: a made-up depth map of a head and shoulders (no photo of anyone). White is near. The face is an ellipsoid with a nose, lips,
 * eye sockets and a brow that stick out only a few percent of the depth range, as a depth model gives them.
 */
const blob = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) => {
  const a = (x - cx) / rx;
  const b = (y - cy) / ry;
  return Math.exp(-a * a - b * b);
};

const dome = (x: number, y: number, cx: number, cy: number, rx: number, ry: number, base: number, rise: number) => {
  const a = (x - cx) / rx;
  const b = (y - cy) / ry;
  const d = 1 - a * a - b * b;
  return d > 0 ? base + rise * Math.sqrt(d) : 0;
};

/** Depth at a picture point; `x` and `y` are picture heights from the middle (y down). */
export function headDepth(x: number, y: number): number {
  let h = dome(x, y, 0, 0.55, 0.36, 0.33, 0.55, 0.16);
  h = Math.max(h, dome(x, y, 0, 0.17, 0.085, 0.17, 0.6, 0.12));
  let face = dome(x, y, 0, -0.08, 0.19, 0.26, 0.66, 0.22);
  if (face > 0) {
    face += 0.05 * blob(x, y, 0, -0.025, 0.026, 0.028) + 0.022 * blob(x, y, 0, -0.08, 0.016, 0.06);
    face -= 0.035 * (blob(x, y, -0.07, -0.105, 0.035, 0.024) + blob(x, y, 0.07, -0.105, 0.035, 0.024));
    face += 0.012 * (blob(x, y, -0.07, -0.105, 0.015, 0.01) + blob(x, y, 0.07, -0.105, 0.015, 0.01));
    face += 0.022 * (blob(x, y, -0.065, -0.142, 0.05, 0.015) + blob(x, y, 0.065, -0.142, 0.05, 0.015));
    face += 0.024 * blob(x, y, 0, 0.043, 0.045, 0.011) - 0.016 * blob(x, y, 0, 0.061, 0.05, 0.007) + 0.022 * blob(x, y, 0, 0.078, 0.038, 0.012);
    face += 0.018 * blob(x, y, 0, 0.13, 0.04, 0.025);
  }
  h = Math.max(h, face);
  return h > 0 ? h : 0.1;
}

/** The depth map as grey RGBA pixels for `Harness.fromFn`; `noise` adds that much per pixel noise, another one for every `frame`. */
export function headPixel(width: number, height: number, noise = 0, frame = 0): (x: number, y: number) => [number, number, number, number] {
  return (x, y) => {
    let d = headDepth((x + 0.5 - width / 2) / height, (y + 0.5) / height - 0.5);
    if (noise) {
      let s = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(frame + 1, 2246822519);
      s = Math.imul(s ^ (s >>> 13), 1274126177);
      d += noise * ((((s ^ (s >>> 16)) >>> 0) / 4294967296) * 2 - 1);
    }
    const v = Math.round(Math.min(1, Math.max(0, d)) * 255);
    return [v, v, v, 255];
  };
}
