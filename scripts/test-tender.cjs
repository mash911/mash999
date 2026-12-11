const assert = require('node:assert/strict');
const editor = require('../tender.js');
let count = 0;
for (const [w,h] of [[400,1600],[2400,400],[1920,1080],[900,900]]) for (const zoom of [1,2,4]) for(const panX of [-100,0,100]) for(const panY of [-100,0,100]) {
  const p = editor.placement(w,h,zoom,panX,panY), e=1e-7;
  assert.ok(p.x<=e && p.y<=e && p.x+p.width>=1920-e && p.y+p.height>=1080-e);
  assert.ok(Math.abs(p.width/p.height-w/h)<e); count++;
}
for (const size of [25,36,55]) for(const bottom of [0,20]) {
  editor.state.envelopeSize=size;editor.state.bottom=bottom;editor.state.side='left';const a=editor.envelopePlacement(1300,930);
  editor.state.side='right';const b=editor.envelopePlacement(1300,930);
  assert.equal(a.width,b.width);assert.equal(a.height,b.height);assert.equal(a.y,b.y);
  assert.ok(Math.abs(a.x+b.x+a.width-1920)<1e-7);
  assert.ok(a.x>=0 && a.y>=0 && b.x+b.width<=1920 && b.y+b.height<=1080);
  count++;
}
console.log(`Passed ${count} background crop, aspect-ratio, and two-sided foreground placement checks.`);
