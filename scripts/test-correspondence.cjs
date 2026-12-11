const assert = require('node:assert/strict');
const { placement, pointSide, FRAMES } = require('../correspondence.js');
// Cover must fill the fixed interior at every zoom/pan extreme, without
// changing aspect ratio or allowing blank strips past the photo.
let cases = 0;
for (const frame of Object.values(FRAMES)) for (const [w, h] of [[400, 1600], [2400, 400], [536, 590], [800, 800]]) {
  for (const zoom of [1, 1.5, 4]) for (const panX of [-100, 0, 100]) for (const panY of [-100, 0, 100]) {
    const p = placement(w, h, frame, zoom, panX, panY), epsilon = 1e-7;
    assert.ok(p.x <= frame.x + epsilon && p.y <= frame.y + epsilon);
    assert.ok(p.x + p.width >= frame.x + frame.width - epsilon);
    assert.ok(p.y + p.height >= frame.y + frame.height - epsilon);
    assert.ok(Math.abs(p.width / p.height - w / h) < epsilon);
    cases++;
  }
}
assert.equal(pointSide(500, 500), 'left');
assert.equal(pointSide(1400, 500), 'right');
assert.equal(pointSide(990, 550), undefined); // Phone icon isn't a portrait.
assert.equal(pointSide(FRAMES.left.x, FRAMES.left.y), undefined); // Rounded corner.
assert.equal(pointSide(1900, 1000), undefined);
console.log(`Passed ${cases} bounded crop/aspect cases and rounded-frame hit testing.`);
