'use strict';

// The same raster and frame coordinates drive the stage, thumbnails and downloads.
const DecreeEditor = (() => {
  const width = 1080, height = 1440;
  const framePath = 'assets/decree-frame.png';
  const initialView = Object.freeze({ zoom: 100, rotation: 0, dx: 0, dy: 0 });
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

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

  function cleanPaper(data) {
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      // Only neutral or slightly warm paper. Leave gold, coloured stamps and dark ink alone.
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const limit = g >= 224 ? 48 : 34;
      if (chroma >= limit || g <= 76 || b > r + 8 || g > r + 8) continue;
      const paper = Math.min(1, (limit - chroma) / 9);
      const gray = Math.min(255, g + 31 * Math.pow((g - 76) / 148, 4));
      data[i] = r + (gray - r) * paper;
      data[i + 1] = g + (gray - g) * paper;
      data[i + 2] = b + (gray - b) * paper;
    }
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
    return { original, clean, x, y, dw, dh, view: { ...initialView } };
  }

  function paint(ctx, page, image) {
    const v = page.view || initialView;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (v.zoom === 100 && !v.rotation && !v.dx && !v.dy) {
      ctx.drawImage(image, page.x, page.y, page.dw, page.dh);
      return;
    }
    ctx.translate(page.x + page.dw / 2 + v.dx, page.y + page.dh / 2 + v.dy);
    ctx.rotate(v.rotation * Math.PI / 180);
    const w = page.dw * v.zoom / 100, h = page.dh * v.zoom / 100;
    ctx.drawImage(image, -w / 2, -h / 2, w, h);
  }

  function draw(ctx, frame, page, filtered, detail) {
    if (!frame) return;
    ctx.drawImage(frame, 0, 0, width, height);
    if (!page) return;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(143, 100, 777, 1133, [45, 0, 0, 45]);
    ctx.clip();
    if (detail) ctx.drawImage(detail, 143, 100);
    else paint(ctx, page, filtered ? page.clean : page.original);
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
  async function detail(page, filtered, loadImage) {
    if (!page.file || page.view.zoom <= 100) return null;
    if (lastDetail?.page === page && lastDetail.filtered === filtered) return lastDetail.canvas;
    const image = await decode(page.file, loadImage);
    const canvas = pageCanvas(777, 1133);
    const ctx = canvas.getContext('2d', { willReadFrequently: filtered });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(-143, -100);
    paint(ctx, page, image);
    if (filtered) {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      cleanPaper(pixels.data);
      ctx.putImageData(pixels, 0, 0);
    }
    lastDetail = { page, filtered, canvas };
    return canvas;
  }

  function filename(index) {
    return 'sana-decree-' + String(index + 1).padStart(3, '0') + '.png';
  }

  return { width, height, framePath, initialView, adjust, fit, remember, cleanPaper, prepare, draw, read, detail, filename };
})();
if (typeof module !== 'undefined') module.exports = DecreeEditor;
