const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const editor = require('../decree.js');

test('warm paper goes white, original gold, ink and stamps stay intact', () => {
  const protectedColors = [222, 169, 79, 255, 201, 140, 62, 255, 18, 19, 20, 255, 32, 113, 204, 255, 189, 25, 30, 255];
  const pixels = Uint8ClampedArray.of(251, 243, 230, 255, 244, 230, 208, 255, ...protectedColors);
  editor.cleanPaper(pixels);
  assert.deepEqual([...pixels], [...Array(8).fill(255), ...protectedColors]);
});

function raster(width, height) {
  const ctx = {
    fillRect() {}, drawImage(image) { this.edge = image.edge; },
    getImageData() {
      const data = new Uint8ClampedArray(width * height * 4).fill(255);
      if (this.edge) data.fill(0, 0, 3);
      return {data};
    },
    putImageData() {}
  };
  return { width, height, getContext: () => ctx };
}

test('A4 with blank margins follows the template and edge ink forces complete fit', () => {
  const scan = editor.prepare({width:3306, height:4676}, raster);
  assert.equal(scan.dh, 1158);
  assert.ok(Math.abs(scan.x + scan.dw / 2 - 547) <= .5);
  for (const [width, height] of [[3306,4676], [1200,1200], [1940,530], [500,2200]]) {
    const p = editor.prepare({width, height, edge:true}, raster);
    assert.ok(p.x >= 155 && p.x + p.dw <= 910 && p.y >= 135 && p.y + p.dh <= 1199);
    assert.ok(Math.abs((p.dw / p.dh) / (width / height) - 1) < .01);
  }
});

test('blank template and filter switch never substitute a different page', () => {
  const frame = {}, page = { original:{}, clean:{} }, images = [];
  const ctx = {drawImage(image) {images.push(image);},save(){},restore(){},clip(){},beginPath(){},roundRect(){}};
  editor.draw(ctx, frame, null, true);
  editor.draw(ctx, frame, page, true);
  editor.draw(ctx, frame, page, false);
  assert.deepEqual(images, [frame, frame, page.clean, frame, page.original]);
  assert.equal(images[2], page.clean);
  assert.equal(images[4], page.original);
});

test('zoom, rotation and pan stay attached to each page during reordering and export', () => {
  const a = editor.prepare({width:3306,height:4676},raster);
  const b = editor.prepare({width:3306,height:4676},raster);
  const slides = [{page:editor.adjust(a,{zoom:160,rotation:3.1,dx:41,dy:-27})},{page:b}];
  const batch = slides.map(slide => ({...slide}));
  slides.reverse();
  assert.deepEqual(slides[0].page.view,editor.initialView);
  assert.deepEqual(slides[1].page.view,{zoom:160,rotation:3.1,dx:41,dy:-27});
  slides[1].page = editor.adjust(slides[1].page,editor.initialView);
  assert.equal(batch[0].page.view.zoom,160);
  assert.deepEqual(slides[1].page.view,editor.initialView);
  assert.equal(editor.adjust(a,{zoom:0,rotation:270}).view.rotation,-90);
  assert.equal(editor.adjust(a,{zoom:0}).view.zoom,25);
  assert.equal(editor.adjust(a,{zoom:500}).view.zoom,300);
});

test('re-opening a scan restores only its numbers, separates duplicates and supports reset', async () => {
  const saved = new Map();
  const vm = require('node:vm');
  const context = vm.createContext({
    module: {}, crypto: require('node:crypto').webcrypto, URL,
    document: { createElement: () => raster(820,1158) },
    localStorage: {
      getItem: key => saved.get(key) || null,
      setItem: (key,value) => saved.set(key,value),
      removeItem: key => saved.delete(key)
    }
  });
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../decree.js'), 'utf8'),context);
  const api = context.module.exports;
  const input = new Blob(['a']), other = new Blob(['b']);
  const load = async () => ({width:3306,height:4676});
  const used = new Set();
  const first = api.adjust(await api.read(input,load,used),{zoom:109,rotation:0.2,dx:3,dy:5});
  api.remember(first);
  const next = await api.read(input,load,used);
  assert.equal(next.view.zoom,100);
  api.remember(api.adjust(next,{rotation:90,zoom:64}));
  const reopened = new Set();
  assert.deepEqual((await api.read(input,load,reopened)).view,first.view);
  assert.equal((await api.read(input,load,reopened)).view.rotation,90);
  assert.equal((await api.read(other,load)).view.zoom,100);
  api.remember(api.adjust(first,api.initialView));
  assert.equal(saved.size,1);
  assert.equal((await api.read(input,load)).view.zoom,100);
});

