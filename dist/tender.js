/* Tender artwork is an alpha foreground; uploaded photos always stay behind it. */
const TenderEditor = (() => {
  const SIZE = { width: 1920, height: 1080 };
  const state = { side: 'right', ready: false, image: null, objectUrl: '', name: '', zoom: 1, panX: 0, panY: 0, envelopeSize: 36, bottom: 0 };
  const assets = {};
  let callbacks, loading, drag, downloadUrl = '', revision = 0, uploadRevision = 0;
  const el = id => document.getElementById(id);
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  function placement(w, h, zoom = state.zoom, panX = state.panX, panY = state.panY) {
    const scale = Math.max(SIZE.width / w, SIZE.height / h) * clamp(zoom, 1, 4);
    const width = w * scale, height = h * scale;
    const limitX = Math.max(0, (width - SIZE.width) / 2), limitY = Math.max(0, (height - SIZE.height) / 2);
    return { x: -limitX + clamp(panX, -100, 100) * limitX / 100, y: -limitY + clamp(panY, -100, 100) * limitY / 100, width, height, limitX, limitY };
  }
  function envelopePlacement(w, h) {
    const width = SIZE.width * clamp(state.envelopeSize, 25, 55) / 100;
    const height = width * h / w;
    const margin = SIZE.width * .018;
    return { x: state.side === 'left' ? margin : SIZE.width - margin - width,
      y: SIZE.height - height - SIZE.height * clamp(state.bottom, 0, 20) / 100, width, height };
  }
  function trimAlpha(image) {
    const crop = document.createElement('canvas'); crop.width = image.naturalWidth; crop.height = image.naturalHeight;
    const c = crop.getContext('2d'); c.drawImage(image, 0, 0);
    const pixels = c.getImageData(0, 0, crop.width, crop.height).data;
    let left = crop.width, top = crop.height, right = -1, bottom = -1;
    for (let y = 0; y < crop.height; y++) for (let x = 0; x < crop.width; x++) {
      if (pixels[(y * crop.width + x) * 4 + 3] > 4) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
    }
    if (right < left) throw new Error('Empty envelope asset');
    const result = document.createElement('canvas'); result.width = right - left + 1; result.height = bottom - top + 1;
    result.getContext('2d').drawImage(crop, left, top, result.width, result.height, 0, 0, result.width, result.height);
    return result;
  }
  async function ensureLoaded() {
    if (state.ready) return;
    if (loading) return loading;
    loading = Promise.all(['left', 'right'].map(async side => {
      const image = new Image();
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = `assets/tender-envelope-${side}.png`; });
      assets[side] = trimAlpha(image);
    })).then(() => { state.ready = true; changed(); }).catch(error => { loading = null; callbacks?.onStatus('تعذّر تحميل الظرف، أعد فتح التبويب للمحاولة'); console.error(error); });
    return loading;
  }
  function draw(target) {
    target.clearRect(0, 0, SIZE.width, SIZE.height);
    target.fillStyle = '#dce4ed'; target.fillRect(0, 0, SIZE.width, SIZE.height);
    if (state.image) {
      const p = placement(state.image.naturalWidth || state.image.width, state.image.naturalHeight || state.image.height);
      target.drawImage(state.image, p.x, p.y, p.width, p.height);
      const shade = target.createLinearGradient(0, SIZE.height * .65, 0, SIZE.height);
      shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.22)');
      target.fillStyle = shade; target.fillRect(0, 0, SIZE.width, SIZE.height);
    } else {
      target.fillStyle = '#46617b'; target.textAlign = 'center'; target.font = '32px Tahoma';
      target.fillText('اختر صورة أو الصقها بـ Ctrl+V لتظهر خلف الظرف', SIZE.width / 2, SIZE.height * .35);
    }
    if (state.ready) {
      const image = assets[state.side], p = envelopePlacement(image.width, image.height);
      target.save(); target.shadowColor = 'rgba(0,0,0,.32)'; target.shadowBlur = 18; target.shadowOffsetY = 8;
      target.drawImage(image, p.x, p.y, p.width, p.height); target.restore();
    }
  }
  function sync() {
    for (const side of ['left', 'right']) {
      const button = el(side === 'left' ? 'tenderLeft' : 'tenderRight');
      button.classList.toggle('active', side === state.side); button.setAttribute('aria-pressed', String(side === state.side));
    }
    el('tenderImageName').textContent = state.name || 'لم تُضف صورة خلفية بعد';
    for (const key of ['zoom', 'panX', 'panY', 'envelopeSize', 'bottom']) {
      const id = `tender${key[0].toUpperCase()}${key.slice(1)}`, input = el(id);
      input.value = state[key]; input.disabled = ['zoom', 'panX', 'panY'].includes(key) ? !state.image : !state.ready;
      el(`${id}Out`).value = key === 'zoom' ? `${Math.round(state.zoom * 100)}%` : `${Math.round(state[key])}${key === 'envelopeSize' || key === 'bottom' ? '%' : ''}`;
    }
    el('tenderReset').disabled = !state.image;
    if (callbacks?.isActive()) {
      el('exportOne').disabled = !state.ready || !state.image;
      el('reference').src = `assets/tender-reference-${state.side}.png`;
    }
  }
  function changed() {
    revision++;
    if (downloadUrl) { URL.revokeObjectURL(downloadUrl); downloadUrl = ''; }
    el('tenderDownload').hidden = true;
    sync(); callbacks?.onChange();
  }
  async function setFile(file) {
    if (!file?.type.startsWith('image/')) return callbacks?.onStatus('اختر ملف صورة صالحاً');
    const request = ++uploadRevision, objectUrl = URL.createObjectURL(file), image = new Image();
    try {
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = objectUrl; });
      if (request !== uploadRevision) { URL.revokeObjectURL(objectUrl); return; }
      if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
      Object.assign(state, { image, objectUrl, name: file.name || 'صورة من الحافظة', zoom: 1, panX: 0, panY: 0 });
      changed(); callbacks?.onStatus('تم وضع الصورة خلف ظرف المناقصة');
    } catch (_) { URL.revokeObjectURL(objectUrl); callbacks?.onStatus('تعذّر فتح الصورة'); }
  }
  async function download() {
    if (!state.ready || !state.image) return;
    const version = revision, output = document.createElement('canvas'); output.width = SIZE.width; output.height = SIZE.height;
    draw(output.getContext('2d'));
    const blob = await new Promise((resolve, reject) => output.toBlob(value => value ? resolve(value) : reject(new Error('PNG export failed')), 'image/png'));
    if (version !== revision) return callbacks?.onStatus('تغيّر التصميم، اضغط التحميل مجدداً');
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = URL.createObjectURL(blob);
    const link = el('tenderDownload'); link.href = downloadUrl; link.download = `sana-tender-${state.side}.png`; link.hidden = false;
    link.click(); callbacks?.onStatus('المناقصة كاملة جاهزة للتنزيل');
  }
  function point(event) { const r = callbacks.canvas.getBoundingClientRect(); return { x: (event.clientX - r.left) * SIZE.width / r.width, y: (event.clientY - r.top) * SIZE.height / r.height }; }
  function init(options) {
    callbacks = options;
    for (const side of ['left', 'right']) el(side === 'left' ? 'tenderLeft' : 'tenderRight').addEventListener('click', () => { state.side = side; changed(); });
    el('tenderChoose').addEventListener('click', () => el('tenderUpload').click());
    el('tenderUpload').addEventListener('change', event => { if (event.target.files[0]) setFile(event.target.files[0]); event.target.value = ''; });
    for (const key of ['zoom', 'panX', 'panY', 'envelopeSize', 'bottom']) el(`tender${key[0].toUpperCase()}${key.slice(1)}`).addEventListener('input', event => { state[key] = Number(event.target.value); changed(); });
    el('tenderReset').addEventListener('click', () => { Object.assign(state, { zoom: 1, panX: 0, panY: 0 }); changed(); });
    options.canvas.addEventListener('pointerdown', event => {
      if (!callbacks.isActive() || !state.image || event.button !== 0) return;
      event.preventDefault(); options.canvas.focus({ preventScroll: true });
      const p = point(event), limits = placement(state.image.naturalWidth, state.image.naturalHeight);
      drag = { ...p, ...limits, startX: p.x, startY: p.y, panX: state.panX, panY: state.panY };
      options.canvas.setPointerCapture(event.pointerId);
    });
    options.canvas.addEventListener('pointermove', event => {
      if (!callbacks.isActive() || !drag) return;
      const p = point(event);
      state.panX = drag.limitX ? clamp(drag.panX + (p.x - drag.startX) * 100 / drag.limitX, -100, 100) : 0;
      state.panY = drag.limitY ? clamp(drag.panY + (p.y - drag.startY) * 100 / drag.limitY, -100, 100) : 0;
      changed();
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) options.canvas.addEventListener(event, () => { drag = null; });
    options.canvas.addEventListener('wheel', event => {
      if (!callbacks.isActive() || !state.image) return;
      event.preventDefault(); state.zoom = clamp(state.zoom + (event.deltaY < 0 ? .1 : -.1), 1, 4); changed();
    }, { passive: false });
    sync();
  }
  return { SIZE, state, placement, envelopePlacement, init, ensureLoaded, draw, sync, setFile, download };
})();
if (typeof module !== 'undefined') module.exports = TenderEditor;
