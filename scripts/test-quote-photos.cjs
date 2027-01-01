const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('app.js');
const part = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const editor = [
  part('const QUOTE_DEFAULTS =', 'const REPORTER_DEFAULTS ='),
  part('function currentQuoteDraft(', 'function loadImage('),
  part('const pendingQuotePhotos =', 'function drawBackground('),
  part('function syncQuoteInputs(', 'function syncReporterInputs('),
  part('function bindQuoteRange(', 'function bindReporterRange('),
  part("$('quoteText').addEventListener", "$('reporterTitle').addEventListener"),
  part("$('deleteSlide').addEventListener", "$('exportOne').addEventListener"),
  "bindQuoteRange('quoteFont'); bindQuoteRange('quoteConcentration');"
].join('\n');

function setup() {
  const fields = {};
  const revoked = [];
  const ctx = vm.createContext({
    $: id => fields[id] ??= { addEventListener(type, listener) { this[type] = listener; } },
    currentMode: 'quotes', modeStates: { quotes: {} }, slides: [], selected: 0, coverId: null,
    MODE_CONFIGS: { quotes: { coverShade: 0, innerShade: 0 } },
    crypto: require('node:crypto'), isAlbumMode: () => ctx.currentMode === 'instagram',
    currentModeShade: () => 70, currentModeBlueShade: () => 55,
    URL: { createObjectURL: file => 'blob:' + file.name, revokeObjectURL: url => revoked.push(url) },
    loadImage: async src => ({ src }), removeLamAlefKashidas: text => text,
    renderFilmstrip() {}, scheduleRender() {}, showToast() {},
    syncControls() { if (ctx.currentMode === 'quotes') ctx.syncQuoteInputs(); }
  });
  vm.runInContext(editor, ctx);
  ctx.syncControls();
  ctx.edit = (id, value) => fields[id].input({ target: { value } });
  ctx.add = (names, append = false) => ctx.addFiles(names.map(name => ({ type: 'image/png', name })), { append });
  return Object.assign(ctx, { fields, revoked });
}

test('first photo uses the live quote draft, including edits during import and explicit empty values', async () => {
  const c = setup();
  c.edit('quoteText', 'الفقرة الأولى\n\nالفقرة الثانية');
  c.edit('personName', 'سارة');
  c.edit('jobTitle', '');
  c.edit('quoteFont', '37');
  c.edit('quoteConcentration', '0');
  c.fields.quoteReshuffle.click();
  c.fields.quoteKashida.change({ target: { checked: false } });
  const importing = c.add(['one']);
  c.edit('personName', 'سارة أحمد');
  await importing;
  const slide = c.current();
  assert.deepEqual(c.quoteFields(slide), c.quoteFields(c.currentQuoteDraft()));
  assert.equal(slide.quoteText, 'الفقرة الأولى\n\nالفقرة الثانية');
  assert.equal(slide.personName, 'سارة أحمد');
  assert.equal(slide.jobTitle, '');
  assert.equal(slide.quoteFont, 37);
  assert.equal(slide.quoteConcentration, 0);
  assert.equal(slide.quoteKashida, false);
  assert.equal(slide.quoteKashidaSeed, 1);
});

test('replacement only changes the selected photo, even after switching selection while loading', async () => {
  const c = setup();
  await c.add(['one', 'two']);
  const slide = c.current();
  c.edit('jobTitle', 'مديرة التحرير');
  Object.assign(slide, { zoom: 1.5, panX: -2, panY: 3, fit: 'contain' });
  const loading = c.add(['new']);
  c.edit('quoteText', 'تعديل أثناء التحميل');
  const before = { ...slide };
  c.selected = 1;
  await loading;
  assert.equal(c.slides.length, 2);
  assert.equal(c.slides[0], slide);
  assert.deepEqual({ ...slide }, { ...before, image: { src: 'blob:new' }, name: 'new' });
  assert.equal(c.current().name, 'two');
  assert.deepEqual(c.revoked, ['blob:one']);
});

test('append and multi-import use independent copies of the edited quote, never the stale draft', async () => {
  const c = setup();
  await c.add(['one']);
  c.edit('personName', 'عمر علي');
  c.edit('jobTitle', 'محرر');
  c.edit('quoteFont', '33');
  await c.add(['two'], true);
  assert.equal(c.selected, 1);
  assert.equal(c.current().personName, 'عمر علي');
  c.edit('personName', 'سارة أحمد');
  await c.add(['three', 'four']);
  assert.equal(c.slides.length, 4);
  assert.equal(c.current().quoteFont, 33);
  c.edit('jobTitle', 'مديرة');
  assert.equal(c.slides[0].personName, 'عمر علي');
  assert.equal(c.slides[3].personName, 'سارة أحمد');
  assert.equal(c.slides[3].jobTitle, 'محرر');
  assert.equal(new Set(c.slides.map(item => item.id)).size, 4);
});

test('removing the only photo keeps edited fields in the draft and the next slide', async () => {
  const c = setup();
  await c.add(['one']);
  c.edit('personName', 'نور');
  c.edit('quoteText', 'تصريح');
  c.edit('jobTitle', 'مديرة');
  c.edit('quoteFont', '40');
  const fields = c.quoteFields(c.current());
  c.fields.deleteSlide.click();
  assert.equal(c.slides.length, 0);
  assert.deepEqual(c.currentQuoteDraft(), fields);
  assert.equal(c.fields.personName.value, 'نور');
  await c.add(['new']);
  assert.deepEqual(c.quoteFields(c.current()), fields);
});

test('failed and out-of-order replacements cannot destroy the last successful photo', async () => {
  const c = setup();
  await c.add(['original']);
  c.loadImage = async () => { throw Error('invalid'); };
  await c.add(['bad']);
  assert.equal(c.current().name, 'original');
  assert.deepEqual(c.revoked, ['blob:bad']);
  let finish;
  c.loadImage = src => new Promise(resolve => { finish = () => resolve({ src }); });
  const slow = c.add(['slow']);
  const finishSlow = finish;
  const latest = c.add(['latest']);
  finish();
  await latest;
  finishSlow();
  await slow;
  assert.equal(c.current().image.src, 'blob:latest');
  assert.deepEqual(c.revoked, ['blob:bad', 'blob:original', 'blob:slow']);
});

test('ordinary album imports still append photos without quote fields', async () => {
  const c = setup();
  c.currentMode = 'instagram';
  await c.add(['one']);
  await c.add(['two']);
  assert.equal(c.slides.length, 2);
  assert.equal(c.coverId, c.slides[0].id);
  assert.equal(c.current().name, 'two');
  assert.equal('quoteText' in c.current(), false);
});

test('published quote controls and logic match the editor', () => {
  for (const file of ['app.js', 'index.html', 'quotes.css']) assert.equal(read('dist/' + file), read(file));
});
