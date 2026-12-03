import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import { type PageData, type Rect, type Line, type Crop, type Result, candidates, overlaps, isRemarkText } from './core';
const assets=new URL('pdfjs/',document.baseURI).href;
GlobalWorkerOptions.workerSrc=assets+'pdf.worker.min.mjs';
export async function openPdf(bytes:Uint8Array):Promise<PDFDocumentProxy>{
 return getDocument({data:bytes.slice(),cMapUrl:assets+'cmaps/',cMapPacked:true,standardFontDataUrl:assets+'standard_fonts/',isEvalSupported:false,useSystemFonts:true,enableXfa:false,disableFontFace:false}).promise;
}
function transform(m:number[],n:number[]):number[]{return [m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];}
export async function extract(doc:PDFDocumentProxy,crop:Crop,progress:(n:number,total:number)=>void):Promise<PageData[]>{
 const pages:PageData[]=[];
 for(let n=1;n<=doc.numPages;n++){
  const page=await doc.getPage(n),v=page.getViewport({scale:1}),content=await page.getTextContent({disableNormalization:true});
  const parts:(Rect&{text:string;baseline:number})[]=[],all:Rect[]=[];let excluded=0;
  for(const item of content.items){if(!('str' in item)||!item.str.trim())continue;const t=transform(v.transform,item.transform);const h=Math.max(1,Math.hypot(t[2],t[3]),item.height*v.scale);const w=Math.max(1,item.width*v.scale);const horizontal=Math.abs(t[1])<Math.abs(t[0])*.15&&t[0]>0;
   const r={x:t[4],y:t[5]-h,w,h:h*1.22};
   // Non-horizontal items are excluded from clause reading, but raster checks still see them.
   if(horizontal)all.push(r);
   if(!horizontal||r.x<v.width*crop.left/100-1||r.x+r.w>v.width*crop.right/100+2||t[5]<v.height*crop.top/100||t[5]>v.height*crop.bottom/100){excluded++;continue;}
   parts.push({...r,text:item.str,baseline:t[5]});
  }
  parts.sort((a,b)=>a.baseline-b.baseline||a.x-b.x);
  const groups:typeof parts[]=[];for(const p of parts){const last=groups.at(-1);if(last&&Math.abs(last[0].baseline-p.baseline)<=Math.min(3,Math.max(1,p.h*.22)))last.push(p);else groups.push([p]);}
  const lines:Line[]=groups.map(g=>{g.sort((a,b)=>a.x-b.x);let text='',right=-Infinity;for(const p of g){if(text&&p.x-right>Math.max(.7,p.h*.13)&&!text.endsWith(' ')&&!p.text.startsWith(' '))text+=' ';text+=p.text;right=Math.max(right,p.x+p.w);}const x=Math.min(...g.map(p=>p.x)),y=Math.min(...g.map(p=>p.y));return {page:n,text,x,y,w:right-x,h:Math.max(...g.map(p=>p.y+p.h))-y,segments:g.map(({text,x,y,w,h,baseline})=>({text,x,y,w,h,baseline}))};});
  // Some verified files store remarks in PDF FreeText or Stamp annotations.
  const annotations=await page.getAnnotations({intent:'display'});
  for(const raw of annotations){const a=raw as {subtype?:string;rect?:number[];contentsObj?:{str?:string};contents?:string};const text=(a.contentsObj?.str||a.contents||'').trim();if((a.subtype!=='FreeText'&&a.subtype!=='Stamp')||!a.rect||!isRemarkText(text))continue;const rr=v.convertToViewportRectangle(a.rect);const r={x:Math.min(rr[0],rr[2]),y:Math.min(rr[1],rr[3]),w:Math.abs(rr[2]-rr[0]),h:Math.abs(rr[1]-rr[3])};if(r.x<v.width*crop.left/100||r.x+r.w>v.width*crop.right/100||r.y<v.height*crop.top/100||r.y+r.h>v.height*crop.bottom/100){excluded++;continue;}if(!lines.some(l=>overlaps(l,r,2)&&l.text.replace(/\s/g,'').toLowerCase()===text.replace(/\s/g,'').toLowerCase()))lines.push({...r,page:n,text});all.push(r);}
  lines.sort((a,b)=>a.y-b.y||a.x-b.x);
  pages.push({page:n,width:v.width,height:v.height,rotation:v.rotation,transform:[...v.transform],lines,all,excluded});page.cleanup();progress(n,doc.numPages);if(n%5===0)await new Promise(r=>setTimeout(r,0));
 }
 return pages;
}
function clearPixels(ctx:CanvasRenderingContext2D,r:Rect,scale:number):boolean{
 const x=Math.floor(r.x*scale),y=Math.floor(r.y*scale),w=Math.ceil(r.w*scale),h=Math.ceil(r.h*scale);if(x<0||y<0||x+w>ctx.canvas.width||y+h>ctx.canvas.height)return false;
 const data=ctx.getImageData(x,y,w,h).data;for(let i=0;i<data.length;i+=4)if(data[i+3]>20&&(data[i]<248||data[i+1]<248||data[i+2]<248))return false;return true;
}
export async function locateRemarks(doc:PDFDocumentProxy,pages:PageData[],results:Result[],crop:Crop,progress:(n:number,total:number)=>void):Promise<void>{
 const byPage=new Map<number,Result[]>();for(const r of results){const line=r.current?.lines.at(-1);if(!line)continue;const a=byPage.get(line.page)||[];a.push(r);byPage.set(line.page,a);}
 let done=0;for(const [n,rows] of byPage){const p=pages[n-1],page=await doc.getPage(n),scale=Math.min(1.5,1800/Math.max(p.width,p.height));const viewport=page.getViewport({scale});const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('Canvas unavailable');await page.render({canvasContext:ctx,viewport,background:'rgb(255,255,255)'}).promise;
 const reserved:Rect[]=[];
 for(const row of rows){const l=row.current!.lines.at(-1)!;const width=row.label.length*5.5+6;const safe=(r:Rect)=>!reserved.some(a=>overlaps(a,r,2))&&clearPixels(ctx,r,scale);const normal=p.rotation===0&&Math.abs(p.transform[0]-1)<.001&&Math.abs(p.transform[3]+1)<.001;
  let pos=normal?candidates(l,p,width,11,crop).find(safe):undefined;
  if(pos){row.placement='stamp';row.position=pos;reserved.push(pos);continue;}
  // A real PDF sticky-note annotation, anchored only in a blank nearby area.
  const opts=[...candidates(l,p,20,20,crop),{x:Math.min(p.width-22,l.x+l.w+4),y:l.y,w:20,h:20},{x:l.x-23,y:l.y,w:20,h:20},{x:p.width-24,y:l.y,w:20,h:20}];
  pos=opts.find(r=>r.x>=1&&r.y>=1&&r.x+r.w<p.width&&r.y+r.h<p.height&&!p.all.some(a=>overlaps(a,r,1))&&safe(r));
  if(pos){row.placement='comment';row.position=pos;reserved.push(pos);}else row.placement='manual';
 }
 canvas.width=0;canvas.height=0;page.cleanup();progress(++done,byPage.size);if(done%3===0)await new Promise(r=>setTimeout(r,0));
 }
}
export async function preview(doc:PDFDocumentProxy,pageNum:number,canvas:HTMLCanvasElement):Promise<void>{const page=await doc.getPage(pageNum);const v0=page.getViewport({scale:1});const viewport=page.getViewport({scale:Math.min(1.6,1000/v0.width)});canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canvas unavailable');await page.render({canvasContext:ctx,viewport}).promise;}
