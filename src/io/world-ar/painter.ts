/**
 * What the World AR view draws with: WebGL, because that is the only thing a WebXR session on a phone shows (the app's own renderer
 * is WebGPU, and the WebXR-WebGPU binding is not shipped: it is behind a flag in Chromium in November 2026). The browser puts the
 * camera picture behind this framebuffer by itself; wherever the framebuffer stays transparent, the room shows.
 *
 * Everything drawn is a rectangle given by its four corners in the room: the object's picture, and the ring that marks a surface.
 * The picture comes from the node graph and gets here in one of two ways (engine-source.ts picks by testing): the browser copies the
 * WebGPU canvas into a WebGL texture (fast where the two share memory), or the pixels are read back and uploaded (works everywhere).
 *
 * Colours are premultiplied by alpha everywhere: the engine's pictures are, a WebXR layer expects it, and so the blend is
 * ONE, ONE_MINUS_SRC_ALPHA.
 *
 * UNTESTED ON A REAL AR DEVICE. Checked against a plain WebGL canvas in desktop Chromium only.
 */
import type { Vec3 } from '../../engine/lib/motion-math';
import { CARD_ALPHA, PAGE_SIZE, CardSet } from '../../engine/lib/scan-cards';
import type { Corners } from '../../engine/lib/xr-math';
import type { ArPainter } from './loop';
import { copyToGrab } from './scan-grab';
import type { ScanGrab } from './scan-session';
import type { GrantedFeatures, XrLayerLike, XrSessionLike, XrViewLike, XrViewportLike } from './xr-api';

type GL = WebGLRenderingContext | WebGL2RenderingContext;

const VERT = `
attribute vec3 aPos;
attribute vec2 aUv;
uniform mat4 uViewProjection;
varying vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = uViewProjection * vec4(aPos, 1.0);
}`;

const FRAG = `
precision mediump float;
uniform sampler2D uTex;
uniform float uOpacity;
uniform int uMode;
varying vec2 vUv;
void main() {
  if (uMode == 1) {
    // the ring: a white band with a dark rim so it shows on light and dark floors, and a dot in the middle
    float r = length(vUv - 0.5) * 2.0;
    float band = smoothstep(0.70, 0.76, r) * (1.0 - smoothstep(0.92, 0.98, r));
    float rim = smoothstep(0.62, 0.70, r) * (1.0 - smoothstep(0.98, 1.0, r));
    float dot = 1.0 - smoothstep(0.07, 0.11, r);
    float white = max(band, dot);
    float a = max(white, rim * 0.55);
    gl_FragColor = vec4(vec3(white), a) * uOpacity;
  } else {
    gl_FragColor = texture2D(uTex, vUv) * uOpacity;
  }
}`;

/** Coloured geometry (the scan's coverage dome): one colour per vertex, already premultiplied by alpha. */
const MESH_VERT = `
attribute vec3 aPos;
attribute vec4 aCol;
uniform mat4 uViewProjection;
varying vec4 vCol;
void main() {
  vCol = aCol;
  gl_Position = uViewProjection * vec4(aPos, 1.0);
}`;
const MESH_FRAG = `
precision mediump float;
varying vec4 vCol;
void main() {
  gl_FragColor = vCol;
}`;

/**
 * The scan's photo cards: one instanced draw per atlas page. Per card (one instance): position, the picture's right and up axes, half
 * width and height, the rectangle of its thumbnail in the page, and a hue for cards without a picture. The corner geometry is shared:
 * 6 vertices for the card (aGeo.w = 0, x and y in -1..1) and 6 for a thin spike along the way the phone looked (aGeo.w = 1, in metres).
 * A card fades out within about 35 cm of the phone (so the photo just taken does not cover the screen) and is dimmer seen from behind.
 */
