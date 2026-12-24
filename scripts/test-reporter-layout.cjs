const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const layout = require('../reporter-layout.js');
const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const helpers = source.slice(source.indexOf('const stretchable ='), source.indexOf('function drawAlbumGradients('));
const context = vm.createContext({}); vm.runInContext(helpers, context);
const target = { font: '', measureText(text) { const size=parseFloat(this.font)||86; return { width: [...text].reduce((sum,c)=>sum+(c===' '? .28:c==='ـ'?.18:.52),0)*size, actualBoundingBoxAscent:size*.8,actualBoundingBoxDescent:size*.25 }; } };
const title='بدأ اجتماع رجال الأعمال السوري التركي في دمشق';
const normalize=text=>text.replace(/\s+/gu,' ').trim();
function check(text, count, options={}) {
  const result=layout.fit(target,text,{lineCount:count,fontSize:86,...options});
  assert.equal(normalize(result.lines.join(' ')),normalize(text));
  assert.equal(result.lines.length,Math.min(count,text.trim().split(/\s+/u).length));
  assert.ok(Math.max(...result.widths)<=layout.BOX.width+1e-6);
  assert.ok(result.startY-result.ascent>=layout.BOX.top-1e-6);
  assert.ok(result.startY+(result.lines.length-1)*result.advance+result.descent<=layout.BOX.bottom+1e-6);
  return result;
}
test('keeps the screenshot title complete in both 3 and 4 lines',()=>{check(title,3);check(title,4);});
test('shrinks actual font size for a long headline instead of slicing off words',()=>{const result=check('الرئيس يجتمع مع وفد من رجال الأعمال السوريين والأتراك لبحث فرص التعاون الاقتصادي والاستثمار وإعادة الإعمار وتطوير المشاريع المشتركة في العاصمة دمشق',3);assert.ok(result.fontSize<86);});
test('honors manual 4-line breaks while fitting all text inside the branding area',()=>{const text='بدأ اجتماع\nرجال الأعمال\nالسوري التركي\nفي دمشق';assert.deepEqual(check(text,4,{manual:true,fontSize:105,lineHeight:1.6,y:1080}).lines,text.split('\n'));});
test('changing 3 manual lines to 4 redistributes all words',()=>{check('بدأ اجتماع رجال\nالأعمال السوري\nالتركي في دمشق',4,{manual:true});});
test('does not truncate even article-length input or an unusually long unbroken token',()=>{check(Array(90).fill('تعاون اقتصادي واستثمار').join(' '),4);check('س'.repeat(500),3);});
test('bounds every reporter kashida slot even when concentration selects a single word',()=>{
 target.font='86px GhroobBoldRound';const line='التركي في دمشق';const base=target.measureText(line).width;
 const output=context.justifyArabicLine(target,line,Math.min(780,base*1.14),true,100,100,0,100,{maxPerSlot:3});
 assert.equal(output.replace(/ـ/g,''),line);assert.ok(Math.max(0,...[...output.matchAll(/ـ+/gu)].map(m=>m[0].length))<=3);assert.ok(target.measureText(output).width<=base*1.14);
});
test('fitting never stretches or compresses glyphs horizontally',()=>{const draw=source.slice(source.indexOf('function drawReporterTitle('),source.indexOf('function drawReporterMode('));assert.ok(!draw.includes('scale('));assert.match(draw,/fillText\(output, 540, layout.startY \+ index \* layout.advance\)/);});
