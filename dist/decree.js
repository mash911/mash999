'use strict';

// The same raster and frame coordinates drive the stage, thumbnails and downloads.
const DecreeEditor = (() => {
  const width = 1080, height = 1440;
  const framePath = 'assets/decree-frame.png';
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
    return { original, clean, x, y, dw, dh };
  }

  function draw(ctx, frame, page, filtered) {
    if (!frame) return;
    ctx.drawImage(frame, 0, 0, width, height);
    if (!page) return;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(143, 100, 777, 1133, [45, 0, 0, 45]);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(filtered ? page.clean : page.original, page.x, page.y, page.dw, page.dh);
    ctx.restore();
  }

  async function read(file, loadImage) {
    const url = URL.createObjectURL(file);
    try {
      return prepare(await loadImage(url));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function filename(index) {
    return 'sana-decree-' + String(index + 1).padStart(3, '0') + '.png';
  }

  return { width, height, framePath, cleanPaper, prepare, draw, read, filename };
})();
if (typeof module !== 'undefined') module.exports = DecreeEditor;
