/**
 * Into the video: the picture breaks into discs, the camera flies into the cloud while the player loads unseen behind it,
 * and the discs open like curtains on the film standing in a dark hall. Stop closes them again and flies back out.
 */
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aUv; layout(location=1) in vec4 aR;
uniform vec2 uRes,uCells; uniform vec4 uBox,uFrame; uniform float uA,uOpen,uDim,uTime,uOff,uTall;
uniform sampler2D uTex;
out vec3 vCol; out vec2 vP; out float vR,vSoft,vAl;
void main(){
  vec2 corner=vec2((gl_VertexID&1)*2-1,(gl_VertexID>>1)*2-1);
  float zc=fract(aR.z+uOff);
  float per=mix(.42,2.6,zc*zc);
  float m=min(uRes.x,uRes.y)*mix(1.,1.3,uTall);
  float ta=clamp(uA*1.4-aR.x*.4,0.,1.); ta=ta*ta*(3.-2.*ta);
  vec2 c=uRes*.5;
  vec2 drift=vec2(sin(uTime*.23+aR.w*6.28),cos(uTime*.19+aR.y*6.28))*m*.018;
  vec2 cloud=c+(aUv-.5+(aR.xy-.5)*.2)*uRes*1.12*mix(.82,1.2,per/2.6)+drift;
  float R=m*(.026+.03*aR.w*aR.w)*per;
  vec2 flat_=uBox.xy+aUv*uBox.zw;
  float rf=max(uBox.z/uCells.x,uBox.w/uCells.y)*.72;
  vec2 s=mix(flat_,cloud,ta);
  float r=mix(rf,R,ta);
  vec2 fc=uFrame.xy+uFrame.zw*.5;
  float ax=uTall>.5?s.y-fc.y:s.x-fc.x;
  float span=uTall>.5?uRes.y:uRes.x;
  float e=clamp((uOpen-abs(ax)/span*.8)/.55,0.,1.); e=1.-pow(1.-e,3.);
  float side=ax<0.?-1.:1.;
  if(abs(ax)<.001) side=aR.y<.5?-1.:1.;
  float half_=(uTall>.5?uFrame.w:uFrame.z)*.5;
  float room=max(span*.5-half_,m*.12);
  float goal=side*(half_+r*1.05+mix(aR.y*aR.y,aR.y,.65)*room*1.1);
  float na=side*ax<side*goal?mix(ax,goal,e):ax;
  if(uTall>.5) s.y=fc.y+na; else s.x=fc.x+na;
  float keep=step(aR.x,.42);
  vec3 col=textureLod(uTex,aUv,2.).rgb;
  col*=mix(1.,.82+.36*aR.y,ta);
  col*=mix(1.,mix(.72,.36,aR.w),uDim);
  vCol=col;
  float fade=smoothstep(0.,.1,zc)*(1.-smoothstep(.86,1.,zc));
  vAl=mix(1.,fade*mix(1.,.82,smoothstep(1.2,2.6,per)),ta)*mix(1.,keep*.8,uDim);
  vSoft=clamp(ta*(.1+.6*smoothstep(1.,2.4,per))+uDim*.4,0.,.9);
  r*=1.+uDim*.7;
  vR=r; vP=corner*(r+1.);
  vec2 pos=s+corner*(r+1.);
  gl_Position=vec4(pos.x/uRes.x*2.-1.,1.-pos.y/uRes.y*2.,0.,1.);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vCol; in vec2 vP; in float vR,vSoft,vAl; out vec4 o;
void main(){
  vec2 n=vP/vR; float d=length(n);
  float al=(1.-smoothstep(1.-max(vSoft,1.5/vR),1.+.5/vR,d))*vAl;
  if(al<.01) discard;
  float hard=1.-vSoft;
  float light=1.+(-n.x*.07-n.y*.12);
  float rim=1.-smoothstep(.55,1.,d)*.22*hard;
  vec2 h=n-vec2(-.33,-.42);
  o=vec4((vCol*light*rim+exp(-dot(h,h)*10.)*.2*hard)*al,al);
}`;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The cloud of discs on its own canvas; null without WebGL. */
function cloud(canvas: HTMLCanvasElement, phone: boolean) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const at = (n: string) => gl.getUniformLocation(program, n);
  const U = Object.fromEntries('uRes uCells uBox uFrame uA uOpen uDim uTime uOff uTall'.split(' ').map((n) => [n, at(n)]));
  const view = canvas.ownerDocument.defaultView!;
  const n = phone ? 850 : 1500;
  const cols = Math.round(Math.sqrt((n * view.innerWidth) / view.innerHeight));
  const rows = Math.round(n / cols);
  const count = cols * rows;
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const discs: number[][] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) discs.push([(i + 0.5) / cols, (j + 0.5) / rows, random(), random(), random(), random()]);
  // kept in order of depth, so that far ones are painted first all the way round
  discs.sort((a, b) => a[4] - b[4]);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(discs.flat()), gl.STATIC_DRAW);
  const point = (from: number) => {
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, from * 24);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, from * 24 + 8);
  };
  for (const i of [0, 1]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribDivisor(i, 1);
  }
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([120, 110, 100, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return {
    picture(source: HTMLImageElement) {
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      } catch {
        // a picture that may not be read stays grey
      }
    },
    draw(s: { box: Rect; frame: Rect; a: number; open: number; dim: number; time: number; off: number }) {
      const d = Math.min(view.devicePixelRatio || 1, 1.25);
      const W = canvas.clientWidth;
      const H = canvas.clientHeight;
      if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) {
        canvas.width = Math.round(W * d);
        canvas.height = Math.round(H * d);
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform2f(U.uRes, W, H);
      gl.uniform2f(U.uCells, cols, rows);
      gl.uniform4f(U.uBox, s.box.x, s.box.y, s.box.w, s.box.h);
      gl.uniform4f(U.uFrame, s.frame.x, s.frame.y, s.frame.w, s.frame.h);
      gl.uniform1f(U.uA, s.a);
      gl.uniform1f(U.uOpen, s.open);
      gl.uniform1f(U.uDim, s.dim);
      gl.uniform1f(U.uTime, s.time);
      gl.uniform1f(U.uTall, W < H ? 1 : 0);
      const off = s.off % 1;
      gl.uniform1f(U.uOff, off);
      let k = 0;
      while (k < count && discs[k][4] + off < 1) k++;
      if (k < count) {
        point(k);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count - k);
      }
      if (k > 0) {
        point(0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, k);
      }
    },
    drop: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CinemaOptions {
  title: string;
  /** The picture the discs are made of. */
  still: string;
  /** Where that picture stands in the window when the flight starts. */
  box: Rect;
  youtube?: string;
  /** A video file of the site. */
  file?: string;
  stop: string;
  onStop(): void;
}

export interface Cinema {
  /** Close the curtains and fly back out; `now` takes it away at once. */
  close(now?: boolean): void;
}

export function openCinema(root: HTMLElement, o: CinemaOptions): Cinema {
  const doc = root.ownerDocument;
  const view = doc.defaultView!;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string) => {
    const el = doc.createElement(tag);
    el.className = cls;
    return el;
  };
  const stage = make('div', 'pl-cinema');
  stage.setAttribute('role', 'dialog');
  stage.setAttribute('aria-label', o.title);
  const hall = make('div', 'pl-hall');
  const screen = make('div', 'pl-screen');
  const canvas = make('canvas', '');
  canvas.setAttribute('aria-hidden', 'true');
  const bar = make('div', 'pl-under');
  const stop = make('button', 'pl-word');
  stop.type = 'button';
  stop.textContent = o.stop;
  stop.addEventListener('click', () => o.onStop());
  bar.append(stop);
  if (o.youtube) {
    const a = make('a', 'pl-word');
    a.href = `https://www.youtube.com/watch?v=${o.youtube}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = 'YouTube';
    bar.append(a);
  }
  stage.append(hall, screen, canvas, bar);
  root.append(stage);

  const phone = view.matchMedia('(pointer: coarse)').matches;
  const fx = view.matchMedia('(prefers-reduced-motion: reduce)').matches ? null : cloud(canvas, phone);
  if (!fx) canvas.remove();
  const still = new view.Image();
  still.onload = () => fx?.picture(still);
  still.src = o.still;

  // the player loads unseen
  let ready = false;
  let video: HTMLVideoElement | null = null;
  if (o.file) {
    video = doc.createElement('video');
    video.playsInline = true;
    video.controls = true;
    video.preload = 'auto';
    video.src = o.file;
    video.addEventListener('canplay', () => (ready = true), { once: true });
    // asked for inside the click, so that sound is allowed; it waits for the curtains
    const v = video;
    void v.play().then(() => {
      if (!opened) {
        v.pause();
        v.currentTime = 0;
      }
    }).catch(() => {});
    screen.append(video);
  } else if (o.youtube) {
    const f = doc.createElement('iframe');
    f.title = o.title;
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    f.addEventListener('load', () => (ready = true), { once: true });
    f.src = `https://www.youtube-nocookie.com/embed/${o.youtube}?autoplay=1&rel=0&playsinline=1`;
    screen.append(f);
  }

  let frame: Rect = { x: 0, y: 0, w: 1, h: 1 };
  function layout(): void {
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    const narrow = W <= 700;
    const ar = 16 / 9;
    let w = narrow ? W : W * 0.78;
    w = Math.min(w, (H - 74 - (narrow ? 40 : 56)) * ar);
    const h = w / ar;
    frame = { x: Math.round((W - w) / 2), y: Math.round(Math.max(12, (H - h - 74) / 2)), w: Math.round(w), h: Math.round(h) };
    Object.assign(screen.style, { left: `${frame.x}px`, top: `${frame.y}px`, width: `${frame.w}px`, height: `${frame.h}px` });
    bar.style.top = `${frame.y + frame.h + 8}px`;
  }
  layout();
  view.addEventListener('resize', layout);

  let openedAt = 0;
  let closedAt = 0;
  let opened = false;
  let from = { a: 0, open: 0, dim: 0 };
  let raf = 0;
  let done = false;
  let t0 = 0;
  const S = { box: o.box, frame, a: 0, open: 0, dim: 0, time: 0, off: 0 };
  function tick(now: number): void {
    raf = 0;
    t0 ||= now;
    const t = (now - t0) / 1000;
    if (!closedAt) {
      S.a = clamp01(t / 0.9);
      if (!openedAt && ((ready && t >= 0.9) || t >= 3)) openedAt = now;
      const since = openedAt ? (now - openedAt) / 1000 : 0;
      S.open = clamp01(since / 0.9);
      S.dim = clamp01((since - 0.55) / 1.3);
      if (openedAt && !opened) {
        opened = true;
        bar.classList.add('on');
        void video?.play().catch(() => {});
      }
      // once they are apart, the player lies above everything of ours
      if (!video && S.open >= 1) stage.classList.add('pl-clear');
    } else {
      const c = (now - closedAt) / 1000;
      S.open = from.open * (1 - clamp01(c / 0.45));
      S.dim = from.dim * (1 - clamp01(c / 0.45));
      if (c >= 0.45) screen.replaceChildren();
      S.a = from.a * (1 - clamp01((c - 0.4) / 0.7));
      canvas.style.opacity = String(1 - clamp01((c - 1.12) / 0.22));
      if (c >= (fx ? 1.34 : 0.3)) return finish();
    }
    S.frame = frame;
    screen.style.opacity = String(clamp01(S.open * 1.7 - 0.25));
    S.off = S.a * S.a * 0.45 + t * 0.028;
    S.time = t;
    const mix = (a: number, b: number) => Math.round(a + (b - a) * S.dim);
    hall.style.background = `rgb(${mix(216, 15)},${mix(212, 13)},${mix(204, 12)})`;
    hall.style.opacity = String(clamp01(S.a * 1.25 - 0.1));
    fx?.draw(S);
    if (!done) raf = view.requestAnimationFrame(tick);
  }
  raf = view.requestAnimationFrame(tick);
  stop.focus({ preventScroll: true });

  function finish(): void {
    if (done) return;
    done = true;
    view.cancelAnimationFrame(raf);
    view.removeEventListener('resize', layout);
    fx?.drop();
    stage.remove();
  }
  return {
    close(now) {
      if (done) return;
      if (now) return finish();
      if (closedAt) return;
      video?.pause();
      from = { a: S.a, open: S.open, dim: S.dim };
      closedAt = view.performance.now();
      stage.classList.remove('pl-clear');
      stage.classList.add('pl-closing');
    },
  };
}
