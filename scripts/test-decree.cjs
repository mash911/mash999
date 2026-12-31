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
