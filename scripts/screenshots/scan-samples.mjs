// Makes the sample photos behind "Try sample sheets" on the Scan back screen (public/samples/scan): a sheet with a 12-frame tumbling
// torus line drawing from the app's own exporter, then a fake photograph of it (table, tilt, uneven light with a soft shadow, noise).
//
//   VITE_RSMPS_QA=1 npx vite build --outDir /tmp/rsmps-qa --emptyOutDir     (the build exposes window.__rsmpsIo)
//   node scripts/screenshots/scan-samples.mjs --dist /tmp/rsmps-qa          (needs Playwright with Chromium and a WebGPU-capable GPU)
//
// Writes sheet-1.jpg (-2 ...) and prints their sizes; keep SCAN_SAMPLES in src/ui/scan/samples.ts in step with them.
import http from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (name, d) => { const i = process.argv.indexOf('--' + name); return i >= 0 ? process.argv[i + 1] : d; };
const DIST = resolve(arg('dist', 'dist'));
const OUT = resolve(arg('out', 'public/samples/scan'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm' };

const server = http.createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const file = join(DIST, path === '/' ? 'index.html' : path);
  try {
    if (!file.startsWith(DIST) || statSync(file).isDirectory()) throw new Error('no');
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

const MAKE = `(async()=>{
  const io=window.__rsmpsIo; const G=window.__rsmps.graph;
  let g=G.createGraph('Print sheet');
  g={...g,project:{...g.project,width:480,height:480,fps:6,duration:2}};
  const add=(type,params)=>{ const r=G.addNode(g,io.registry,type,{x:0,y:0},params); g=r.graph; return r.node.id; };
  const wire=(a,ap,b,bp)=>{ g=G.connect(g,io.registry,{node:a,port:ap},{node:b,port:bp}); };
  const bg=add('solid',{color:[1,1,1,1]});
  const cam=add('camera',{projection:'perspective',rig:'threeQuarter'});
  const o=add('object-3d',{shape:'torus',spinX:1,objectScale:1.1,baseColor:[0.5,0.5,0.5,1]});
  const la=add('line-art');
  const m=add('merge');
  const out=add('image-out',{kind:'print',printOutput:'png',printDpi:130,printPaper:'a4',printColumns:3,printRows:4,printFrameWidth:50,printGuideOpacity:90,name:'sheet'});
  wire(cam,'camera',o,'camera'); wire(bg,'image',m,'background'); wire(o,'image',m,'foreground'); wire(m,'image',la,'image'); wire(la,'image',out,'image');
  const files=await io.exporter.run({graph:g,outputs:[],items:'current',item:0,zip:false});
  const photos=[]; let i=0;
  for(const f of files.filter(f=>/\\.png$/i.test(f.name))){
    const bmp=await createImageBitmap(f.blob);
    const W=Math.round(bmp.width*1.12),H=Math.round(bmp.height*1.08);
    const c=new OffscreenCanvas(W,H); const x=c.getContext('2d');
    x.fillStyle='#6f6a60'; x.fillRect(0,0,W,H);
    x.save(); x.translate(W/2,H/2); x.rotate((i%2?-1:1)*0.025); x.shadowColor='rgba(0,0,0,.45)'; x.shadowBlur=18; x.shadowOffsetY=6;
    x.drawImage(bmp,-bmp.width/2,-bmp.height/2); x.restore();
    // uneven light: bright top left, falling off to the bottom right, and one soft shadow (as of a head or a hand)
    x.globalCompositeOperation='multiply';
    const fall=x.createLinearGradient(W*0.15,0,W*0.85,H);
    fall.addColorStop(0,'#fffdf8'); fall.addColorStop(0.45,'#e6e3dd'); fall.addColorStop(1,'#a09da0');
    x.fillStyle=fall; x.fillRect(0,0,W,H);
    const sh=x.createRadialGradient(W*0.95,H*0.55,0,W*0.95,H*0.55,W*0.7);
    sh.addColorStop(0,'#b4b2b6'); sh.addColorStop(0.5,'#d6d5d7'); sh.addColorStop(1,'#ffffff');
    x.fillStyle=sh; x.fillRect(0,0,W,H);
    x.globalCompositeOperation='source-over';
    const id=x.getImageData(0,0,W,H); let s=12345+i;
    for(let p=0;p<id.data.length;p+=4){ s=(Math.imul(s,1103515245)+12345)&0x7fffffff; const n=((s>>16)%7)-3; id.data[p]+=n;id.data[p+1]+=n;id.data[p+2]+=n; }
    x.putImageData(id,0,0);
    const blob=await c.convertToBlob({type:'image/jpeg',quality:0.82});
    const b64=await new Promise((ok)=>{const r=new FileReader(); r.onload=()=>ok(r.result.split(',')[1]); r.readAsDataURL(blob);});
    photos.push({name:'sheet-'+(++i)+'.jpg',b64});
  }
  return photos;
})()`;

const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--disable-vulkan-surface', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  await page.waitForFunction('!!window.__rsmpsIo && !!window.__rsmps', null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  mkdirSync(OUT, { recursive: true });
  for (const { name, b64 } of await page.evaluate(MAKE)) {
    const buf = Buffer.from(b64, 'base64');
    writeFileSync(join(OUT, name), buf);
    console.log(`${join(OUT, name)}: ${Math.round(buf.length / 1024)} KB`);
  }
} finally {
  await browser.close();
  server.close();
}
