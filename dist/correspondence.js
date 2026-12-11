/* Approved artwork stays fixed; only the two clipped portraits are transformed. */
const CorrespondenceEditor = (() => {
  const SIZE = { width: 1980, height: 1110 };
  const FRAMES = {
    left: { x: 305, y: 254, width: 536, height: 590, radius: 38 },
    right: { x: 1140, y: 254, width: 536, height: 590, radius: 38 }
  };
  const state = { type: 'call', language: 'ar', activeSide: 'left', ready: false, left: null, right: null };
  const templates = {};
  let callbacks, loading, drag = null, downloadUrl = '', revision = 0;
  const el = id => document.getElementById(id);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function placement(imageWidth, imageHeight, frame, zoom = 1, panX = 0, panY = 0) {
    const scale = Math.max(frame.width / imageWidth, frame.height / imageHeight) * clamp(zoom, 1, 4);
    const width = imageWidth * scale, height = imageHeight * scale;
    const limitX = Math.max(0, (width - frame.width) / 2);
    const limitY = Math.max(0, (height - frame.height) / 2);
    return { x: frame.x + (frame.width - width) / 2 + clamp(panX, -100, 100) * limitX / 100,
      y: frame.y + (frame.height - height) / 2 + clamp(panY, -100, 100) * limitY / 100,
      width, height, limitX, limitY };
  }

  function pointSide(x, y) {
    return Object.keys(FRAMES).find(side => {
      const f = FRAMES[side];
      if (x < f.x || x > f.x + f.width || y < f.y || y > f.y + f.height) return false;
      const cx = clamp(x, f.x + f.radius, f.x + f.width - f.radius);
      const cy = clamp(y, f.y + f.radius, f.y + f.height - f.radius);
      return Math.hypot(x - cx, y - cy) <= f.radius;
    });
  }

  function defaultPortrait(template, side) {
    const f = FRAMES[side], crop = document.createElement('canvas');
    crop.width = f.width; crop.height = f.height;
    const c = crop.getContext('2d');
    c.drawImage(template, f.x, f.y, f.width, f.height, 0, 0, f.width, f.height);
    // Extend the portrait into its rounded corner cutouts, so moving a default
    // portrait cannot bring the template's cyan border into the photo.
    for (let y = 0; y < f.height; y++) {
      const dy = y < f.radius ? f.radius - y : y >= f.height - f.radius ? y - (f.height - f.radius - 1) : 0;
      if (!dy) continue;
      const inset = Math.ceil(f.radius - Math.sqrt(Math.max(0, f.radius ** 2 - dy ** 2))) + 2;
      c.drawImage(crop, inset, y, 1, 1, 0, y, inset, 1);
      c.drawImage(crop, f.width - inset - 1, y, 1, 1, f.width - inset, y, inset, 1);
    }
    return { image: crop, name: side === 'left' ? 'الصورة الأصلية اليسرى' : 'الصورة الأصلية اليمنى',
      defaultSide: side, zoom: 1, panX: 0, panY: 0, objectUrl: '' };
  }

  async function ensureLoaded() {
    if (state.ready) return;
    if (loading) return loading;
    loading = (async () => {
      await Promise.all(['call', 'telegram'].flatMap(type => ['ar', 'en'].map(async language => {
        const image = new Image();
        await new Promise((resolve, reject) => {
          image.onload = resolve; image.onerror = reject;
          image.src = `assets/correspondence-${type}-${language}.png`;
        });
        templates[`${type}-${language}`] = image;
      })));
      state.left = defaultPortrait(templates['call-ar'], 'left');
      state.right = defaultPortrait(templates['call-ar'], 'right');
      state.ready = true;
      changed();
    })().catch(error => {
      loading = null;
      callbacks?.onStatus('تعذّر فتح القوالب، أعد فتح التبويب للمحاولة');
      console.error(error);
    });
    return loading;
  }

  function draw(target) {
    target.clearRect(0, 0, SIZE.width, SIZE.height);
    if (!state.ready) {
      target.fillStyle = '#234984'; target.fillRect(0, 0, SIZE.width, SIZE.height);
      return;
    }
    target.drawImage(templates[`${state.type}-${state.language}`], 0, 0);
    for (const side of ['left', 'right']) {
      const slot = state[side], f = FRAMES[side];
      // The untouched template is rendered byte-for-byte at its original size.
      if (slot.defaultSide === side && slot.zoom === 1 && !slot.panX && !slot.panY) continue;
      const p = placement(slot.image.naturalWidth || slot.image.width, slot.image.naturalHeight || slot.image.height, f, slot.zoom, slot.panX, slot.panY);
      target.save();
      target.beginPath(); target.roundRect(f.x, f.y, f.width, f.height, f.radius); target.clip();
      target.fillStyle = '#fff'; target.fillRect(f.x, f.y, f.width, f.height);
      target.drawImage(slot.image, p.x, p.y, p.width, p.height);
      target.restore();
    }
  }

  function sync() {
    const slot = state[state.activeSide];
    el('correspondenceType').value = state.type;
    el('correspondenceLanguage').textContent = state.language === 'ar' ? 'اسم الوكالة: عربي — التبديل إلى English' : 'Agency: English — التبديل إلى العربية';
    el('correspondenceLanguage').setAttribute('aria-pressed', String(state.language === 'en'));
    el('correspondenceSelected').textContent = state.activeSide === 'left' ? 'الصورة اليسرى' : 'الصورة اليمنى';
    for (const side of ['left', 'right']) {
      const button = el(side === 'left' ? 'correspondenceLeft' : 'correspondenceRight');
      button.classList.toggle('active', side === state.activeSide);
      button.setAttribute('aria-pressed', String(side === state.activeSide));
    }
    el('correspondenceName').textContent = slot?.name || 'جارٍ تحميل القالب…';
    for (const key of ['zoom', 'panX', 'panY']) {
      const input = el(`correspondence${key[0].toUpperCase()}${key.slice(1)}`);
      input.disabled = !state.ready;
      input.value = slot?.[key] ?? (key === 'zoom' ? 1 : 0);
      el(`${input.id}Out`).value = key === 'zoom' ? `${Math.round((slot?.zoom || 1) * 100)}%` : `${Math.round(slot?.[key] || 0)}`;
    }
    ['correspondenceSwap', 'correspondenceReset', 'correspondenceZoomIn', 'correspondenceShrink', 'correspondenceChoose', 'correspondenceRestore'].forEach(id => { el(id).disabled = !state.ready; });
    if (callbacks?.isActive()) {
      el('exportOne').disabled = !state.ready;
      el('reference').src = `assets/correspondence-${state.type}-${state.language}.png`;
    }
  }

  function changed() {
    revision++;
    if (downloadUrl) { URL.revokeObjectURL(downloadUrl); downloadUrl = ''; }
    el('correspondenceDownload').hidden = true;
    sync(); callbacks?.onChange();
  }
  async function download() {
    if (!state.ready) return;
    const output = document.createElement('canvas'), version = revision;
    output.width = SIZE.width; output.height = SIZE.height;
    draw(output.getContext('2d'));
    const blob = await new Promise((resolve, reject) => output.toBlob(value => value ? resolve(value) : reject(new Error('PNG export failed')), 'image/png'));
    if (version !== revision) return callbacks?.onStatus('تغيّر التصميم، اضغط التحميل مجدداً');
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = URL.createObjectURL(blob);
    const link = el('correspondenceDownload');
    link.href = downloadUrl; link.download = `sana-${state.type}-${state.language}.png`; link.hidden = false;
    link.click(); callbacks?.onStatus('الصورة كاملة جاهزة للتنزيل');
  }
  function select(side) { if (side && side !== state.activeSide) { state.activeSide = side; sync(); } }
  function swap() {
    if (!state.ready) return;
    [state.left, state.right] = [state.right, state.left];
    changed(); callbacks?.onStatus('تم تبديل موضعي الصورتين');
  }

  async function setFile(side, file) {
    if (!file?.type.startsWith('image/')) return callbacks?.onStatus('اختر صورة صالحة');
    await ensureLoaded();
    if (!state.ready) return;
    const objectUrl = URL.createObjectURL(file), image = new Image();
    try {
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = objectUrl; });
      if (state[side].objectUrl) URL.revokeObjectURL(state[side].objectUrl);
      state[side] = { image, name: file.name || 'صورة من الحافظة', objectUrl, zoom: 1, panX: 0, panY: 0 };
      state.activeSide = side;
      changed(); callbacks?.onStatus(`تمت إضافة الصورة داخل الإطار ${side === 'left' ? 'الأيسر' : 'الأيمن'}`);
    } catch (_) { URL.revokeObjectURL(objectUrl); callbacks?.onStatus('تعذّر فتح الصورة'); }
  }

  function point(event) {
    const r = callbacks.canvas.getBoundingClientRect();
    return { x: (event.clientX - r.left) * SIZE.width / r.width, y: (event.clientY - r.top) * SIZE.height / r.height };
  }
  function sideAt(event) { const p = point(event); return pointSide(p.x, p.y); }

  function init(options) {
    callbacks = options;
    el('correspondenceType').addEventListener('change', event => { state.type = event.target.value; changed(); });
    el('correspondenceLanguage').addEventListener('click', () => { state.language = state.language === 'ar' ? 'en' : 'ar'; changed(); });
    el('correspondenceSwap').addEventListener('click', swap);
    el('correspondenceLeft').addEventListener('click', () => select('left'));
    el('correspondenceRight').addEventListener('click', () => select('right'));
    let uploadSide = 'left';
    el('correspondenceChoose').addEventListener('click', () => { uploadSide = state.activeSide; el('correspondenceUpload').click(); });
    el('correspondenceUpload').addEventListener('change', event => { if (event.target.files[0]) setFile(uploadSide, event.target.files[0]); event.target.value = ''; });
    for (const key of ['zoom', 'panX', 'panY']) el(`correspondence${key[0].toUpperCase()}${key.slice(1)}`).addEventListener('input', event => {
      if (state.ready) { state[state.activeSide][key] = Number(event.target.value); changed(); }
    });
    for (const [id, delta] of [['correspondenceZoomIn', .1], ['correspondenceShrink', -.1]]) el(id).addEventListener('click', () => {
      const slot = state[state.activeSide]; if (slot) { slot.zoom = clamp(slot.zoom + delta, 1, 4); changed(); }
    });
    el('correspondenceReset').addEventListener('click', () => { Object.assign(state[state.activeSide], { zoom: 1, panX: 0, panY: 0 }); changed(); });
    el('correspondenceRestore').addEventListener('click', () => {
      const side = state.activeSide; if (state[side].objectUrl) URL.revokeObjectURL(state[side].objectUrl);
      state[side] = defaultPortrait(templates['call-ar'], side); changed();
    });
    const canvas = options.canvas;
    canvas.addEventListener('pointermove', event => {
      if (!callbacks.isActive() || !state.ready) return;
      if (!drag) { const side = sideAt(event); select(side); canvas.style.cursor = side ? 'grab' : 'default'; return; }
      const p = point(event), slot = state[drag.side];
      slot.panX = drag.limitX ? clamp(drag.panX + (p.x - drag.x) * 100 / drag.limitX, -100, 100) : 0;
      slot.panY = drag.limitY ? clamp(drag.panY + (p.y - drag.y) * 100 / drag.limitY, -100, 100) : 0;
      changed();
    });
    canvas.addEventListener('pointerdown', event => {
      if (!callbacks.isActive() || !state.ready || event.button !== 0) return;
      const side = sideAt(event); if (!side) return;
      event.preventDefault(); select(side); canvas.focus({ preventScroll: true });
      const slot = state[side], p = point(event);
      const bounds = placement(slot.image.naturalWidth || slot.image.width, slot.image.naturalHeight || slot.image.height, FRAMES[side], slot.zoom);
      drag = { side, ...p, panX: slot.panX, panY: slot.panY, limitX: bounds.limitX, limitY: bounds.limitY };
      canvas.setPointerCapture(event.pointerId); canvas.style.cursor = 'grabbing';
    });
    const endDrag = () => { drag = null; canvas.style.cursor = ''; };
    canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag); canvas.addEventListener('lostpointercapture', endDrag);
    canvas.addEventListener('wheel', event => {
      if (!callbacks.isActive() || !state.ready) return;
      const side = sideAt(event); if (!side) return;
      event.preventDefault(); select(side);
      state[side].zoom = clamp(state[side].zoom + (event.deltaY < 0 ? .1 : -.1), 1, 4); changed();
    }, { passive: false });
    sync();
  }
  return { SIZE, FRAMES, state, placement, pointSide, init, ensureLoaded, sync, draw, select, setFile, sideAt, download,
    filename: () => `sana-${state.type}-${state.language}.png` };
})();
if (typeof module !== 'undefined') module.exports = CorrespondenceEditor;
