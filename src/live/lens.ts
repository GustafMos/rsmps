/**
 * A drop of mercury that follows the mouse or a finger over the pictures of a live page: it magnifies what is under it and
 * mirrors a studio at its rim. Its own small canvas, made at the first touch of a picture; it draws only while it shows.
 */
const VS = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position = vec4(p*2.-1.,0,1); }`;
const FS = `#version 300 es
precision highp float;
out vec4 O;
uniform sampler2D uImg;
uniform vec4 uL, uRect;
uniform vec2 uTail;
uniform float uTime;
float f(vec2 p){
  vec2 a = p - uL.xy;
  float ang = atan(a.y,a.x);
  float da = length(a) - uL.z*(1. + .035*sin(ang*3. + uTime*5.) + .025*sin(ang*5. - uTime*4.));
  float db = length(p - uTail) - uL.z*.42;
  float k = uL.z*.55, h = max(k - abs(da-db), 0.)/k;
  return min(da,db) - h*h*k*.25;
}
// a studio of screens that show the picture under the drop, a black horizon and two softboxes
vec3 studio(vec3 r){
  float az = atan(r.x, r.z), el = asin(clamp(r.y, -1., 1.));
  vec3 col = mix(vec3(.80,.80,.82), vec3(1.04), smoothstep(-.9, .5, el));
  float u = fract(az*.955 + uTime*.02), band = fract(el*1.7 + .35);
  float screen = step(.05, u) * step(u, .95) * step(.08, band) * step(band, .92) * step(abs(el), 1.);
  col = mix(col, clamp(textureLod(uImg, vec2(u, 1. - band), 1.).rgb*1.3 - .08, 0., 1.), screen);
  col = mix(col, vec3(.015), smoothstep(-.11,-.08,el) * (1. - smoothstep(.03,.06,el)));
  col = mix(col, vec3(1.), (1. - smoothstep(.05,.09,abs(az - .78))) * step(abs(el), .9));
  col = mix(col, vec3(.03), smoothstep(2.3,2.4,abs(az)) * (1. - smoothstep(2.65,2.75,abs(az))));
  return col;
}
void main(){
  vec2 p = gl_FragCoord.xy;
  float d = f(p);
  if (d > 14.) { O = vec4(0); return; }
  vec2 e = vec2(1.5, 0);
  vec2 g = vec2(f(p+e.xy)-f(p-e.xy), f(p+e.yx)-f(p-e.yx));
  g /= max(length(g), 1e-4);
  float slope = 1. - clamp(-d/(uL.z*.8), 0., 1.);
  vec3 n = normalize(vec3(g*slope, sqrt(max(1.-slope*slope, .03))));
  vec3 r = reflect(vec3(0,0,-1), n);
  float fre = smoothstep(.45, .96, slope);
  vec2 q = uL.xy + (p - uL.xy)*(.52 + .5*slope*slope);
  vec3 seen = vec3(1);
  vec2 uv = (q - uRect.xy)/uRect.zw; uv.y = 1. - uv.y;
  if (uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) seen = textureLod(uImg, uv, 0.).rgb;
  vec3 col = mix(seen, clamp(studio(r), 0., 1.), fre);
  col += vec3(.9)*smoothstep(.985, .998, dot(r, normalize(vec3(-.45,.6,.65))));
  float a = clamp(.5 - d, 0., 1.);
  float sh = .22*exp(-max(f(p + vec2(-6,12)),0.)/6.);
  O = vec4(clamp(col,0.,1.)*a, a) + vec4(0,0,0,sh)*(1.-a);
}`;

export interface Lens {
  destroy(): void;
}

/** Follow the pointer over `.pl-page img` and `.pl-tile` inside `root`. */
export function mountLens(root: HTMLElement): Lens {
  const doc = root.ownerDocument;
  const view = doc.defaultView!;
  let canvas: HTMLCanvasElement | null = null;
  let gl: WebGL2RenderingContext | null = null;
  let where: Record<'uL' | 'uRect' | 'uTail' | 'uTime', WebGLUniformLocation | null>;
  const s = { on: false, a: 0, va: 0, x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, qx: 0, qy: 0 };
  let image: HTMLImageElement | null = null;
  let loaded = '';
  let raf = 0;
  let last = 0;

  function make(): boolean {
    if (canvas) return !!gl;
    canvas = doc.createElement('canvas');
    canvas.className = 'pl-lens';
    canvas.setAttribute('aria-hidden', 'true');
    root.append(canvas);
    gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return false;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return !!(gl = null);
    gl.useProgram(program);
    const at = (n: string) => gl!.getUniformLocation(program, n);
    where = { uL: at('uL'), uRect: at('uRect'), uTail: at('uTail'), uTime: at('uTime') };
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return true;
  }

  function tick(now: number): void {
    raf = 0;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60);
    last = now;
    s.va += (((s.on ? 1 : 0) - s.a) * 150 - s.va * 14) * dt;
    s.a = Math.max(0, s.a + s.va * dt);
    s.vx += ((s.tx - s.x) * 160 - s.vx * 17) * dt;
    s.vy += ((s.ty - s.y) * 160 - s.vy * 17) * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.qx += (s.x - s.qx) * Math.min(1, dt * 9);
    s.qy += (s.y - s.qy) * Math.min(1, dt * 9);
    if (!gl || !canvas) return;
    // its page was left
    if (image && !image.closest('.pl-page.pl-on')) {
      s.on = false;
      s.a = s.va = 0;
    }
    const box = root.getBoundingClientRect();
    const k = Math.min(1.5, view.devicePixelRatio || 1);
    const w = Math.round(box.width * k);
    const h = Math.round(box.height * k);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if ((s.a < 0.02 && !s.on) || !image?.complete || !image.naturalWidth) {
      if (s.on) raf = view.requestAnimationFrame(tick);
      else last = 0;
      return;
    }
    if (loaded !== image.currentSrc) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      loaded = image.currentSrc;
    }
    const r = image.getBoundingClientRect();
    const radius = (box.width <= 700 ? 54 : 78) * s.a * k;
    const local = (x: number, y: number): [number, number] => [(x - box.left) * k, h - (y - box.top) * k];
    const [x, y] = local(s.x, s.y);
    const [qx, qy] = local(s.qx, s.qy);
    const [left, bottom] = local(r.left, r.bottom);
    gl.viewport(0, 0, w, h);
    gl.uniform4f(where.uL, x, y, radius, 0);
    gl.uniform4f(where.uRect, left, bottom, r.width * k, r.height * k);
    gl.uniform2f(where.uTail, qx, qy);
    gl.uniform1f(where.uTime, now / 1000);
    const m = radius * 1.6;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.max(0, (Math.min(x, qx) - m) | 0), Math.max(0, (Math.min(y, qy) - m) | 0), Math.max(1, (Math.abs(x - qx) + 2 * m) | 0), Math.max(1, (Math.abs(y - qy) + 2 * m) | 0));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    raf = view.requestAnimationFrame(tick);
  }
  const wake = () => {
    if (!raf) raf = view.requestAnimationFrame(tick);
  };

  const move = (e: PointerEvent) => {
    const el = (e.target as Element).closest?.('.pl-page img, .pl-tile, .pl-thumb');
    const found = el ? (el.tagName === 'IMG' ? (el as HTMLImageElement) : el.querySelector('img')) : null;
    // a row of the index is for tapping: only a mouse gets the drop there
    const row = !!el && el.tagName !== 'IMG';
    s.on = !!found && !(row && e.pointerType === 'touch') && make();
    if (s.on) {
      image = found;
      s.tx = e.clientX;
      // above a finger, not under it
      s.ty = e.clientY - (e.pointerType === 'touch' ? 78 : 0);
      if (s.a < 0.05) {
        s.x = s.qx = s.tx;
        s.y = s.qy = s.ty;
      }
    }
    if (s.on || s.a > 0.02) wake();
  };
  const off = (e?: Event) => {
    if (e?.type === 'pointerup' && (e as PointerEvent).pointerType !== 'touch') return;
    s.on = false;
    if (s.a > 0.02) wake();
  };
  const scroll = () => {
    if (view.matchMedia('(pointer: coarse)').matches) off();
    else if (s.a > 0.02) wake();
  };
  root.addEventListener('pointermove', move, { passive: true });
  root.addEventListener('pointerdown', move, { passive: true });
  root.addEventListener('pointerup', off, { passive: true });
  root.addEventListener('pointercancel', off, { passive: true });
  root.addEventListener('pointerleave', off, { passive: true });
  root.addEventListener('scroll', scroll, { passive: true, capture: true });
  return {
    destroy() {
      view.cancelAnimationFrame(raf);
      canvas?.remove();
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerdown', move);
      root.removeEventListener('pointerup', off);
      root.removeEventListener('pointercancel', off);
      root.removeEventListener('pointerleave', off);
      root.removeEventListener('scroll', scroll, { capture: true });
    },
  };
}
