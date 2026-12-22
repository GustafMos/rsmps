/**
 * Simulate Points: the dissolve over a loop seam (only for the frames of the seam window, see spec.ts). Every slot has its own switch
 * moment inside the window: just before it the point shrinks to size 0 and fades out, just after it it grows back as it is in frame 0.
 * At the start of the window every point is the live one, at the end every point is frame 0's. It writes into buffers of its own, so the
 * simulation's state is untouched.
 */
export const BLEND_BYTES = 16;
/** How much of the window one point takes to shrink away (and again to grow back). */
export const BLEND_FADE = 0.2;

export const BLEND = /* wgsl */ `
struct U { n: u32, seed: u32, u: f32, pad: f32 };
@group(0) @binding(0) var<uniform> P: U;
@group(0) @binding(1) var<storage, read> pos: array<vec4f>;
@group(0) @binding(2) var<storage, read> col: array<vec4f>;
@group(0) @binding(3) var<storage, read> pos0: array<vec4f>;
@group(0) @binding(4) var<storage, read> col0: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> outPos: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> outCol: array<vec4f>;
@group(0) @binding(7) var<storage, read> vel: array<vec4f>;
@group(0) @binding(8) var<storage, read> vel0: array<vec4f>;
@group(0) @binding(9) var<storage, read_write> outVel: array<vec4f>;

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

const D = ${BLEND_FADE};
/** The switch moment of this slot inside the window. */
fn moment(s: u32) -> f32 { return D + (1.0 - 2.0 * D) * f32(pcg(s ^ pcg(P.seed + 0x2545f491u)) >> 8u) / 16777216.0; }

// position + size and colour; the velocity is a second entry point (a shader may only bind 8 storage buffers)
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let s = gid.y * (nwg.x * 64u) + gid.x;
  if (s >= P.n) { return; }
  let m = moment(s);
  var p: vec4f;
  var c: vec4f;
  var k: f32;
  if (P.u < m) {
    p = pos[s]; c = col[s];
    k = clamp((m - P.u) / D, 0.0, 1.0);
  } else {
    p = pos0[s]; c = col0[s];
    k = clamp((P.u - m) / D, 0.0, 1.0);
  }
  outPos[s] = vec4f(p.xyz, p.w * k);
  outCol[s] = vec4f(c.rgb, c.a * k);
}

@compute @workgroup_size(64)
fn velocity(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let s = gid.y * (nwg.x * 64u) + gid.x;
  if (s >= P.n) { return; }
  if (P.u < moment(s)) { outVel[s] = vel[s]; } else { outVel[s] = vel0[s]; }
}
`;
