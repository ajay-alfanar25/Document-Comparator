export type Rect = {x:number;y:number;w:number;h:number};
export type TextSegment = Rect & {text:string;baseline:number};
export function textRange(segment:TextSegment,start:number,length:number,measure:(text:string)=>number):Rect{
 const clamp=(n:number)=>Math.max(0,Math.min(1,n));let total=0,prefix=0,match=0,valid=false;
 try{total=measure(segment.text);prefix=measure(segment.text.slice(0,start));match=measure(segment.text.slice(start,start+length));valid=Number.isFinite(total)&&total>0&&Number.isFinite(prefix)&&Number.isFinite(match)&&match>0;}catch{}
 const startRatio=valid?clamp(prefix/total):start/Math.max(1,segment.text.length),widthRatio=valid?clamp(match/total):length/Math.max(1,segment.text.length);
 return {x:segment.x+segment.w*startRatio,y:segment.y,w:segment.w*widthRatio,h:segment.h};
}
export type Line = Rect & {text:string;page:number;segments?:TextSegment[]};
export type PageData = {page:number;width:number;height:number;rotation:number;transform:number[];lines:Line[];all:Rect[];excluded:number};
export type ContentCrop = {page:number;rect:Rect;fallback:boolean};
export type Point = {uid:string;section:string;heading:string;number:string;text:string;lines:Line[];remark:'comply'|'contractor-scope'|'other'|'none';tag:string;warnings:string[]};
export type Issue = {page:number;message:string;text?:string};
export type Parsed = {points:Point[];issues:Issue[];ignored:number};
export type Result = {id:string;reference?:Point;current?:Point;status:'Comply'|'Tag Mismatch'|'Mismatch';label:string;reason:string;placement?:'stamp'|'comment'|'manual';position?:Rect};
export type PageComparison = {page:number;referenceText:string;currentText:string;status:'Unchanged'|'Different'|'Added page'|'Removed page'|'Text unavailable';diff:DiffPart[]};
export type Crop = {left:number;right:number;top:number;bottom:number};
export const DEFAULT_CROP:Crop={left:17,right:96,top:0,bottom:100};
export const normalize=(s:string)=>s.normalize('NFC').replace(/\s+/gu,' ').trim();
export function isRemarkText(s:string):boolean{
 return tagRE.test(s)||bareRemarkRE.test(s);
}
const nariPrefix='N\\s*A\\s*R\\s*I\\s*P\\s*U\\s*R\\s*U\\s*I';
const tagRE=new RegExp(`^\\s*${nariPrefix}\\s*:\\s*(.+?)\\s*$`,'i');
const inlineTagRE=new RegExp(`\\s+${nariPrefix}\\s*:\\s*(.+?)\\s*$`,'i');
const bareRemarkRE=/^(?:Comply|Mismatch|Difference)\s*[.!]?$/i;
const pointRE=/^\s*(\d{1,4})\s*\)\s*(.*)$/;
const headingRE=/^(\d{1,3}(?:\.\d{1,3})+|\d{1,3})\.?\s+([A-Za-z0-9][\s\S]*)$/;
const nestedRE=/^\s*(?:\([a-z0-9]+\)|[a-zA-Z]\s*[.)]|[•▪●]|\d+\.\s)/;
export function parsePages(pages:PageData[],ignoreRepeated=true):Parsed {
 const points:Point[]=[],issues:Issue[]=[]; let ignored=0,section='',heading='',active:Point|undefined;
 const repeats=new Map<string,Set<number>>();
 const repeatKey=(text:string,line:Line,page:PageData)=>line.y+line.h>page.height*.88?text.replace(/\s+\d{1,4}$/u,''):text;
 for(const p of pages) for(const l of p.lines) if(l.y<p.height*.12||l.y+l.h>p.height*.88){const t=normalize(l.text);if(!pointRE.test(t)&&!headingRE.test(t)&&!isRemarkText(t)){const k=repeatKey(t,l,p),set=repeats.get(k)||new Set<number>();set.add(p.page);repeats.set(k,set);}}
 function finish(){if(active){active.text=normalize(active.text);if(!active.text)active.warnings.push('Empty point');points.push(active);active=undefined;}}
 function mark(s:string,tag='NARI PURUI: '+normalize(s)){if(!active)return;const compact=s.replace(/\s+/gu,'').replace(/[’‘]/gu,"'").replace(/[.!?]+$/u,'').toLowerCase(),r=compact==='comply'?'comply':compact==='thispartisincontractor\'sscope'?'contractor-scope':'other';if(active.remark!=='none'&&active.remark!==r){if(active.warnings.includes('Nested or alternate numbering; review clause boundary'))return;active.warnings.push('Conflicting reference remarks');active.remark='other';return;}if(active.remark==='none'){active.remark=r;active.tag=normalize(tag);}}
 for(const p of pages){
  if(!p.lines.length){issues.push({page:p.page,message:'No text in selected content area; scanned page or incorrect crop.'});if(active)active.warnings.push('Possible continuation on unreadable page');continue;}
  for(const l of p.lines){let t=normalize(l.text);if(!t)continue;
   if(ignoreRepeated&&(l.y<p.height*.12||l.y+l.h>p.height*.88)&&(repeats.get(repeatKey(t,l,p))?.size||0)>=3){ignored++;continue;}
   if(/^(?:Page\s+\d+(?:\s*(?:of|\/)\s*\d+)?|\d+\s*\/\s*\d+)$/i.test(t)){ignored++;continue;}
   const rem=t.match(tagRE);if(rem){if(active)mark(rem[1],t);else issues.push({page:p.page,message:'Remark without a preceding point',text:t});continue;}
   const bare=t.match(bareRemarkRE);if(bare){if(active)mark(bare[0]);else issues.push({page:p.page,message:'Remark without a preceding point',text:t});continue;}
   const inline=t.match(inlineTagRE),inlineTag=inline?t.slice(inline.index!).trim():'';
   if(inline)t=t.slice(0,inline.index).trim();
   const pt=t.match(pointRE); const hd=t.match(headingRE);
   if(pt){finish();active={uid:`${section||'unsectioned'}-${pt[1]}@${p.page}:${Math.round(l.y)}`,section:section||'?',heading,number:pt[1],text:pt[2],lines:[l],remark:'none',tag:'',warnings:section?[]:['No recognized section heading']};}
   else if(hd && (!active || l.x<=active.lines[0].x+4 || isSiblingSection(section,hd[1])) && (hd[1].includes('.') || hd[2].length<=100)){finish();section=hd[1];heading=hd[2];}
   else if(active){if(active.remark!=='none'&&active.remark!=='contractor-scope')active.warnings.push('Text found after a compliance remark');if(nestedRE.test(t))active.warnings.push('Nested or alternate numbering; review clause boundary');active.text+=' '+t;active.lines.push(l);}
   else issues.push({page:p.page,message:'Text outside recognized numbered point',text:t});
   if(inline)mark(inline[1],inlineTag);
  }
 }
 finish();
 const counts=new Map<string,number>();for(const p of points){const k=key(p);counts.set(k,(counts.get(k)||0)+1);}for(const p of points)if((counts.get(key(p))||0)>1)p.warnings.push('Duplicate section and point number');
 return {points,issues,ignored};
}
const key=(p:Point)=>`${p.section}|${p.number}`;
function isSiblingSection(current:string,candidate:string):boolean{
 const currentParts=current.split('.'),candidateParts=candidate.split('.');
 return currentParts.length>1&&currentParts.length===candidateParts.length&&currentParts.slice(0,-1).join('.')===candidateParts.slice(0,-1).join('.')&&Number(candidateParts.at(-1))>Number(currentParts.at(-1));
}
export function compare(ref:Parsed,cur:Parsed):Result[]{
 const byKey=new Map<string,Point[]>(),byText=new Map<string,Point[]>(),currentByText=new Map<string,Point[]>();
 for(const p of ref.points){for(const [m,k] of [[byKey,key(p)],[byText,p.section+'|'+normalize(p.text)]] as [Map<string,Point[]>,string][]){const a=m.get(k)||[];a.push(p);m.set(k,a);}}
 for(const p of cur.points){const k=p.section+'|'+normalize(p.text),a=currentByText.get(k)||[];a.push(p);currentByText.set(k,a);}
 const used=new Set<string>();const results:Result[]=[];
 // Reserve exact same-key/same-text pairs first, then unique renumbered exact matches, then same-key differences.
 const assignments=new Map<string,Point>();
 for(const p of cur.points){const a=byKey.get(key(p))||[];if(a.length===1&&normalize(a[0].text)===normalize(p.text)&&!used.has(a[0].uid)){assignments.set(p.uid,a[0]);used.add(a[0].uid);}}
 for(const [k,a] of byText){const matches=currentByText.get(k)||[];if(a.length>1&&a.length===matches.length){const refs=a.filter(p=>!used.has(p.uid)),current=matches.filter(p=>!assignments.has(p.uid));if(refs.length===current.length)for(let i=0;i<refs.length;i++){assignments.set(current[i].uid,refs[i]);used.add(refs[i].uid);}}}
 for(const p of cur.points){if(assignments.has(p.uid))continue;const a=byText.get(p.section+'|'+normalize(p.text))||[];if(a.length===1&&!used.has(a[0].uid)){assignments.set(p.uid,a[0]);used.add(a[0].uid);}}
 for(const p of cur.points){if(assignments.has(p.uid))continue;const a=byKey.get(key(p))||[];if(a.length===1&&!used.has(a[0].uid)){assignments.set(p.uid,a[0]);used.add(a[0].uid);}}
 for(const p of cur.points){const r=assignments.get(p.uid);let status:Result['status']='Comply',reason='';if(!r){status='Mismatch';reason='New, ambiguous or unmatched requirement';}else if(normalize(r.text)!==normalize(p.text)){status='Mismatch';reason='Wording differs';}else if(r.section!==p.section||normalize(r.heading)!==normalize(p.heading)){status='Mismatch';reason='Section heading differs';}else if([...p.warnings,...r.warnings].includes('Possible continuation on unreadable page')){status='Mismatch';reason='Extraction review: possible continuation on unreadable page';}else if(r.remark==='none'){status='Mismatch';reason='Reference has no NARI PURUI label';}else if(r.remark==='other'){status='Tag Mismatch';reason='Reference tag requires review: '+r.tag;}else{const warnings=[...new Set([...p.warnings,...r.warnings])];reason=warnings.length?'Exact wording and verified reference label; extraction review: '+warnings.join('; '):r.number!==p.number?'Exact match; point renumbered':'Exact wording and verified reference';}
 const label=status==='Mismatch'?'Mismatch':status==='Tag Mismatch'?r!.tag:r?.remark==='contractor-scope'?"NARI PURUI: This part is in Contractor's scope":'NARI PURUI:Comply';
 results.push({id:p.uid,current:p,reference:r,status,label,reason});}
 for(const r of ref.points)if(!used.has(r.uid))results.push({id:'removed:'+r.uid,reference:r,status:'Mismatch',label:'Mismatch',reason:'Reference requirement missing from new document'});
 return results;
}
export function candidates(line:Line,page:PageData,width:number,height:number,crop:Crop):Rect[]{
 const left=page.width*crop.left/100,right=page.width*crop.right/100,top=page.height*crop.top/100,bottom=page.height*crop.bottom/100;
 const arr=[{x:Math.max(left,line.x),y:line.y+line.h+2,w:width,h:height},{x:line.x+line.w+5,y:line.y,w:width,h:height},{x:right-width,y:line.y+line.h+2,w:width,h:height}];
 return arr.filter(r=>r.x>=left&&r.x+r.w<=right&&r.y>=top&&r.y+r.h<=bottom&&!page.all.some(a=>overlaps(r,a,1)));
}
export function overlaps(a:Rect,b:Rect,pad=0){return a.x<b.x+b.w+pad&&a.x+a.w+pad>b.x&&a.y<b.y+b.h+pad&&a.y+a.h+pad>b.y;}
export type DiffPart={text:string;kind:'same'|'removed'|'added'};
export function diffText(a:string,b:string):DiffPart[]{
 const x=a.match(/\s+|[^\s]+/g)||[],y=b.match(/\s+|[^\s]+/g)||[];if(x.length*y.length>1000000)return [{text:a,kind:'removed'},{text:b,kind:'added'}];
 const n=x.length,m=y.length,d=Array.from({length:n+1},()=>new Uint32Array(m+1));for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)d[i][j]=x[i]===y[j]?1+d[i+1][j+1]:Math.max(d[i+1][j],d[i][j+1]);
 const out:DiffPart[]=[];function add(text:string,kind:DiffPart['kind']){const last=out.at(-1);if(last?.kind===kind)last.text+=text;else out.push({text,kind});}let i=0,j=0;while(i<n||j<m){if(i<n&&j<m&&x[i]===y[j]){add(x[i++],'same');j++;}else if(j<m&&(i===n||d[i][j+1]>d[i+1][j]))add(y[j++],'added');else add(x[i++],'removed');}return out;
}
export function comparePages(reference:PageData[],current:PageData[]):PageComparison[]{
 const total=Math.max(reference.length,current.length),results:PageComparison[]=[];
 for(let i=0;i<total;i++){
  const ref=reference[i],cur=current[i],referenceText=normalize(ref?.lines.map(l=>l.text).join('\n')||''),currentText=normalize(cur?.lines.map(l=>l.text).join('\n')||'');
  let status:PageComparison['status'];
  if(!ref)status='Added page';
  else if(!cur)status='Removed page';
  else if(!referenceText||!currentText)status='Text unavailable';
  else status=referenceText===currentText?'Unchanged':'Different';
  results.push({page:i+1,referenceText,currentText,status,diff:status==='Unchanged'?[{text:referenceText,kind:'same'}]:diffText(referenceText,currentText)});
 }
 return results;
}
export function detectContentCrops(pages:PageData[]):ContentCrop[]{
 return pages.map(page=>{
  if(page.width>page.height*1.2)return {page:page.page,rect:{x:0,y:0,w:page.width,h:page.height},fallback:true};
  const body=page.lines.filter(line=>line.y>=page.height*.05&&line.y+line.h<=page.height*.88),sidebar=body.filter(line=>line.x+line.w<=page.width*.16),main=body.filter(line=>line.x>=page.width*.16),hasSidebar=sidebar.length>=3&&main.length>0,content=hasSidebar?main:body;
  if(!content.length)return {page:page.page,rect:{x:page.width*.17,y:page.height*.07,w:page.width*.77,h:page.height*.81},fallback:true};
  const padX=Math.max(12,page.width*.018),padY=Math.max(12,page.height*.018),left=Math.max(hasSidebar?page.width*.15:0,Math.min(...content.map(line=>line.x))-padX),right=Math.min(page.width,Math.max(...content.map(line=>line.x+line.w))+padX),top=Math.max(0,Math.min(...content.map(line=>line.y))-padY),bottom=Math.min(page.height,Math.max(...content.map(line=>line.y+line.h))+padY);
  return {page:page.page,rect:{x:left,y:top,w:Math.max(1,right-left),h:Math.max(1,bottom-top)},fallback:false};
 });
}
