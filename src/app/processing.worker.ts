/// <reference lib="webworker" />
import { parsePages, compare, textRange, type ContentCrop, type PageData, type Result, type Rect, type TextSegment } from './core';
import { PDFDocument, PDFName, PDFArray, PDFHexString, StandardFonts, rgb } from 'pdf-lib';
function inverse(t:number[],x:number,y:number):[number,number]{const [a,b,c,d,e,f]=t,det=a*d-b*c;return [(d*(x-e)-c*(y-f))/det,(-b*(x-e)+a*(y-f))/det];}
function pdfRect(t:number[],r:Rect):number[]{const pts=[inverse(t,r.x,r.y),inverse(t,r.x+r.w,r.y),inverse(t,r.x,r.y+r.h),inverse(t,r.x+r.w,r.y+r.h)];return [Math.min(...pts.map(p=>p[0])),Math.min(...pts.map(p=>p[1])),Math.max(...pts.map(p=>p[0])),Math.max(...pts.map(p=>p[1]))];}
async function annotate(bytes:Uint8Array,pages:PageData[],rows:Result[]){
 const doc=await PDFDocument.load(bytes,{updateMetadata:false});const font=await doc.embedFont(StandardFonts.HelveticaBold);let i=0;
 for(const r of rows){const line=r.current?.lines.at(-1),pos=r.position;if(!line||!pos||r.placement==='manual')continue;const p=doc.getPage(line.page-1),t=pages[line.page-1].transform,label=r.label,color=r.status==='Comply'?rgb(.04,.16,.34):r.status==='Tag Mismatch'?rgb(.45,.28,0):rgb(.5,.05,.08);
  if(r.placement==='stamp'){const [x,y]=inverse(t,pos.x+1,pos.y+10);p.drawText(label,{x,y,font,size:9,color});}
  else if(r.placement==='comment'){
   const rect=pdfRect(t,pos);const context=doc.context;const annotation=context.obj({Type:PDFName.of('Annot'),Subtype:PDFName.of('Text'),Rect:rect,Contents:PDFHexString.fromText(label+'\nSection '+r.current!.section+', point '+r.current!.number+'\n'+r.reason),T:PDFHexString.fromText('STATCOM comparator'),Name:PDFName.of('Comment'),C:r.status==='Comply'?[.04,.16,.34]:r.status==='Tag Mismatch'?[.45,.28,0]:[.5,.05,.08],F:4,Open:false,P:p.ref});
   const ref=context.register(annotation);let annots=p.node.lookupMaybe(PDFName.of('Annots'),PDFArray);if(!annots){annots=context.obj([]);p.node.set(PDFName.of('Annots'),annots);}annots.push(ref);
  }
  if(++i%50===0)postMessage({type:'progress',message:`Writing PDF remarks: ${i}`});
 }
 const output=await doc.save({useObjectStreams:false,addDefaultPage:false});postMessage({type:'done',bytes:output},[output.buffer as ArrayBuffer]);
}
function wordPattern(search:string):RegExp{return new RegExp(`(?<![\\p{L}\\p{N}_])${search.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?![\\p{L}\\p{N}_])`,'giu');}
async function extractContent(bytes:Uint8Array,pages:PageData[],crops:ContentCrop[],search:string,replacement:string){
 const doc=await PDFDocument.load(bytes,{updateMetadata:false});if(doc.getPageCount()!==pages.length||crops.length!==pages.length)throw new Error('Page extraction and PDF page counts do not match.');
 const font=await doc.embedFont(StandardFonts.Helvetica),fallbackPages=crops.filter(c=>c.fallback).map(c=>c.page);let replacements=0,fitWarnings=0;
 for(let i=0;i<pages.length;i++){
  const data=pages[i],crop=crops[i],page=doc.getPage(i),t=data.transform,rect=pdfRect(t,crop.rect);
  if(![...rect].every(Number.isFinite)||rect[2]<=rect[0]||rect[3]<=rect[1])throw new Error(`Invalid content crop detected on page ${i+1}.`);
  if(search){
   for(const line of data.lines){
    const segments:TextSegment[]=line.segments?.length?line.segments:[{x:line.x,y:line.y,w:line.w,h:line.h,text:line.text,baseline:line.y+line.h/1.22}];
    for(const segment of segments){
     for(const match of segment.text.matchAll(wordPattern(search))){
      const start=match.index??0,matchRect=textRange(segment,start,match[0].length,text=>font.widthOfTextAtSize(text,1)),viewportX=matchRect.x,matchWidth=matchRect.w;
      if(viewportX<crop.rect.x||viewportX+matchWidth>crop.rect.x+crop.rect.w||segment.baseline<crop.rect.y||segment.baseline>crop.rect.y+crop.rect.h)continue;
      const redaction=pdfRect(t,{x:Math.max(crop.rect.x,viewportX-2),y:segment.y,w:Math.min(crop.rect.x+crop.rect.w,viewportX+matchWidth+2)-Math.max(crop.rect.x,viewportX-2),h:segment.h});
      page.drawRectangle({x:redaction[0],y:redaction[1],width:redaction[2]-redaction[0],height:redaction[3]-redaction[1],color:rgb(1,1,1)});
      if(replacement){const [x,y]=inverse(t,viewportX,segment.baseline),baseSize=Math.min(12,Math.max(4,segment.h/1.22)),size=Math.min(baseSize,matchWidth/Math.max(.01,font.widthOfTextAtSize(replacement,1)));if(size<baseSize*.7)fitWarnings++;page.drawText(replacement,{x,y,font,size,color:rgb(.05,.05,.05)});}
      replacements++;
     }
    }
   }
  }
  if(crop.mask){
   const mask=pdfRect(t,crop.mask);
   page.drawRectangle({x:mask[0],y:mask[1],width:mask[2]-mask[0],height:mask[3]-mask[1],color:rgb(1,1,1)});
  }
  page.setMediaBox(rect[0],rect[1],rect[2]-rect[0],rect[3]-rect[1]);page.setCropBox(rect[0],rect[1],rect[2]-rect[0],rect[3]-rect[1]);
  if((i+1)%10===0)postMessage({type:'progress',message:`Preparing extracted PDF: page ${i+1} / ${pages.length}`});
 }
 const output=await doc.save({useObjectStreams:false,addDefaultPage:false});postMessage({type:'content-extracted',bytes:output,replacements,fallbackPages,fitWarnings},[output.buffer as ArrayBuffer]);
}
addEventListener('message',async ({data})=>{try{if(data.type==='compare'){const reference=parsePages(data.reference,data.ignoreRepeated),current=parsePages(data.current,data.ignoreRepeated);postMessage({type:'compared',reference,current,rows:compare(reference,current)});}else if(data.type==='annotate')await annotate(data.bytes,data.pages,data.rows);else if(data.type==='extract-content')await extractContent(data.bytes,data.pages,data.crops,data.search,data.replacement);}catch(e){postMessage({type:'error',message:e instanceof Error?e.message:String(e)});}});
