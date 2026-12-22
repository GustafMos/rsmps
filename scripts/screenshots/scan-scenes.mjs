// Scenes for the Scan back screen (stage 1): first use, result, export, the ... menu, pages and the help, at desktop and phone size.
//
//   VITE_RSMPS_QA=1 npx vite build --outDir <dir> --emptyOutDir        (the build exposes window.__rsmpsIo, which this file uses)
//   npx electron scripts/screenshots/responsive.mjs --dist <dir> --scenes scripts/screenshots/scan-scenes.mjs --out /tmp/scan-shots
//
// It makes real sheets with the app's own exporter, "photographs" them (tilt, table background, noise) and stores them as the photos of a
// new scan project. Shots whose buttons do not exist (an older build) are skipped.

const MAKE_PHOTOS = `(async()=>{
  const io=window.__rsmpsIo; const G=window.__rsmps.graph;
  let g=G.createGraph('Print sheet');
  g={...g,project:{...g.project,width:480,height:480,fps:6,duration:4}};
  const bg=G.addNode(g,io.registry,'solid',{x:0,y:0},{color:[1,1,1,1]}); g=bg.graph;
  const cam=G.addNode(g,io.registry,'camera',{x:0,y:0},{projection:'perspective',rig:'threeQuarter'}); g=cam.graph;
  const o=G.addNode(g,io.registry,'object-3d',{x:0,y:0},{shape:'torus',spinY:1,objectScale:1.1,baseColor:[0.5,0.5,0.5,1]}); g=o.graph;
  const la=G.addNode(g,io.registry,'line-art',{x:0,y:0}); g=la.graph;
  const m=G.addNode(g,io.registry,'merge',{x:0,y:0}); g=m.graph;
  const out=G.addNode(g,io.registry,'image-out',{x:0,y:0},{kind:'print',printOutput:'png',printDpi:110,printPaper:'a4',printColumns:3,printRows:4,printFrameWidth:50,printGuideOpacity:90,name:'sheet'}); g=out.graph;
  g=G.connect(g,io.registry,{node:cam.node.id,port:'camera'},{node:o.node.id,port:'camera'});
  g=G.connect(g,io.registry,{node:bg.node.id,port:'image'},{node:m.node.id,port:'background'});
  g=G.connect(g,io.registry,{node:o.node.id,port:'image'},{node:m.node.id,port:'foreground'});
  g=G.connect(g,io.registry,{node:m.node.id,port:'image'},{node:la.node.id,port:'image'});
  g=G.connect(g,io.registry,{node:la.node.id,port:'image'},{node:out.node.id,port:'image'});
  const files=await io.exporter.run({graph:g,outputs:[],items:'current',item:0,zip:false});
  const pages=files.filter(f=>/\\.png$/i.test(f.name));
  const photos=[]; let i=0;
  for(const f of pages){
    const bmp=await createImageBitmap(f.blob);
    const W=Math.round(bmp.width*1.18),H=Math.round(bmp.height*1.1);
    const c=new OffscreenCanvas(W,H); const x=c.getContext('2d');
    x.fillStyle='#6f6a60'; x.fillRect(0,0,W,H);
    x.save(); x.translate(W/2,H/2); x.rotate((i%2?-1:1)*0.035); x.shadowColor='rgba(0,0,0,.45)'; x.shadowBlur=18; x.shadowOffsetY=6;
    x.fillStyle='#fff'; x.drawImage(bmp,-bmp.width/2,-bmp.height/2); x.restore();
    const id=x.getImageData(0,0,W,H); let s=12345+i;
    for(let p=0;p<id.data.length;p+=4){ s=(s*1103515245+12345)&0x7fffffff; const n=((s>>8)%13)-6; id.data[p]+=n;id.data[p+1]+=n;id.data[p+2]+=n; }
    x.putImageData(id,0,0);
    photos.push({name:'photo-'+(++i)+'.jpg',blob:await c.convertToBlob({type:'image/jpeg',quality:0.9})});
  }
  window.__scanPhotos=photos;
  return pages.length;
})()`;

