// Extract the reusable stationery only. The scanned document is never a site asset.
const fs = require('node:fs');
const path = require('node:path');
const [renderer, template] = process.argv.slice(2);
if (!renderer || !template) throw Error('Usage: node scripts/build-decree-frame.cjs <canvas-module-directory> <template.png>');
const {createCanvas, loadImage} = require(path.resolve(renderer));

async function build() {
  const image = await loadImage(template);
  if (image.width !== 1080 || image.height !== 1440) throw Error('Expected the 1080 × 1440 SANA template');
  const frame = createCanvas(image.width, image.height);
  const ctx = frame.getContext('2d');
  ctx.drawImage(image, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.roundRect(143, 100, 777, 1133, [45, 0, 0, 45]);
  ctx.fill();
  fs.writeFileSync(path.join(__dirname, '../assets/decree-frame.png'), frame.toBuffer('image/png'));
}
build().catch(error => { console.error(error); process.exitCode = 1; });