const CARD_VERT = `
attribute vec4 aGeo;
attribute vec3 aPos;
attribute vec3 aAx;
attribute vec3 aAy;
attribute vec2 aHalf;
attribute vec4 aUv;
attribute float aHue;
uniform mat4 uViewProjection;
uniform vec3 uEye;
varying vec2 vUv;
varying vec2 vLocal;
varying float vKind;
varying float vFade;
varying float vBack;
varying float vHue;
void main() {
  vec3 az = cross(aAx, aAy);
  vec3 world;
  vKind = aGeo.w;
  vLocal = aGeo.xy;
  vUv = vec2(0.0);
  if (aGeo.w < 0.5) {
    world = aPos + aAx * (aGeo.x * aHalf.x) + aAy * (aGeo.y * aHalf.y);
    vUv = vec2(mix(aUv.x, aUv.z, aGeo.x * 0.5 + 0.5), mix(aUv.w, aUv.y, aGeo.y * 0.5 + 0.5));
  } else {
    world = aPos + aAx * aGeo.x + aAy * aGeo.y - az * aGeo.z;
  }
  vec3 toEye = uEye - aPos;
  vFade = smoothstep(0.15, 0.35, length(toEye));
  vBack = dot(az, toEye) < 0.0 ? 1.0 : 0.0;
  vHue = aHue;
  gl_Position = uViewProjection * vec4(world, 1.0);
}`;
const CARD_FRAG = `
precision mediump float;
uniform sampler2D uTex;
uniform float uAlpha;
uniform float uPlain;
varying vec2 vUv;
varying vec2 vLocal;
varying float vKind;
varying float vFade;
varying float vBack;
varying float vHue;
void main() {
  if (vKind > 0.5) {
    float s = 0.85 * vFade;
    gl_FragColor = vec4(vec3(1.0, 0.8, 0.2) * s, s);
    return;
  }
  vec3 plain = 0.55 + 0.35 * vec3(sin(6.2832 * vHue), sin(6.2832 * vHue + 2.094), sin(6.2832 * vHue + 4.188));
  vec3 rgb = plain;
  if (uPlain < 0.5) {
    vec4 t = texture2D(uTex, vUv);
    if (t.a > 0.5) rgb = t.rgb;
  }
  float edge = step(0.9, max(abs(vLocal.x), abs(vLocal.y)));
  rgb = mix(rgb, vec3(1.0), edge * 0.8);
  rgb *= mix(1.0, 0.6, vBack);
  float a = uAlpha * vFade;
  gl_FragColor = vec4(rgb * a, a);
}`;
/** x y z-length w for the 12 vertices of one card: two triangles of picture, then two thin triangles of spike (the second across the first). */
const CARD_GEO = new Float32Array([
  -1, -1, 0, 0, 1, -1, 0, 0, 1, 1, 0, 0, -1, -1, 0, 0, 1, 1, 0, 0, -1, 1, 0, 0,
  -0.009, 0, 0, 1, 0.009, 0, 0, 1, 0, 0, 0.18, 1, 0, -0.009, 0, 1, 0, 0.009, 0, 1, 0, 0, 0.18, 1,
]);
const CARD_STRIDE = 64;

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
/** Longest side of the camera picture kept for the clip. */
export const CAMERA_MAX_SIDE = 1280;

function compile(gl: GL, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('WebGL could not create a shader.');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`WebGL shader: ${gl.getShaderInfoLog(sh) ?? 'failed'}`);
  return sh;
}

/** Raw Camera Access: `new XRWebGLBinding(session, gl)`. */
export interface CameraBinding {
  getCameraImage(camera: unknown): WebGLTexture | null;
}

export class GlPainter implements ArPainter {
  private program: WebGLProgram;
  private buffer: WebGLBuffer;
  private tex: WebGLTexture;
  private loc: { pos: number; uv: number; vp: WebGLUniformLocation | null; tex: WebGLUniformLocation | null; opacity: WebGLUniformLocation | null; mode: WebGLUniformLocation | null };
  private data = new Float32Array(20);
  private meshProgram: WebGLProgram | null = null;
  private meshBuffers = new Map<Float32Array, WebGLBuffer>();
  private meshLoc: { pos: number; col: number; vp: WebGLUniformLocation | null } | null = null;
  private cards: {
    program: WebGLProgram;
    geo: WebGLBuffer;
    inst: WebGLBuffer;
    a: Record<'geo' | 'pos' | 'ax' | 'ay' | 'half' | 'uv' | 'hue', number>;
    u: Record<'vp' | 'eye' | 'tex' | 'alpha' | 'plain', WebGLUniformLocation | null>;
    pages: (WebGLTexture | null)[];
    ext: ANGLE_instanced_arrays | null;
  } | null = null;
  private cardsOff = false;
  /** Instance data bytes uploaded last frame (the readout and the tests). */
  cardBytes = 0;
  private hasPicture = false;
  private cameraSize: { width: number; height: number; maxSide: number } | null = null;
  /** Set once camera access is known to work in this session. */
  binding: CameraBinding | null = null;

