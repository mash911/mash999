'use strict';

// The same raster and frame coordinates drive the stage, thumbnails and downloads.
const DecreeEditor = (() => {
  const width = 1080, height = 1440;
  const framePath = 'assets/decree-frame.png';
  const initialView = Object.freeze({ zoom: 100, rotation: 0, dx: 0, dy: 0 });
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function parseAngle(text) {
    const value = text.trim().replace(/°$/, '').trim()
      .replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15))
      .replace(/[٫،,]/g, '.').replace('−','-');
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return null;
    const angle = Number(value);
    if (Math.abs(angle) > 180) return null;
    return Math.sign(angle) * Math.round(Math.abs(angle)*10)/10 || 0;
  }

  function adjust(page, changes) {
    const view = { ...initialView, ...page.view, ...changes };
    // Keep tenths integral through the wrap at ±180°.
    const tenths = Math.round(view.rotation * 10);
    return { ...page, view: {
      zoom: clamp(Math.round(view.zoom), 25, 300),
      rotation: (tenths > 1800 ? tenths - 3600 : tenths < -1800 ? tenths + 3600 : tenths) / 10,
      dx: clamp(Math.round(view.dx), -365, 365),
      dy: clamp(Math.round(view.dy), -540, 540)
    }};
  }

  function fit(page) {
    const angle = page.view.rotation * Math.PI / 180;
    const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
    const w = page.dw * c + page.dh * s, h = page.dw * s + page.dh * c;
    return adjust(page, { zoom: Math.floor(100 * Math.min(748 / w, 1058 / h) + 1e-8),
      dx: 532 - (page.x + page.dw / 2), dy: 666 - (page.y + page.dh / 2) });
  }
  const pageCanvas = (w, h) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  };

  const mutedGold = (r,g,b) => g >= 120 && g <= 206 && r-g >= 10 && g-b >= 12 && r-b >= 25;

  function cleanPaper(data, contrast = 0, whiten = true, crest = null) {
    // Darken neutral midtones without a binary threshold that would erase
    // Arabic dots or turn a light paper texture into dark noise.
    const power = 1 + clamp(contrast,0,100)*.052;
    const curve = contrast ? Float32Array.from({length: 256}, (_,g) =>
      232 * Math.pow(g/232, power)) : null;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (mutedGold(r,g,b)) continue;
      if (curve && g < 229 && chroma < 26) {
        const weight = crest && crest(i/4) ? 0 : Math.min(1, (26-chroma)/10, (229-g)/18);
        const shade = (g-curve[g])*weight;
        data[i] = r-shade;
        data[i+1] = g-shade;
        data[i+2] = b-shade;
      }
      if (!whiten) continue;
      // Use the original colour to keep stamps, signatures and gold intact.
      const limit = g >= 224 ? 48 : 34;
      if (chroma >= limit || g <= 76 || b > r + 8 || g > r + 8) continue;
      const paper = Math.min(1, (limit - chroma) / 9);
      const level = data[i+1];
      const gray = Math.min(255, level + 31 * Math.pow(Math.max(0,level - 76) / 148, 4));
      for (let j=i; j<i+3; j++) data[j] += (gray-data[j])*paper;
    }
  }

  // Analyse the unfiltered scan once. These measurements stay in the same
  // coordinates as the preview raster even when drawing the original file.
  function inspectScan(data, w, h) {
    const cols = new Uint16Array(w), rows = new Uint16Array(h);
    const marks = new Uint8Array(w * h);
    const topEdge = new Uint16Array(Math.min(3, h));
    let gold = 0;
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i += 4) {
        const r = data[i], g = data[i+1], b = data[i+2];
        if (y < h * .29 && x > w * .27 && x < w * .73 &&
            r > 158 && g > 108 && r-g > 17 && g-b > 28 && r-b >= 68) {
          cols[x]++; rows[y]++; gold++;
        }
        const color = Math.max(r, g, b) - Math.min(r, g, b);
        if (g < 216 || color >= 44 || b-r > 15 || g-r > 15) {
          marks[i/4] = g < 160 || color >= 68 || b-r > 32 || g-r > 32 ? 2 : 1;
          if (y < topEdge.length) topEdge[y]++;
        }
      }
    }
    // Faded scans may have a beige crest. Apply the same shape checks to it
    // only when there is no clear gold signal in the header.
    if (gold < 20) {
      cols.fill(0); rows.fill(0); gold = 0;
      for (let y=0; y<h*.29; y++) for (let x=Math.ceil(w*.27); x<w*.73; x++) {
        const i = (y*w+x)*4;
        if (mutedGold(data[i],data[i+1],data[i+2])) {
          cols[x]++; rows[y]++; gold++;
        }
      }
    }
    const full = { left: 0, top: 0, right: w, bottom: h };
    const dense = n => n >= 3;
    const left = cols.findIndex(dense), right = cols.findLastIndex(dense) + 1;
    const top = rows.findIndex(dense), bottom = rows.findLastIndex(dense) + 1;
    const ew = right-left, eh = bottom-top;
    const density = gold / (ew * eh);
    // A missing or ambiguous crest is never filled in from a different page.
    if (left < 0 || top < 0 || ew < w*.055 || ew > w*.18 || eh < h*.025 ||
        eh > h*.11 || ew/eh < 1 || ew/eh > 2 || density < .18 || density > .8) {
      return { full, bounds: full, eagle: null };
    }
    const eagle = { x: (left+right)/2, y: (top+bottom)/2, width: ew, height: eh };
    const scannerEdge = topEdge.some(count => count > w*.1);
    let x0 = left, x1 = right, y0 = top;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = y*w+x;
        if (!marks[k]) continue;
        // A broad thin grey line at the very top is the scanner edge.
        // Keep dark ink, coloured strokes and the entire foot of the page.
        if (y < topEdge.length && scannerEdge && data[k*4+1] > 95 &&
            Math.abs(data[k*4]-data[k*4+2]) < 44) continue;
        if (x>=x0 && x<x1 && y>=y0) continue;
        if (marks[k] === 1) {
          let nearby = 0;
          for (let j = Math.max(0,y-2); j <= Math.min(h-1,y+2); j++) {
            for (let i = Math.max(0,x-2); i <= Math.min(w-1,x+2); i++) {
              if (marks[j*w+i]) nearby++;
            }
          }
          if (nearby < 8) continue; // isolated speckles in the warm paper
        }
        x0 = Math.min(x0,x); x1 = Math.max(x1,x+1);
        y0 = Math.min(y0,y);
      }
    }
    // Always protect the physical bottom, even a faint line from a signature
    // or a handwritten date that the ink detector cannot distinguish.
    const bounds = { left: Math.max(0,x0-6), top: Math.max(0,y0-6),
      right: Math.min(w,x1+6), bottom: h };
    return { full, bounds, eagle };
  }

  // Reserve a margin inside the rounded white panel. Intersect the possible
  // anchor positions for ALL rotated pages, including signatures below dates.
  function align(pages, requested = null, whole = false) {
    const safe = { left: 164, top: 124, right: 900, bottom: 1212 };
    const width = safe.right-safe.left, height = safe.bottom-safe.top;
    const sizes = pages.map(p => p.scan.eagle?.width).filter(Boolean).sort((a,b) => a-b);
    const normal = sizes[Math.floor(sizes.length/2)];
    let left = 0, right = 0, top = 0, bottom = 0, maxScale = 1.5;
    const layouts = pages.map(page => {
      const { full, bounds, eagle } = page.scan;
      const box = whole ? full : bounds;
      const ax = eagle?.x ?? full.right/2, ay = eagle?.y ?? full.bottom/2;
      // Ignore pixel rounding on matching scans but compensate for different crops.
      const ratio = eagle && Math.abs(eagle.width-normal) > 3 ? normal/eagle.width : 1;
      const angle = page.view.rotation * Math.PI/180;
      const c = Math.cos(angle)*ratio, s = Math.sin(angle)*ratio;
      for (const x of [box.left-ax,box.right-ax]) {
        for (const y of [box.top-ay,box.bottom-ay]) {
          const dx = x*c-y*s, dy = x*s+y*c;
          if (!eagle) {
            maxScale = Math.min(maxScale, width/(2*Math.abs(dx)), height/(2*Math.abs(dy)));
          } else {
            left = Math.min(left,dx); right = Math.max(right,dx);
            top = Math.min(top,dy); bottom = Math.max(bottom,dy);
          }
        }
      }
      return { ax, ay, ratio };
    });
    const max = Math.floor(100*Math.min(maxScale, width/(right-left), height/(bottom-top)));
    const zoom = clamp(requested ?? max, Math.min(25,max), max);
    const scale = zoom/100;
    const tx = clamp(532, safe.left-left*scale, safe.right-right*scale);
    const ty = clamp(668-(top+bottom)*scale/2, safe.top-top*scale, safe.bottom-bottom*scale);
    const aligned = pages.map((page,i) => {
      const { ax, ay, ratio } = layouts[i];
      return { ...page, alignment: { ax, ay, x: page.scan.eagle ? tx : 532,
        y: page.scan.eagle ? ty : 668, scale: scale*ratio, zoom } };
    });
    return { pages: aligned, max, zoom, detected: sizes.length };
  }

  function prepare(image, create = pageCanvas) {
    const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
    if (!w || !h) throw Error('تعذّر قراءة مقاس الصفحة');
    // Match the supplied A4 scan scale. Only blank scanner margins can extend outside the paper.
    const scale = Math.min(820 / w, 1158 / h);
    const original = create(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
    const ctx = original.getContext('2d', { willReadFrequently: true });
    const pw = original.width, ph = original.height;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, pw, ph);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, pw, ph);
    const pixels = ctx.getImageData(0, 0, pw, ph);
    const data = pixels.data;
    const scan = inspectScan(data, pw, ph);
    let x = Math.round(547 - pw / 2), y = Math.round(665 - ph / 2);
    let dw = pw, dh = ph;
    // Edge-to-edge scans and unusual formats must fit even when there are no margins.
    for (let row = 0; row < ph; row++) {
      let hasInk = false;
      for (let col = 0; col < pw; col++) {
        if (row + y >= 138 && row + y < 1195 && col + x >= 158 && col + x < 909) continue;
        const i = (row * pw + col) * 4;
        if (data[i + 1] < 205 || Math.abs(data[i] - data[i + 2]) >= 48) {
          hasInk = true;
          break;
        }
      }
      if (hasInk) {
        const fit = Math.min(748 / pw, 1058 / ph, 1);
        dw = Math.max(1, Math.round(pw * fit));
        dh = Math.max(1, Math.round(ph * fit));
        x = Math.round(532 - dw / 2);
        y = Math.round(666 - dh / 2);
        break;
      }
    }
    cleanPaper(data);
    const clean = create(pw, ph);
    clean.getContext('2d').putImageData(pixels, 0, 0);
    return { original, clean, x, y, dw, dh, scan, view: { ...initialView } };
  }

  // Exclude the entire crest, including desaturated edges, from text gain.
  // In the export window the scan can be both rotated and off-centre.
  function crestMask(page, output = false) {
    const eagle = page.scan?.eagle;
    if (!eagle) return null;
    const w = output ? 777 : page.original.width;
    const v = page.view, a = page.alignment;
    const angle = output ? v.rotation * Math.PI / 180 : 0;
    const c = Math.cos(angle), s = Math.sin(angle);
    const sx = output ? a?.scale ?? page.dw*v.zoom/(100*page.original.width) : 1;
    const sy = output ? a?.scale ?? page.dh*v.zoom/(100*page.original.height) : 1;
    let x = eagle.x, y = eagle.y;
    if (output) {
      const dx = (x-page.original.width/2)*sx, dy = (y-page.original.height/2)*sy;
      x = (a?.x ?? (page.x+page.dw/2+v.dx+dx*c-dy*s)) - 143;
      y = (a?.y ?? (page.y+page.dh/2+v.dy+dx*s+dy*c)) - 100;
    }
    const rx = (eagle.width/2+5)*sx, ry = (eagle.height/2+5)*sy;
    return k => {
      const dx = k%w+.5-x, dy = Math.floor(k/w)+.5-y;
      return Math.abs(dx*c+dy*s) <= rx && Math.abs(dy*c-dx*s) <= ry;
    };
  }

  function paint(ctx, page, image) {
    const v = page.view || initialView;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (page.alignment) {
      const { x, y, ax, ay, scale } = page.alignment;
      ctx.translate(x,y);
      ctx.rotate(v.rotation * Math.PI/180);
      ctx.drawImage(image, -ax*scale, -ay*scale, page.original.width*scale, page.original.height*scale);
      return;
    }
    if (v.zoom === 100 && !v.rotation && !v.dx && !v.dy) {
      ctx.drawImage(image, page.x, page.y, page.dw, page.dh);
      return;
    }
    ctx.translate(page.x + page.dw / 2 + v.dx, page.y + page.dh / 2 + v.dy);
    ctx.rotate(v.rotation * Math.PI / 180);
    const w = page.dw * v.zoom / 100, h = page.dh * v.zoom / 100;
    ctx.drawImage(image, -w / 2, -h / 2, w, h);
  }

  // Reuse the processed preview canvas. Always start from the original pixels
  // so switching off a boost or moving the slider never compounds its effect.
  const previewSettings = new WeakMap();
  function previewImage(page, filtered, contrast) {
    if (!filtered && !contrast) return page.original;
    const key = filtered ? contrast : -contrast;
    if ((previewSettings.get(page.clean) ?? 0) !== key) {
      const src = page.original;
      const pixels = src.getContext('2d').getImageData(0,0,src.width,src.height);
      cleanPaper(pixels.data,contrast,filtered,crestMask(page));
      page.clean.getContext('2d').putImageData(pixels,0,0);
      previewSettings.set(page.clean,key);
    }
    return page.clean;
  }

  function draw(ctx, frame, page, filtered, detail, contrast = 0) {
    if (!frame) return;
    ctx.drawImage(frame, 0, 0, width, height);
    if (!page) return;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(143, 100, 777, 1133, [45, 0, 0, 45]);
    ctx.clip();
    if (detail) ctx.drawImage(detail, 143, 100);
    else paint(ctx, page, previewImage(page,filtered,contrast));
    ctx.restore();
  }

  async function decode(file, loadImage) {
    const url = URL.createObjectURL(file);
    try {
      return await loadImage(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function remember(page) {
    if (!page.storageKey) return;
    try {
      if (Object.keys(initialView).every(k => page.view[k] === initialView[k])) localStorage.removeItem(page.storageKey);
      else localStorage.setItem(page.storageKey, JSON.stringify(page.view));
    } catch { /* The in-memory view still works when storage is disabled. */ }
  }

  async function read(file, loadImage, usedKeys = new Set()) {
    const page = prepare(await decode(file, loadImage));
    page.file = file;
    // Identify re-opened scans without keeping filenames or document contents.
    // Separate occurrences of an identical scan get independent settings.
    try {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const id = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
      let copy = 0;
      do { page.storageKey = `sana:decree:v1:${id}:${copy++}`; } while (usedKeys.has(page.storageKey));
      usedKeys.add(page.storageKey);
      const saved = JSON.parse(localStorage.getItem(page.storageKey));
      if (saved && Object.keys(initialView).every(k => Number.isFinite(saved[k])) && Math.abs(saved.rotation) <= 180) {
        return adjust(page, saved);
      }
    } catch { /* Optional local preferences may be unavailable in private browsers. */ }
    return page;
  }

  // Sample the original scan directly into the visible window after zooming.
  // Only the active view is cached, regardless of the number of pages.
  let lastDetail;
  async function detail(page, filtered, loadImage, contrast = 0) {
    if (!page.file || (!page.alignment && page.view.zoom <= 100 && !contrast)) return null;
    if (lastDetail?.page === page && lastDetail.filtered === filtered && lastDetail.contrast === contrast) return lastDetail.canvas;
    const image = await decode(page.file, loadImage);
    const canvas = pageCanvas(777, 1133);
    const ctx = canvas.getContext('2d', { willReadFrequently: filtered || contrast > 0 });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(-143, -100);
    paint(ctx, page, image);
    if (filtered || contrast) {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      cleanPaper(pixels.data,contrast,filtered,crestMask(page,true));
      ctx.putImageData(pixels, 0, 0);
    }
    lastDetail = { page, filtered, contrast, canvas };
    return canvas;
  }

  function filename(index) {
    return 'sana-decree-' + String(index + 1).padStart(3, '0') + '.png';
  }

  return { width, height, framePath, initialView, parseAngle, adjust, fit, remember, cleanPaper, inspectScan, align, prepare, draw, read, detail, filename };
})();
if (typeof module !== 'undefined') module.exports = DecreeEditor;
