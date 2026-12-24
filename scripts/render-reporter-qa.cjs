/* Offline font/raster verification; optional @napi-rs/canvas is used only by QA. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const [rendererPath, outputPath] = process.argv.slice(2);
if (!rendererPath || !outputPath) throw new Error('Usage: node scripts/render-reporter-qa.cjs <canvas-module-directory> <output-directory>');
const { createCanvas, loadImage, GlobalFonts } = require(path.resolve(rendererPath));
const root = path.resolve(__dirname, '..');
GlobalFonts.registerFromPath(path.join(root, 'assets/Ghroob-Bold.otf'), 'GhroobBoldRound');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const context = vm.createContext({ ReporterLayout: require('../reporter-layout.js'), MODE_CONFIGS:{reporter:{width:1080}} });
vm.runInContext(source.slice(source.indexOf('const REPORTER_DEFAULTS ='), source.indexOf('const settings =')), context);
vm.runInContext(source.slice(source.indexOf('const stretchable ='), source.indexOf('function drawAlbumGradients(')), context);
vm.runInContext(source.slice(source.indexOf('function reporterTextLayout('), source.indexOf('function drawReporterMode(')), context);
const titles=['بدأ اجتماع رجال الأعمال السوري التركي في دمشق','بالشمال السوري إلى حي التضامن والحجر الأسود بدمشق','الرئيس يجتمع مع وفد من رجال الأعمال السوريين والأتراك لبحث فرص التعاون الاقتصادي والاستثمار وإعادة الإعمار وتطوير المشاريع المشتركة في العاصمة دمشق','لا إلا إلى كلام اجتماع التعاون وإقامة العلاقات','بدأ اجتماع\nرجال الأعمال\nالسوري التركي\nفي دمشق'];
const referenceTitle=titles[0]+' '+titles[0];
titles.push(referenceTitle);
const clean=text=>text.replace(/ـ/g,'').replace(/\s+/gu,' ').trim();
let checks=0;
const reports=[];
function check(ok,message){assert.ok(ok,message);checks++;}
(async()=>{
 fs.mkdirSync(outputPath,{recursive:true});
 const badge=await loadImage(path.join(root,'assets/reporter-badge.png'));
 const essential=await loadImage(path.join(root,'assets/reporter-essential.png'));
 for(const count of [3,4]) for(const text of titles){
   const canvas=createCanvas(1080,1350),ctx=canvas.getContext('2d');ctx.direction='rtl';ctx.textAlign='right';
   const slide={reporterTitle:text,reporterLineCount:count,reporterManualLines:text.includes('\n'),reporterConcentration:text===referenceTitle?35:100};
   const layout=context.reporterTextLayout(ctx,slide);
   check(layout.lines.length===count,'Wrong line count');check(clean(layout.lines.join(' '))===clean(text),'Words lost');
   check(layout.startY-layout.ascent>=layout.box.top-.01,'Text overlaps badge');check(layout.startY+(count-1)*layout.advance+layout.descent<=layout.box.bottom+.01,'Text overlaps footer');
   const rendered=[];
   for(let i=0;i<layout.lines.length;i++){
     const output=context.reporterLineOutput(ctx,layout.lines[i],layout,slide,i);rendered.push(output);
     const ink=context.reporterInkWidth(ctx.measureText(output));
     check(clean(output)===clean(layout.lines[i]),'Kashida changed words');check(ink<=780.01,'Text too wide');
     if (text===titles[0]) {
       check(780-ink<ctx.measureText('ـ').width+.01,'Spare width left for a full tatweel');
       check(output.split(' ').every(word=>word.includes('ـ')),'A word with safe joins was skipped');
     }
     const maxLength=Math.max(0,...[...output.matchAll(/ـ+/gu)].map(m=>m[0].length));
     check(maxLength*ctx.measureText('ـ').width<=layout.fontSize*3.2+1,'Runaway kashida');
   }
   context.drawReporterTitle(ctx,slide);
   const pixels=ctx.getImageData(0,0,1080,1350).data;let top=1350,bottom=-1,left=1080,right=-1;
   for(let y=0;y<1350;y++)for(let x=0;x<1080;x++)if(pixels[(y*1080+x)*4+3]>16){top=Math.min(top,y);bottom=Math.max(bottom,y);left=Math.min(left,x);right=Math.max(right,x);}
   check(top>=layout.box.top-2&&bottom<=layout.box.bottom+2,`Actual ink out of safe area ${top}-${bottom}`);check(left>=148&&right<=931,`Actual ink too wide ${left}-${right}`);
   const png=canvas.toBuffer('image/png');check(png.readUInt32BE(16)===1080&&png.readUInt32BE(20)===1350,'Wrong PNG dimensions');
   const edges=[];
   for (let row=0;row<count;row++){
     const y0=Math.floor(layout.startY+row*layout.advance-layout.ascent);
     const y1=Math.ceil(layout.startY+row*layout.advance+layout.descent);
     let edge=-1, first=1080;
     for(let y=y0;y<y1;y++) for(let x=0;x<1080;x++) if(pixels[(y*1080+x)*4+3]>16){edge=Math.max(x,edge);first=Math.min(x,first);}
     if (layout.natural) {
       check(Math.abs((first+edge+1)/2-540)<=2,'Natural line off center');
       check(edge-first+1>715,'Natural row too narrow');
     } else {
       check(Math.abs(edge+1-930)<=2,`Row ${row+1} right edge at ${edge}`);
       if (rendered[row].includes(' ')) check(Math.abs(first-150)<=2,`Row ${row+1} left edge at ${first}`);
     }
     edges.push([first,edge]);
   }
   reports.push({count,text,font:layout.fontSize,lines:rendered,edges,ink:{left,top,right,bottom}});
   if(text===referenceTitle&&count===3){
     check(rendered.join(' ')===referenceTitle,'The balanced reference should need no tatweel');
     check(Math.abs(top-840)<=5&&Math.abs(bottom-1104)<=5,`Reference height ${top}..${bottom}`);
     const expected=[[168,908],[157,919],[151,925]];
     edges.forEach(([l,r],i)=>check(Math.abs(l-expected[i][0])<=5&&Math.abs(r-expected[i][1])<=5,`Reference row ${i+1}: ${l}..${r}`));
   }
   if(text===titles[0]||text===referenceTitle){
     ctx.globalCompositeOperation='destination-over';ctx.fillStyle='#193d6e';ctx.fillRect(0,0,1080,1350);ctx.globalCompositeOperation='source-over';
     ctx.drawImage(badge,508,654,441,112);ctx.drawImage(essential,75,100,930,1150);
     fs.writeFileSync(path.join(outputPath,`reporter-${text===referenceTitle?'reference-':''}${count}-lines.png`),canvas.toBuffer('image/png'));
   }
 }
 fs.writeFileSync(path.join(outputPath,'font-verification.json'),JSON.stringify({checks,reports,browserUI:'Unverified: CUA sandbox startup failure'},null,2));
 console.log(`PASS: ${checks} actual-font/raster/PNG checks; examples in ${outputPath}`);
})().catch(error=>{console.error(error);process.exitCode=1;});