test('fine rotation steps through zero in tenths, wraps cleanly and preserves the crop', () => {
  let page = editor.adjust({}, {zoom:128,dx:13,dy:-4});
  const step = delta => {
    page = editor.adjust(page, {rotation:page.view.rotation + delta});
    return page.view.rotation;
  };
  assert.equal(step(0.1),0.1);
  assert.equal(step(-0.1),0);
  assert.equal(step(-0.1),-0.1);
  for (let i=2; i<=1800; i++) assert.equal(step(-0.1),-i/10);
  assert.equal(step(-0.1),179.9);
  assert.equal(step(0.1),180);
  assert.equal(step(0.1),-179.9);
  assert.deepEqual(page.view,{zoom:128,rotation:-179.9,dx:13,dy:-4});
});

test('direct entry accepts Arabic and Latin angles, with zero independent of pan and zoom', () => {
  for (const [s,angle] of [['0',0],['٠',0],['۰',0],['−١٢٫٥°',-12.5],['-0,1',-.1],
    ['+.5',.5],[' 15.56 ',15.6],['180',180],['-180',-180]]) {
    assert.equal(editor.parseAngle(s),angle);
  }
  for (const bad of ['', ' ', '−', '١٨١', '-180.1','2.3.4','3e2','NaN']) assert.equal(editor.parseAngle(bad),null);
  const page = editor.adjust({}, {zoom:126, dx:23, dy:-12, rotation:90});
  assert.deepEqual(editor.adjust(page,{rotation:editor.parseAngle('٠')}).view,{zoom:126,dx:23,dy:-12,rotation:0});
});

test('contrast is continuous and optional with or without paper whitening', () => {
  const base = [154,151,149,255, 250,242,227,255, 194,181,162,255, 224,167,73,255, 16,127,85,255, 33,75,145,255];
  function run(amount,whiten) {
    const data = Uint8ClampedArray.from(base);
    editor.cleanPaper(data,amount,whiten);
    return [...data];
  }
  assert.deepEqual(run(0,false),base);
  for (const whiten of [true,false]) {
    const samples = [0,25,50,75,100].map(a=>run(a,whiten));
    for (let i=1; i<samples.length; i++) {
      assert.ok(samples[i][1] < samples[i-1][1]);
      assert.deepEqual(samples[i].slice(4),samples[0].slice(4));
    }
    assert.ok(samples[3][1]<65);
    assert.deepEqual(samples[3].slice(8),base.slice(8));
    assert.equal(samples[3][5],whiten ? 255 : 242);
  }
});

test('switching contrast on and off uses the source and preserves the crest', () => {
  const source = Uint8ClampedArray.from([153,153,153,255,153,153,153,255]);
  let result;
  const original = {width:2,height:1,getContext:()=>({getImageData:()=>({data:source.slice()})})};
  const clean = {getContext:()=>({putImageData:pixels=>{result=[...pixels.data];}})};
  const page = {original,clean,view:editor.initialView,scan:{eagle:{x:.5,y:.5,width:1,height:1}}};
  const ctx = new Proxy({}, {get:()=>()=>{}});
  editor.draw(ctx,{},page,true,null,90);
  const unboosted = source.slice();
  editor.cleanPaper(unboosted);
  assert.deepEqual(result,[...unboosted]);
  const other = {...page,scan:{eagle:null},clean:{...clean}};
  editor.draw(ctx,{},other,true,null,80);
  const first = result.slice();
  editor.draw(ctx,{},other,true,null,0);
  assert.ok(result[0]>first[0]);
  editor.draw(ctx,{},other,true,null,80);
  assert.deepEqual(result,first);
  assert.equal(source[0],153);
});