const MAKE_PROJECT = `(async()=>{
  const io=window.__rsmpsIo;
  const open=await io.projects.listOpen();
  const p=await io.projects.createScanProject('Spinning torus');
  for(const q of open) await io.projects.closeProject(q.id);
  await io.projects.setActive(p.id);
  await io.projects.flush();
  try{localStorage.setItem('rsmps.ui.zoomHint','9')}catch{}
})()`;

const STORE = `(async()=>{ const io=window.__rsmpsIo; const open=await io.projects.listOpen(); const id=(open.find((q)=>q.kind==='scan')||open[0]).id; io.projects.saveScanSession(id,{photos:window.__scanPhotos,manual:{},options:{}}); await io.projects.flush(); })()`;
// the photos only live in the page: keep them across the reload in a global of the next page via IndexedDB-free trick: store, then reload
const clickText = (k, scope, text) => k.js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(scope)})].find((b)=>b.textContent.trim().includes(${JSON.stringify(text)})); if(!e) return false; e.click(); return true})()`);
const has = (k, scope, text) => k.js(`[...document.querySelectorAll(${JSON.stringify(scope)})].some((b)=>b.textContent.trim().includes(${JSON.stringify(text)}))`);

async function run(k, phone) {
  await k.load('/index.html');
  await k.waitFor(`!!document.querySelector('.rs-app, .rs-pshell') && !!window.__rsmpsIo && !!window.__rsmps`, 60000, 'app');
  await k.sleep(1000);
  await k.js(MAKE_PROJECT);
  await k.win.webContents.reload();
  await k.waitFor(`!!window.__rsmpsIo && (!!document.querySelector('.rs-sc') || !!document.querySelector('.rs-pshell__scan'))`, 60000, 'empty scan screen');
  await k.sleep(1500);
  await k.shot('1-empty');
  if (await has(k, 'button', 'How to print and photograph')) {
    await clickText(k, 'button', 'How to print and photograph');
    await k.sleep(600);
    await k.shot('6-help');
    await k.js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); [...document.querySelectorAll('.rs-dlg__head button, .rs-esheet__done')].forEach((b)=>b.click())`);
    await k.sleep(400);
  }
  await k.js(MAKE_PHOTOS);
  // photos in, then reload: the screen restores the scan from the stored photos
  await k.js(STORE);
  await k.win.webContents.reload();
  await k.waitFor('!!window.__rsmpsIo', 60000, 'io after reload');
  await k.waitFor(`!!document.querySelector('.rs-sc__strip, .rs-sc__frames')`, 90000, 'scan result');
  await k.sleep(2500);
  await k.shot('2-result');
  await k.js(`(()=>{const m=document.querySelector('.rs-sc__main'); if(m) m.scrollTop=m.scrollHeight})()`);
  await k.sleep(400);
  await k.shot('2b-result-bottom');
  await k.js(`(()=>{const m=document.querySelector('.rs-sc__main'); if(m) m.scrollTop=0})()`);
  if (await has(k, 'button', 'Export')) {
    await k.js(`(()=>{const e=document.querySelector('.rs-sc__export'); if(e) e.scrollIntoView({block:'start'})})()`);
    await clickText(k, '.rs-sc__export button', 'Advanced');
    await k.sleep(400);
    await k.shot('3-export');
    await k.js(`(()=>{const m=document.querySelector('.rs-sc__main'); if(m) m.scrollTop=0})()`);
  }
  if (await k.exists('.rs-sc__more')) {
    await k.js(`document.querySelector('.rs-sc__more').click()`);
    await k.sleep(500);
    await k.shot('4-menu');
    await k.js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await k.sleep(300);
  }
  if (await has(k, 'button', 'Pages')) {
    await clickText(k, 'button', 'Pages');
    await k.sleep(600);
    await k.js(`(()=>{const e=[...document.querySelectorAll('button.rs-sc__disc')].find((b)=>b.textContent.includes('Pages')); if(e) e.scrollIntoView({block:'start'})})()`);
    await k.sleep(400);
    await k.shot('5-pages');
  }
}

export const scenes = [
  { id: 'desktop1440', w: 1440, h: 900, dsf: 1, run: (k) => run(k, false) },
  { id: 'desktop1280', w: 1280, h: 720, dsf: 1, run: (k) => run(k, false) },
  { id: 'phone', w: 390, h: 844, dsf: 2, touch: true, ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36', platform: 'Android', run: (k) => run(k, true) },
];
