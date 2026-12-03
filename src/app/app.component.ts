import { Component, ElementRef, ViewChild, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { type PDFDocumentProxy } from 'pdfjs-dist';
import { DEFAULT_CROP, comparePages, detectContentCrops, type ContentCrop, type Crop, type PageData, type PageComparison, type Parsed, type Result, diffText } from './core';
import { openPdf, extract, locateRemarks, preview } from './pdf-engine';
import { makeCsv, makeGenericCsv, makeGenericReport, makeReport } from './report';
@Component({selector:'app-root',standalone:true,imports:[CommonModule],templateUrl:'./app.component.html',styleUrl:'./app.component.css'})
export class AppComponent implements OnDestroy {
 @ViewChild('previewCanvas') canvas!:ElementRef<HTMLCanvasElement>;
 mode:'compliance'|'generic'|'extractor'='compliance';referenceFile?:File; newFile?:File;genericReferenceFile?:File;genericNewFile?:File;extractorFile?:File;extractorSearch='';extractorReplacement='';extractorOutput?:Uint8Array;extractorPageCount=0;extractorPage=1;extractorReplacements=0;extractorFallbackPages:number[]=[];extractorFitWarnings=0;referenceCrop:Crop={...DEFAULT_CROP};newCrop:Crop={...DEFAULT_CROP};ignoreRepeated=true;
 busy=false;previewBusy=false;error='';message='Select the two PDF files to begin.';progress=0;rows:Result[]=[];reference?:Parsed;current?:Parsed;referencePages:PageData[]=[];currentPages:PageData[]=[];output?:Uint8Array;report='';csv='';filter='mismatch';pageIndex=0;pageSize=20;selected?:Result;previewPage=1;previewSource='new';previewCount=0;previewError='';
 genericRows:PageComparison[]=[];genericSelected?:PageComparison;genericFilter='different';genericPageIndex=0;genericPageSize=20;
 @ViewChild('extractorCanvas') extractorCanvas?:ElementRef<HTMLCanvasElement>;
 private refDoc?:PDFDocumentProxy;private newDoc?:PDFDocumentProxy;private outputDoc?:PDFDocumentProxy;private extractorOutputDoc?:PDFDocumentProxy;private worker?:Worker;private rejectWorker?: (e:Error)=>void;
 constructor(private cd:ChangeDetectorRef){}
 get matches(){return this.rows.filter(r=>r.status==='Comply').length;}
 get mismatches(){return this.rows.filter(r=>r.status==='Mismatch').length;}
 get tagMismatches(){return this.rows.filter(r=>r.status==='Tag Mismatch').length;}
 get addedOrUnmatched(){return this.rows.filter(r=>r.current&&!r.reference).length;}
 get removed(){return this.rows.filter(r=>!r.current).length;}
 get comments(){return this.rows.filter(r=>r.placement==='comment').length;}
 get manual(){return this.rows.filter(r=>r.placement==='manual').length;}
 get stamps(){return this.rows.filter(r=>r.placement==='stamp').length;}
 get issueCount(){return (this.reference?.issues.length||0)+(this.current?.issues.length||0);}
 get filtered(){return this.rows.filter(r=>this.filter==='all'||(this.filter==='mismatch'&&r.status==='Mismatch')||(this.filter==='tag'&&r.status==='Tag Mismatch')||(this.filter==='comply'&&r.status==='Comply')||(this.filter==='placement'&&!!r.current&&r.placement!=='stamp'));}
 get visible(){return this.filtered.slice(this.pageIndex*this.pageSize,(this.pageIndex+1)*this.pageSize);}
 get pageTotal(){return Math.max(1,Math.ceil(this.filtered.length/this.pageSize));}
 get differences(){return this.selected?diffText(this.selected.reference?.text||'',this.selected.current?.text||''):[];}
 get ready(){return !!this.referenceFile&&!!this.newFile&&!this.busy&&!this.previewBusy;}
 get genericReady(){return !!this.genericReferenceFile&&!!this.genericNewFile&&!this.busy&&!this.previewBusy;}
 get extractorReady(){return !!this.extractorFile&&!this.busy&&!this.previewBusy;}
 get genericUnchanged(){return this.genericRows.filter(r=>r.status==='Unchanged').length;}
 get genericDifferent(){return this.genericRows.filter(r=>r.status==='Different').length;}
 get genericAdded(){return this.genericRows.filter(r=>r.status==='Added page').length;}
 get genericRemoved(){return this.genericRows.filter(r=>r.status==='Removed page').length;}
 get genericUnavailable(){return this.genericRows.filter(r=>r.status==='Text unavailable').length;}
 get genericFiltered(){return this.genericRows.filter(r=>this.genericFilter==='all'||r.status!=='Unchanged');}
 get genericVisible(){return this.genericFiltered.slice(this.genericPageIndex*this.genericPageSize,(this.genericPageIndex+1)*this.genericPageSize);}
 get genericPageTotal(){return Math.max(1,Math.ceil(this.genericFiltered.length/this.genericPageSize));}
 get genericDifferences(){return this.genericSelected?.diff||[];}
 selectMode(mode:'compliance'|'generic'|'extractor'){if(this.busy||this.previewBusy)return;this.mode=mode;this.error='';this.progress=0;this.message=mode==='generic'?'Select the two PDFs to compare.':mode==='extractor'?'Select a PDF to extract its content.':'Select the two PDF files to begin.';}
 selectFile(event:Event,which:'ref'|'new'|'generic-ref'|'generic-new'|'extractor'){const el=event.target as HTMLInputElement;const file=el.files?.[0];if(file)this.setFile(file,which);}
 drop(event:DragEvent,which:'ref'|'new'|'generic-ref'|'generic-new'|'extractor'){event.preventDefault();if(this.busy||this.previewBusy)return;const f=event.dataTransfer?.files[0];if(f)this.setFile(f,which);}
 private setFile(f:File,which:'ref'|'new'|'generic-ref'|'generic-new'|'extractor'){if(!/\.pdf$/i.test(f.name)){this.error='Choose a PDF file.';return;}if(which==='extractor'){this.extractorFile=f;this.clearExtractorOutput();}else if(which==='generic-ref'||which==='generic-new'){if(which==='generic-ref')this.genericReferenceFile=f;else this.genericNewFile=f;this.clearGenericResults();}else{if(which==='ref')this.referenceFile=f;else this.newFile=f;this.clearResults();}this.error='';this.message='Ready to process when the required PDF files are selected.';}
 private clearGenericResults(){this.genericRows=[];this.genericSelected=undefined;this.genericFilter='different';this.genericPageIndex=0;this.progress=0;}
 setExtractorText(which:'search'|'replacement',event:Event){const value=(event.target as HTMLInputElement).value;if(which==='search')this.extractorSearch=value;else this.extractorReplacement=value;this.clearExtractorOutput();}
 private clearExtractorOutput(){this.extractorOutput=undefined;this.extractorPageCount=0;this.extractorPage=1;this.extractorReplacements=0;this.extractorFallbackPages=[];this.extractorFitWarnings=0;this.progress=0;void this.extractorOutputDoc?.destroy().catch(()=>{});this.extractorOutputDoc=undefined;if(this.extractorCanvas){this.extractorCanvas.nativeElement.width=1;this.extractorCanvas.nativeElement.height=1;}}
 setCrop(which:'ref'|'new',field:keyof Crop,event:Event){const n=Number((event.target as HTMLInputElement).value);(which==='ref'?this.referenceCrop:this.newCrop)[field]=n;}
 setFilter(event:Event){this.filter=(event.target as HTMLSelectElement).value;this.pageIndex=0;}
 setRepeat(event:Event){this.ignoreRepeated=(event.target as HTMLInputElement).checked;}
 private clearResults(){this.rows=[];this.output=undefined;this.reference=undefined;this.current=undefined;this.report='';this.csv='';this.selected=undefined;this.progress=0;this.previewCount=0;this.previewError='';this.referencePages=[];this.currentPages=[];if(this.canvas){this.canvas.nativeElement.width=1;this.canvas.nativeElement.height=1;}for(const doc of [this.refDoc,this.newDoc,this.outputDoc])void doc?.destroy().catch(()=>{});this.refDoc=this.newDoc=this.outputDoc=undefined;}
 private update(message:string,progress?:number){this.message=message;if(progress!==undefined)this.progress=progress;this.cd.detectChanges();}
 private validateCrop(c:Crop){return Object.values(c).every(v=>Number.isFinite(v)&&v>=0&&v<=100)&&c.left<c.right&&c.top<c.bottom;}
 private job<T>(payload:unknown,expected:string,transfer:Transferable[]=[]):Promise<T>{return new Promise((resolve,reject)=>{if(!this.worker){this.worker=new Worker(new URL('./processing.worker',import.meta.url),{type:'module'});}this.rejectWorker=reject;this.worker.onmessage=({data})=>{if(data.type==='progress'){this.update(data.message);return;}if(data.type==='error'){this.rejectWorker=undefined;reject(new Error(data.message));}else if(data.type===expected){this.rejectWorker=undefined;resolve(data as T);}};this.worker.onerror=e=>{this.rejectWorker=undefined;reject(new Error(e.message||'Processing worker failed'));};this.worker.postMessage(payload,transfer);});}
 async run(){if(!this.ready)return;if(!this.validateCrop(this.referenceCrop)||!this.validateCrop(this.newCrop)){this.error='Content area percentages must be between 0 and 100, with left < right and top < bottom.';return;}this.clearResults();this.busy=true;this.error='';this.pageIndex=0;this.selected=undefined;this.filter='mismatch';try{
  this.update('Opening PDFs…',2);const [refBytes,newBytes]=await Promise.all([this.referenceFile!.arrayBuffer(),this.newFile!.arrayBuffer()]);this.refDoc=await openPdf(new Uint8Array(refBytes));this.newDoc=await openPdf(new Uint8Array(newBytes));
  this.referencePages=await extract(this.refDoc,this.referenceCrop,(n,t)=>this.update(`Extracting reference: page ${n} / ${t}`,5+25*n/t));
  this.currentPages=await extract(this.newDoc,this.newCrop,(n,t)=>this.update(`Extracting new document: page ${n} / ${t}`,30+25*n/t));
  this.update('Matching numbered requirements…',57);const response=await this.job<{reference:Parsed;current:Parsed;rows:Result[]}>({type:'compare',reference:this.referencePages,current:this.currentPages,ignoreRepeated:this.ignoreRepeated},'compared');this.reference=response.reference;this.current=response.current;this.rows=response.rows;
  if(!this.reference.points.length||!this.current.points.length)throw new Error('No numbered points detected in one or both files. Check the content region and numbering style. Scanned PDFs require OCR and are not supported.');
  this.update('Checking safe blank space for remarks…',60);await locateRemarks(this.newDoc,this.currentPages,this.rows,this.newCrop,(n,t)=>this.update(`Checking annotation space: page ${n} / ${t}`,60+30*n/t));
  this.update('Writing annotated PDF…',92);const bytes=new Uint8Array(newBytes);const result=await this.job<{bytes:Uint8Array}>({type:'annotate',bytes,pages:this.currentPages,rows:this.rows},'done',[bytes.buffer]);this.output=result.bytes;
  this.report=makeReport(this.referenceFile!.name,this.newFile!.name,this.rows,this.reference,this.current,this.referencePages,this.currentPages);this.csv=makeCsv(this.rows);this.update('Comparison complete. Review all mismatch and extraction exceptions before issuing.',100);
  this.previewSource='new';this.previewPage=1;this.previewCount=this.newDoc.numPages;
 }catch(e){this.error=e instanceof Error?e.message:String(e);this.update('Processing stopped. Correct the issue and retry.');}finally{this.busy=false;this.worker?.terminate();this.worker=undefined;this.rejectWorker=undefined;this.cd.detectChanges();}}
 async runGeneric(){if(!this.genericReady)return;this.clearGenericResults();this.busy=true;this.error='';this.update('Opening PDFs…',2);let referenceDoc:PDFDocumentProxy|undefined,currentDoc:PDFDocumentProxy|undefined;try{
  const [refBytes,currentBytes]=await Promise.all([this.genericReferenceFile!.arrayBuffer(),this.genericNewFile!.arrayBuffer()]);
  referenceDoc=await openPdf(new Uint8Array(refBytes));currentDoc=await openPdf(new Uint8Array(currentBytes));
  const fullPage:Crop={left:0,right:100,top:0,bottom:100};
  const referencePages=await extract(referenceDoc,fullPage,(n,t)=>this.update(`Reading reference: page ${n} / ${t}`,5+42*n/t));
  const currentPages=await extract(currentDoc,fullPage,(n,t)=>this.update(`Reading new document: page ${n} / ${t}`,48+42*n/t));
  if(!referencePages.length||!currentPages.length)throw new Error('One or both PDFs contain no pages.');
  this.update('Comparing corresponding pages…',92);this.genericRows=comparePages(referencePages,currentPages);
  this.update('Generic PDF comparison complete. Pages without selectable text require visual review.',100);
 }catch(e){this.error=e instanceof Error?e.message:String(e);this.update('Processing stopped. Correct the issue and retry.');}finally{
  void referenceDoc?.destroy().catch(()=>{});void currentDoc?.destroy().catch(()=>{});this.busy=false;this.cd.detectChanges();
 }}
 async runExtractor(){if(!this.extractorReady)return;this.clearExtractorOutput();this.busy=true;this.error='';let sourceDoc:PDFDocumentProxy|undefined;try{
  this.update('Opening PDF…',2);const input=new Uint8Array(await this.extractorFile!.arrayBuffer());sourceDoc=await openPdf(input);
  const fullPage:Crop={left:0,right:100,top:0,bottom:100},pages=await extract(sourceDoc,fullPage,(n,t)=>this.update(`Detecting content: page ${n} / ${t}`,5+45*n/t));
  if(!pages.length)throw new Error('The PDF contains no pages.');
  const crops=detectContentCrops(pages);this.update('Removing page templates and applying replacements…',55);
  const result=await this.job<{bytes:Uint8Array;replacements:number;fallbackPages:number[];fitWarnings:number}>({type:'extract-content',bytes:input,pages,crops,search:this.extractorSearch.trim(),replacement:this.extractorReplacement},'content-extracted',[input.buffer]);
  this.extractorOutputDoc=await openPdf(result.bytes);this.extractorPageCount=this.extractorOutputDoc.numPages;this.extractorPage=1;
  this.extractorOutput=result.bytes;this.extractorReplacements=result.replacements;this.extractorFallbackPages=result.fallbackPages;this.extractorFitWarnings=result.fitWarnings;this.cd.detectChanges();
  if(!this.extractorCanvas)throw new Error('PDF preview is unavailable.');await preview(this.extractorOutputDoc,this.extractorPage,this.extractorCanvas.nativeElement);
  this.update(`Content extracted. ${result.replacements} replacement(s) applied. Review the cropped PDF before exporting.`,100);
 }catch(e){this.clearExtractorOutput();this.error=e instanceof Error?e.message:String(e);this.update('Extraction stopped. Correct the issue and retry.');}finally{
  void sourceDoc?.destroy().catch(()=>{});this.busy=false;this.worker?.terminate();this.worker=undefined;this.rejectWorker=undefined;this.cd.detectChanges();
 }}
 async showExtractorPage(page:number){if(this.busy||this.previewBusy||!this.extractorOutput)return;this.previewBusy=true;this.error='';this.cd.detectChanges();try{this.extractorOutputDoc??=await openPdf(this.extractorOutput);this.extractorPage=Math.max(1,Math.min(this.extractorPageCount,page));if(!this.extractorCanvas)throw new Error('PDF preview is unavailable.');await preview(this.extractorOutputDoc,this.extractorPage,this.extractorCanvas.nativeElement);}catch(e){this.error=e instanceof Error?e.message:String(e);}finally{this.previewBusy=false;this.cd.detectChanges();}}
 setGenericFilter(event:Event){this.genericFilter=(event.target as HTMLSelectElement).value;this.genericPageIndex=0;}
 chooseGeneric(row:PageComparison){this.genericSelected=row;}
 async showPreview(source:string,page:number){if(this.busy||this.previewBusy)return;this.previewBusy=true;this.previewError='';this.cd.detectChanges();try{let doc:PDFDocumentProxy|undefined;if(source==='reference'){if(!this.refDoc&&this.referenceFile)this.refDoc=await openPdf(new Uint8Array(await this.referenceFile.arrayBuffer()));doc=this.refDoc;}else if(source==='annotated'){if(!this.output)throw new Error('Generate the annotated PDF first.');this.outputDoc??=await openPdf(this.output);doc=this.outputDoc;}else{if(!this.newDoc&&this.newFile)this.newDoc=await openPdf(new Uint8Array(await this.newFile.arrayBuffer()));doc=this.newDoc;}if(!doc)throw new Error('Select a PDF first.');this.previewSource=source;this.previewCount=doc.numPages;this.previewPage=Math.max(1,Math.min(doc.numPages,page));await preview(doc,this.previewPage,this.canvas.nativeElement);}catch(e){this.previewError=e instanceof Error?e.message:String(e);}finally{this.previewBusy=false;this.cd.detectChanges();}}
 choose(r:Result){this.selected=r;const l=r.current?.lines[0]||r.reference?.lines[0];if(l)void this.showPreview(r.current?(this.output?'annotated':'new'):'reference',l.page);}
 download(kind:'pdf'|'html'|'csv'){const stem=(this.newFile?.name||'document').replace(/\.pdf$/i,'');let blob:Blob,name:string;if(kind==='pdf'){if(!this.output)return;blob=new Blob([this.output],{type:'application/pdf'});name=stem+'-annotated.pdf';}else if(kind==='html'){if(!this.report)return;blob=new Blob([this.report],{type:'text/html;charset=utf-8'});name=stem+'-mismatch-report.html';}else{if(!this.csv)return;blob=new Blob([this.csv],{type:'text/csv;charset=utf-8'});name=stem+'-mismatch-report.csv';}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 downloadGeneric(kind:'html'|'csv'){if(!this.genericRows.length)return;const stem=(this.genericNewFile?.name||'document').replace(/\.pdf$/i,'');const content=kind==='html'?makeGenericReport(this.genericReferenceFile?.name||'Reference PDF',this.genericNewFile?.name||'New PDF',this.genericRows):makeGenericCsv(this.genericRows),blob=new Blob([content],{type:kind==='html'?'text/html;charset=utf-8':'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`${stem}-comparison.${kind}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 downloadExtracted(){if(!this.extractorOutput)return;const stem=(this.extractorFile?.name||'document').replace(/\.pdf$/i,'');const blob=new Blob([this.extractorOutput],{type:'application/pdf'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=stem+'-content-extracted.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 ngOnDestroy(){this.rejectWorker?.(new Error('Application closed'));this.worker?.terminate();for(const d of [this.refDoc,this.newDoc,this.outputDoc,this.extractorOutputDoc])void d?.destroy().catch(()=>{});}
}
