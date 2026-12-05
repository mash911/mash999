const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const helpers = source.slice(source.indexOf('const stretchable ='), source.indexOf('function drawAlbumGradients('));
const context = vm.createContext({});
vm.runInContext(helpers, context);
const endSlots = (text) => Array.from(context.wordKashidaSlots(text, 100));

test('places kashidas immediately before the final Arabic letter, including punctuation and vowels', () => {
  assert.deepEqual(endSlots('دمشق، بدمشق!'), [3, 10]);
  assert.deepEqual(endSlots('دِمَشْقٌ'), [6]);
  assert.deepEqual(endSlots('الماليّة'), [7]);
});

test('protects lam–alef ligatures and letters that cannot connect', () => {
  for (const word of ['لا', 'الا', 'إلا', 'إلى', 'الى', 'وإلى', 'إِلَى', 'كلام', 'لَا', 'لإ', 'لآ', 'لٱ', 'شيء', 'د', 'دم']) {
    assert.deepEqual(endSlots(word), [], word);
  }
  assert.deepEqual(endSlots('كلامهم'), [5]);
  assert.deepEqual(endSlots('سوريا'), [4]);
});

const target = { measureText: (text) => ({ width: [...text].length * 10 }) };
test('redistributes the screenshot title across safe word endings without exceeding the line width', () => {
  const line = 'بالشمال السوري إلى حي التضامن والحجر الأسود بدمشق';
  const output = context.justifyArabicLine(target, line, 780, true, 100, 0, 0, 100);
  assert.equal(output.replace(/ـ/g, ''), line);
  assert.match(output, /بدمشـ+ق/u);
  assert.ok(!output.includes('إلـى'));
  assert.ok(!output.includes('دمـش'));
  assert.ok(target.measureText(output).width <= 780);
  const allowed = new Set(endSlots(line));
  let originalIndex = 0;
  for (const char of output) {
    if (char === 'ـ') assert.ok(allowed.has(originalIndex));
    else originalIndex++;
  }
});

test('leaves protected-only lines, disabled justification, and full-width lines unchanged', () => {
  assert.equal(context.justifyArabicLine(target, 'لا إلا كلام', 780, true, 100, 35, 0, 100), 'لا إلا كلام');
  assert.equal(context.justifyArabicLine(target, 'دمشق', 780, false, 100, 35, 0, 100), 'دمشق');
  assert.equal(context.justifyArabicLine(target, 'دمشق', 40, true, 100, 35, 0, 100), 'دمشق');
});

test('keeps the existing distribution available for other templates', () => {
  assert.deepEqual(Array.from(context.kashidaSlots('كلام')), [1]);
  assert.match(context.justifyArabicLine(target, 'كلام', 90, true, 80, 35), /^كـ+لام$/);
});

test('moves the position within each word while keeping lam–alef intact', () => {
  assert.deepEqual(Array.from(context.wordKashidaSlots('دمشق، التضامن', 0)), [2, 8]);
  assert.deepEqual(endSlots('دمشق، التضامن'), [3, 12]);
  for (const position of [0, 35, 70, 99, 100]) {
    const text = 'لا إلا كلام إلى لَا';
    for (const slot of context.wordKashidaSlots(text, position)) {
      assert.notEqual(text.slice(slot - 1, slot + 1), 'لا');
    }
  }
});

test('concentration narrows the active words and reshuffling changes the selected word', () => {
  const line = 'دمشق حلب حمص';
  const justify = (concentration, seed) => context.justifyArabicLine(target, line, 400, true, 100, concentration, seed, 100);
  const distributed = justify(0, 0);
  const concentrated = justify(100, 0);
  const reshuffled = justify(100, 1);
  assert.equal(distributed.split(' ').filter((word) => word.includes('ـ')).length, 3);
  assert.equal(concentrated.split(' ').filter((word) => word.includes('ـ')).length, 1);
  assert.notEqual(concentrated, reshuffled);
  assert.equal(reshuffled.replace(/ـ/g, ''), line);
});