  constructor(readonly gl: GL) {
    const program = gl.createProgram();
    const buffer = gl.createBuffer();
    const tex = gl.createTexture();
    if (!program || !buffer || !tex) throw new Error('WebGL could not be set up for the AR view.');
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`WebGL program: ${gl.getProgramInfoLog(program) ?? 'failed'}`);
    this.program = program;
    this.buffer = buffer;
    this.tex = tex;
    this.loc = {
      pos: gl.getAttribLocation(program, 'aPos'),
      uv: gl.getAttribLocation(program, 'aUv'),
      vp: gl.getUniformLocation(program, 'uViewProjection'),
      tex: gl.getUniformLocation(program, 'uTex'),
      opacity: gl.getUniformLocation(program, 'uOpacity'),
      mode: gl.getUniformLocation(program, 'uMode'),
    };
    gl.bindTexture(gl.TEXTURE_2D, tex);
    // the picture is any size (not a power of two) and shown about 1:1: no mipmaps, no repeat
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  begin(framebuffer: unknown, viewport: XrViewportLike): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, (framebuffer as WebGLFramebuffer | null) ?? null);
    gl.viewport(viewport.x, viewport.y, viewport.width, viewport.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE); // a card is seen from behind too
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /**
   * One rectangle. Corners: bottom-left, bottom-right, top-left, top-right. `topV` is the texture row that is the TOP of the picture:
   * 0 for pictures uploaded here (their first row is the top), 1 for textures in OpenGL's own orientation.
   */
  private quad(corners: Corners, viewProjection: Float32Array, mode: number, opacity: number, texture: WebGLTexture | null, topV: number, uvScale = 1): void {
    const gl = this.gl;
    const d = this.data;
    const uv = [0, 1 - topV, 1, 1 - topV, 0, topV, 1, topV];
    if (uvScale !== 1) for (let i = 0; i < 8; i++) uv[i] = 0.5 + (uv[i] - 0.5) * uvScale; // the middle part of the picture only
    for (let i = 0; i < 4; i++) {
      d[i * 5] = corners[i][0];
      d[i * 5 + 1] = corners[i][1];
      d[i * 5 + 2] = corners[i][2];
      d[i * 5 + 3] = uv[i * 2];
      d[i * 5 + 4] = uv[i * 2 + 1];
    }
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.loc.pos);
    gl.vertexAttribPointer(this.loc.pos, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(this.loc.uv);
    gl.vertexAttribPointer(this.loc.uv, 2, gl.FLOAT, false, 20, 12);
    gl.uniformMatrix4fv(this.loc.vp, false, viewProjection);
    gl.uniform1f(this.loc.opacity, opacity);
    gl.uniform1i(this.loc.mode, mode);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture ?? this.tex);
    gl.uniform1i(this.loc.tex, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /**
   * Coloured triangles and lines in the room (premultiplied colours, 7 floats per vertex: x y z r g b a). Made on first use. The scan builds
   * each mesh once and hands the same array back every frame until something it shows changes, so an array is sent to the GPU once (kept by
   * identity, the 12 newest kept) and later frames only draw it.
   */
  mesh(m: { tris: Float32Array; lines: Float32Array }, viewProjection: Float32Array): void {
    const gl = this.gl;
    if (!this.meshProgram) {
      const program = gl.createProgram();
      if (!program) return;
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, MESH_VERT));
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, MESH_FRAG));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`WebGL program: ${gl.getProgramInfoLog(program) ?? 'failed'}`);
      this.meshProgram = program;
      this.meshLoc = { pos: gl.getAttribLocation(program, 'aPos'), col: gl.getAttribLocation(program, 'aCol'), vp: gl.getUniformLocation(program, 'uViewProjection') };
    }
    const loc = this.meshLoc!;
    gl.useProgram(this.meshProgram);
    gl.uniformMatrix4fv(loc.vp, false, viewProjection);
    for (const [data, mode] of [[m.tris, gl.TRIANGLES], [m.lines, gl.LINES]] as [Float32Array, number][]) {
      if (!data.length) continue;
      let buf = this.meshBuffers.get(data);
      if (!buf) {
        buf = gl.createBuffer();
        if (!buf) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        this.meshBuffers.set(data, buf);
        // a Map keeps its order of insertion: the first key is the oldest
        while (this.meshBuffers.size > 12) {
          const [oldKey, oldBuf] = this.meshBuffers.entries().next().value as [Float32Array, WebGLBuffer];
          gl.deleteBuffer(oldBuf);
          this.meshBuffers.delete(oldKey);
        }
      } else gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc.pos);
      gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(loc.col);
      gl.vertexAttribPointer(loc.col, 4, gl.FLOAT, false, 28, 12);
      gl.drawArrays(mode, 0, data.length / 7);
    }
    gl.disableVertexAttribArray(loc.col);
  }

  private cardGl(): NonNullable<GlPainter['cards']> | null {
    if (this.cards) return this.cards;
    if (this.cardsOff) return null;
    const gl = this.gl;
    try {
      const gl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      const ext = gl2 ? null : (gl as WebGLRenderingContext).getExtension('ANGLE_instanced_arrays');
      if (!gl2 && !ext) throw new Error('no instancing');
      const program = gl.createProgram();
      const geo = gl.createBuffer();
      const inst = gl.createBuffer();
      if (!program || !geo || !inst) throw new Error('no buffers');
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, CARD_VERT));
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, CARD_FRAG));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('link');
      gl.bindBuffer(gl.ARRAY_BUFFER, geo);
      gl.bufferData(gl.ARRAY_BUFFER, CARD_GEO, gl.STATIC_DRAW);
      const at = (n: string) => gl.getAttribLocation(program, n);
      const un = (n: string) => gl.getUniformLocation(program, n);
      this.cards = {
        program,
        geo,
        inst,
        a: { geo: at('aGeo'), pos: at('aPos'), ax: at('aAx'), ay: at('aAy'), half: at('aHalf'), uv: at('aUv'), hue: at('aHue') },
        u: { vp: un('uViewProjection'), eye: un('uEye'), tex: un('uTex'), alpha: un('uAlpha'), plain: un('uPlain') },
        pages: [],
        ext,
      };
      return this.cards;
    } catch {
      this.cardsOff = true; // a phone that cannot do this simply shows no cards; the scan itself is unaffected
      return null;
    }
  }

  /** The texture of an atlas page, made (empty) the first time it is needed: 768 x 768, 2.3 MB. */
  private cardPage(c: NonNullable<GlPainter['cards']>, page: number): WebGLTexture | null {
    const gl = this.gl;
    if (c.pages[page]) return c.pages[page];
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, PAGE_SIZE, PAGE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    c.pages[page] = tex;
    return tex;
  }

  /**
   * Draw the scan's photo cards: first the thumbnails that arrived since the last frame go into their cells (at most four a frame), then one
   * instanced draw per page of the atlas and one for the plain cards. Costs no more than a handful of draw calls however many cards there are.
   */
  photoCards(set: CardSet, viewProjection: Float32Array, eye: Vec3): void {
    const c = this.cardGl();
    if (!c) return void set.takeUploads(1000);
    const gl = this.gl;
    try {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      for (const up of set.takeUploads(4)) {
        const tex = this.cardPage(c, up.page);
        if (!tex) continue;
        const o = CardSet.cellOrigin(up.slot);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        const d = up.thumb.data;
        gl.texSubImage2D(gl.TEXTURE_2D, 0, o.x, o.y, up.thumb.w, up.thumb.h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(d.buffer, d.byteOffset, up.thumb.w * up.thumb.h * 4));
      }
      const lists = set.drawLists();
      gl.useProgram(c.program);
      gl.uniformMatrix4fv(c.u.vp, false, viewProjection);
      gl.uniform3f(c.u.eye, eye[0], eye[1], eye[2]);
      gl.uniform1f(c.u.alpha, CARD_ALPHA);
      gl.uniform1i(c.u.tex, 0);
      gl.activeTexture(gl.TEXTURE0);
      const a = c.a;
      const divisor = (loc: number, n: number) => (c.ext ? c.ext.vertexAttribDivisorANGLE(loc, n) : (gl as WebGL2RenderingContext).vertexAttribDivisor(loc, n));
      const draw = (n: number) => (c.ext ? c.ext.drawArraysInstancedANGLE(gl.TRIANGLES, 0, 12, n) : (gl as WebGL2RenderingContext).drawArraysInstanced(gl.TRIANGLES, 0, 12, n));
      gl.bindBuffer(gl.ARRAY_BUFFER, c.geo);
      gl.enableVertexAttribArray(a.geo);
      gl.vertexAttribPointer(a.geo, 4, gl.FLOAT, false, 16, 0);
      divisor(a.geo, 0);
      const per: [number, number, number][] = [
        [a.pos, 3, 0],
        [a.ax, 3, 12],
        [a.ay, 3, 24],
        [a.half, 2, 36],
        [a.uv, 4, 44],
        [a.hue, 1, 60],
      ];
      let bytes = 0;
      lists.forEach((l, i) => {
        if (!l.count) return;
        const plain = i === lists.length - 1;
        gl.uniform1f(c.u.plain, plain ? 1 : 0);
        gl.bindTexture(gl.TEXTURE_2D, plain ? this.tex : this.cardPage(c, i));
        gl.bindBuffer(gl.ARRAY_BUFFER, c.inst);
        gl.bufferData(gl.ARRAY_BUFFER, l.data.subarray(0, l.count * 16), gl.DYNAMIC_DRAW);
        bytes += l.count * CARD_STRIDE;
        for (const [loc, size, off] of per) {
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, size, gl.FLOAT, false, CARD_STRIDE, off);
          divisor(loc, 1);
        }
        draw(l.count);
        gl.bindBuffer(gl.ARRAY_BUFFER, c.geo);
        gl.vertexAttribPointer(a.geo, 4, gl.FLOAT, false, 16, 0);
      });
      this.cardBytes = bytes;
      // leave the attributes the way the other programs expect them
      for (const [loc] of per) {
        divisor(loc, 0);
        gl.disableVertexAttribArray(loc);
      }
      gl.disableVertexAttribArray(a.geo);
    } catch {
      this.cardsOff = true; // never let a card break the AR frame
    }
  }

  /**
   * A photo for the scan: the camera picture of this frame at up to `maxSide` pixels on its longer side (never larger than the camera's
   * own picture), copied into a canvas of its own right now, because the browser's camera texture only lives inside the frame
   * callback. Null when the camera picture is not there.
   */
  still(view: XrViewLike, maxSide: number): ScanGrab | null {
    const c = this.camera(view, maxSide) as HTMLCanvasElement | OffscreenCanvas | null;
    return c ? copyToGrab(c) : null;
  }

  picture(corners: Corners, viewProjection: Float32Array, opacity: number): void {
    if (this.hasPicture) this.quad(corners, viewProjection, 0, opacity, this.tex, 0);
  }

  ring(corners: Corners, viewProjection: Float32Array): void {
    this.quad(corners, viewProjection, 1, 1, null, 0);
  }

  /** The object's picture as premultiplied RGBA bytes, first row = top. */
  uploadPixels(bytes: Uint8Array | Uint8ClampedArray, width: number, height: number): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); // the bytes are premultiplied already
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    this.hasPicture = true;
  }

  /** The object's picture straight from the WebGPU canvas it was drawn into (premultiplied alpha). */
  uploadCanvas(canvas: TexImageSource): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    // ask for premultiplied data: with this off the browser would divide the canvas's colours by alpha on the way in
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.hasPicture = true;
  }

  /**
   * Read back a few pixels of the picture texture (x, y from the top-left of the picture, premultiplied RGBA). Only used once per
   * session, to find out whether copying from the WebGPU canvas really delivers the picture on this device.
   */
  readPicture(points: [number, number][], height: number): number[][] {
    const gl = this.gl;
    const fb = gl.createFramebuffer();
    const prev = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    const px = new Uint8Array(4);
    const out: number[][] = [];
    void height;
    for (const [x, y] of points) {
      // row 0 of the texture is the top of the picture (nothing was flipped on upload), and readPixels counts rows from row 0
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      out.push([...px]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, prev);
    gl.deleteFramebuffer(fb);
    return out;
  }

  /**
   * The camera picture of this frame, drawn into the WebGL context's own canvas so the clip recorder can read it. Only with camera
   * access. ASSUMPTION (could not be checked without a device): the camera texture is in OpenGL's orientation, its row 0 at the
   * bottom of the picture. If recorded clips come out upside down, `CAMERA_TOP_V` below is the one thing to change.
   */
  camera(view: XrViewLike, maxSide: number = CAMERA_MAX_SIDE): unknown | null {
    const gl = this.gl;
    const cam = view.camera;
    if (!this.binding || !cam || !cam.width || !cam.height) return null;
    const texture = this.binding.getCameraImage(cam);
    if (!texture) return null;
    const canvas = gl.canvas as HTMLCanvasElement | OffscreenCanvas;
    if (!this.cameraSize || this.cameraSize.width !== cam.width || this.cameraSize.height !== cam.height || this.cameraSize.maxSide !== maxSide) {
      this.cameraSize = { width: cam.width, height: cam.height, maxSide };
      const k = Math.min(1, maxSide / Math.max(cam.width, cam.height));
      canvas.width = Math.max(2, Math.floor((cam.width * k) / 2) * 2);
      canvas.height = Math.max(2, Math.floor((cam.height * k) / 2) * 2);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND);
    this.quad([[-1, -1, 0], [1, -1, 0], [-1, 1, 0], [1, 1, 0]], IDENTITY, 0, 1, texture, CAMERA_TOP_V);
    gl.enable(gl.BLEND);
    return canvas;
  }

  /**
   * Digital zoom: the camera picture of this frame drawn over the whole of the XR layer (the framebuffer and viewport `begin` set),
   * its middle 1/zoom of each side stretched to fill it. The same camera texture as `camera`, so it lines up the way the clip does.
   * ASSUMPTION (needs a device): the camera image has the shape of the screen and shows the same view as the system passthrough, so
   * the zoomed picture and the object (projected with the same factor) agree. False when the camera picture is not there.
   */
  backdrop(view: XrViewLike, zoom: number): boolean {
    const gl = this.gl;
    const cam = view.camera;
    if (!this.binding || !cam || !cam.width || !cam.height) return false;
    const texture = this.binding.getCameraImage(cam);
    if (!texture) return false;
    gl.disable(gl.BLEND);
    this.quad([[-1, -1, 0], [1, -1, 0], [-1, 1, 0], [1, 1, 0]], IDENTITY, 0, 1, texture, CAMERA_TOP_V, 1 / Math.max(1, zoom));
    gl.enable(gl.BLEND);
    return true;
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteTexture(this.tex);
    gl.deleteBuffer(this.buffer);
    gl.deleteProgram(this.program);
    if (this.meshProgram) gl.deleteProgram(this.meshProgram);
    for (const b of this.meshBuffers.values()) gl.deleteBuffer(b);
    this.meshBuffers.clear();
    if (this.cards) {
      gl.deleteProgram(this.cards.program);
      gl.deleteBuffer(this.cards.geo);
      gl.deleteBuffer(this.cards.inst);
      for (const t of this.cards.pages) if (t) gl.deleteTexture(t);
      this.cards = null;
    }
  }
}