test('rotated fit keeps all four corners inside the safe area', () => {
  const page = editor.prepare({width:3306,height:4676},raster);
  for (const rotation of [-180,-90,-38.5,-1,0,45,90,120,180]) {
    const {view:v,dw,dh,x,y} = editor.fit(editor.adjust(page,{rotation,zoom:300,dx:90,dy:200}));
    assert.equal(v.rotation,rotation);
    const c = Math.cos(rotation*Math.PI/180), s = Math.sin(rotation*Math.PI/180);
    for (const i of [-dw,dw]) for (const j of [-dh,dh]) {
      const px=x+dw/2+v.dx+(i*c-j*s)*v.zoom/200;
      const py=y+dh/2+v.dy+(i*s+j*c)*v.zoom/200;
      assert.ok(px>=157 && px<=907 && py>=136 && py<=1196);
    }
  }
});

test('the frame is drawn before clipping and rotating the page only', () => {
  const calls = [];
  const ctx = new Proxy({}, {get:(_,name)=>(...args)=>calls.push([name,...args])});
  const frame = {}, original = {}, clean = {};
  const page = editor.adjust({x:100,y:120,dw:800,dh:1100,original,clean},{zoom:125,rotation:90,dx:10,dy:20});
  editor.draw(ctx,frame,page,true);
  assert.deepEqual(calls[0],['drawImage',frame,0,0,1080,1440]);
  assert.deepEqual(calls.slice(-5),[['clip'],['translate',510,690],['rotate',Math.PI/2],['drawImage',clean,-500,-687.5,1000,1375],['restore']]);
});

function stamped(x = 410, y = 140, marks = []) {
  const w = 820, h = 1158, data = new Uint8ClampedArray(w*h*4).fill(255);
  const dot = (x,y,rgb) => data.set(rgb,(y*w+x)*4);
  // Three intersecting gold bands, with empty corners and isolated paper noise.
  for (let a=-40; a<40; a++) for (let b=-30; b<30; b++) {
    if (Math.abs(a)<10 || Math.abs(b)<12) dot(x+a,y+b,[221,170,71]);
  }
  dot(395,45,[226,210,192]);
  for (const [x,y,rgb] of marks) dot(x,y,rgb);
  return {original:{width:w,height:h},scan:editor.inspectScan(data,w,h),view:{...editor.initialView}};
}

function point(page, x, y) {
  const t = page.alignment, radians = page.view.rotation*Math.PI/180;
  const dx = (x-t.ax)*t.scale, dy = (y-t.ay)*t.scale;
  return [t.x+dx*Math.cos(radians)-dy*Math.sin(radians), t.y+dx*Math.sin(radians)+dy*Math.cos(radians)];
}

function safeCorners(page, box = page.scan.bounds) {
  for (const x of [box.left,box.right]) for (const y of [box.top,box.bottom]) {
    const [u,v] = point(page,x,y);
    assert.ok(u >= 163.99 && u <= 900.01 && v >= 123.99 && v <= 1212.01, [u,v].join(','));
  }
}

test('common scale locks displaced gold crests and protects even an unmarked bottom edge', () => {
  const a = stamped(409,136), b = stamped(397,152,[[105,1157,[40,165,142]],[705,1070,[20,20,20]]]);
  const result = editor.align([a,b],300);
  assert.equal(result.detected,2);
  assert.equal(result.zoom,result.max);
  assert.ok(result.max >= 100);
  const [p,q] = result.pages;
  assert.equal(p.alignment.scale,q.alignment.scale);
  assert.deepEqual(point(p,409,136),point(q,397,152));
  assert.equal(p.scan.bounds.bottom,1158);
  assert.ok(q.scan.bounds.left<=105 && q.scan.bounds.right>=706);
  safeCorners(p); safeCorners(q);
  assert.equal(editor.align([a,b],72).pages[1].alignment.zoom,72);
});