/** Which texture row of the browser's camera picture is the top of the picture. See `GlPainter.camera`. */
export const CAMERA_TOP_V = 1;

/** A WebGL context an AR session can draw with, on a canvas of its own that is never shown. */
export function createXrGl(canvas: HTMLCanvasElement): GL | null {
  const attrs = { xrCompatible: true, alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false };
  return (canvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null) ?? (canvas.getContext('webgl', attrs) as WebGLRenderingContext | null);
}

type XrGlobals = {
  XRWebGLLayer?: new (session: unknown, gl: unknown) => XrLayerLike;
  XRWebGLBinding?: new (session: unknown, gl: unknown) => CameraBinding;
};

/**
 * The browser's painter for an open AR session: a WebGL context of its own, the session's base layer and, when the camera picture was
 * granted, the binding that hands it over. Shared by the World AR view and the phone page's 3D scan (neither needs anything else).
 */
export async function makeBrowserXrPainter(session: XrSessionLike, features: GrantedFeatures, onLost?: () => void): Promise<{ painter: GlPainter; layer: XrLayerLike; dispose(): void }> {
  const g = (typeof window === 'undefined' ? {} : window) as unknown as XrGlobals;
  const canvas = document.createElement('canvas');
  const gl = createXrGl(canvas);
  if (!gl || !g.XRWebGLLayer) throw new Error('This browser could not make a WebGL view for AR.');
  // already asked for at creation; older browsers want it said again, and it is harmless where it is not needed
  await (gl as unknown as { makeXRCompatible?: () => Promise<void> }).makeXRCompatible?.();
  const layer = new g.XRWebGLLayer(session, gl);
  await session.updateRenderState({ baseLayer: layer });
  const painter = new GlPainter(gl);
  // a lost context cannot be drawn into again: the view closes with the reason instead of showing a frozen or empty picture
  canvas.addEventListener('webglcontextlost', () => onLost?.());
  if (features.cameraAccess && g.XRWebGLBinding) {
    try {
      painter.binding = new g.XRWebGLBinding(session, gl);
    } catch {
      painter.binding = null; // granted on paper only: the take is motion only
    }
  }
  return { painter, layer, dispose: () => painter.dispose() };
}