test('a faded beige crest still anchors scans with light grey text', () => {
  const w=820,h=1158,data=new Uint8ClampedArray(w*h*4).fill(255);
  for (let x=356; x<444; x++) for (let y=32; y<96; y++) {
    if (Math.abs(x-400)<11 || Math.abs(y-64)<15) data.set([194,181,162],4*(y*w+x));
  }
  const scan=editor.inspectScan(data,w,h);
  assert.deepEqual(scan.eagle,{x:400,y:64,width:88,height:64});
  assert.equal(scan.bounds.bottom,h);
});

test('a mark above the eagle or a faint footer is part of the protected area', () => {
  const a = stamped(), b = stamped(410,140,[[390,45,[225,169,65]],[518,1157,[242,242,242]]]);
  assert.equal(b.scan.bounds.top,39);
  assert.equal(b.scan.bounds.bottom,1158);
  assert.ok(editor.align([a,b]).max < editor.align([a]).max);
  editor.align([a,b]).pages.forEach(p=>safeCorners(p));
});

test('all pages determine safe range even after rotation, deletion and reordering', () => {
  const a = stamped(), b = stamped(394,133,[[0,1157,[0,0,0]],[819,0,[12,12,12]]]);
  const old = editor.align([a]).pages[0];
  for (const rotation of [-180,-90,-12.3,0,.1,45,90,130,180]) {
    const second = editor.adjust(b,{rotation,dx:365,dy:540,zoom:300});
    const album = editor.align([a,second]);
    const reversed = editor.align([second,a]);
    assert.deepEqual(album.pages[0].alignment,reversed.pages[1].alignment);
    assert.deepEqual(album.pages[1].view,second.view);
    album.pages.forEach(p=>safeCorners(p));
    assert.ok(album.zoom < old.alignment.zoom);
    assert.equal(editor.align([album.pages[0]]).zoom,old.alignment.zoom);
    assert.equal(old.view.zoom,100);
  }
});

test('no confident crest uses the entire scan and cannot move the other crests apart', () => {
  const blank = editor.prepare({width:800,height:1000},raster);
  assert.equal(blank.scan.eagle,null);
  const pages = [stamped(), editor.adjust(blank,{rotation:45}), stamped(392,145)];
  const result = editor.align(pages);
  assert.equal(result.detected,2);
  safeCorners(result.pages[1],blank.scan.full);
  assert.deepEqual(point(result.pages[0],410,140),point(result.pages[2],392,145));
  const full = editor.align(pages,null,true);
  full.pages.forEach(p=>safeCorners(p,p.scan.full));
});

test('aligned rendering uses source coordinates for preview and full resolution export', () => {
  const p = editor.align([editor.adjust(stamped(),{zoom:200,dx:-54,dy:41,rotation:.1})]).pages[0];
  const { x,y,ax,ay,scale } = p.alignment;
  const calls = [];
  const ctx = new Proxy({}, {get:(_,name)=>(...args)=>calls.push([name,...args])});
  editor.draw(ctx,{},p,false);
  assert.deepEqual(calls.slice(-4),[['translate',x,y],['rotate',.1*Math.PI/180],
    ['drawImage',p.original,-ax*scale,-ay*scale,820*scale,1158*scale],['restore']]);
  assert.equal(p.view.zoom,200);
});

test('numbered export names and 1080 × 1440 frame match distributable files', () => {
  assert.equal(editor.filename(0),'sana-decree-001.png');
  assert.equal(editor.filename(11),'sana-decree-012.png');
  assert.equal(editor.filename(101),'sana-decree-102.png');
  const read = file => fs.readFileSync(path.resolve(__dirname, '..', file));
  const png = read(editor.framePath);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1080,1440]);
  for (const f of [editor.framePath, 'app.js', 'index.html', 'decree.js', 'decree.css']) {
    assert.ok(read(f).equals(read('dist/' + f)), f);
  }
});
