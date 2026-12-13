async function parseTextPdf(file){
 if(file.size>15*1024*1024)throw Error('PDF перевищує 15 МБ');
 const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
 pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
 const doc=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
 let all='',rows=[],started=false;
 const norm=s=>s.replace(/[\u00a0\u202f]/g,' ').replace(/\s+/g,' ').trim();
 function lines(items){const groups=[];for(const it of items.sort((a,b)=>a.y-b.y||a.x-b.x)){let g=groups.find(g=>Math.abs(g.y-it.y)<3);if(!g){g={y:it.y,items:[]};groups.push(g)}g.items.push(it)}return groups.map(g=>({y:g.y,x:Math.min(...g.items.map(i=>i.x)),s:norm(g.items.sort((a,b)=>a.x-b.x).map(i=>i.s).join(' '))})).filter(g=>g.s).sort((a,b)=>a.y-b.y)}
 try{for(let n=1;n<=doc.numPages;n++){
 const p=await doc.getPage(n),v=p.getViewport({scale:1}),tc=await p.getTextContent();
 const items=tc.items.filter(i=>i.str&&i.str.trim()).map(i=>({s:i.str,x:i.transform[4],y:v.height-i.transform[5]}));
 const full=lines(items);all+='\n'+full.map(x=>x.s).join('\n');
 const header=full.find(x=>/Товари в замовленні/i.test(x.s));if(header)started=true;
 if(!started)continue;
 const bottom=full.find(x=>/Сума замовлення:|Вартість доставки:/i.test(x.s))?.y??Infinity;
 const usable=items.filter(i=>i.y>(header?.y??-1)&&i.y<bottom);
 const left=lines(usable.filter(i=>i.x>v.width*.25&&i.x<v.width*.515)).filter(l=>l.x<v.width*.30);
 const right=lines(usable.filter(i=>i.x>v.width*.70));
 const groups=[];for(const l of left){const g=groups.at(-1);if(!g||l.y-g.at(-1).y>35)groups.push([l]);else g.push(l)}
 for(const g of groups){if(g.length<2)continue;
 const rr=right.filter(l=>l.y>=g[0].y-30&&l.y<=g.at(-1).y+30);
 const qi=rr.findIndex(l=>/^[xх×]\s*\d+\s*шт/i.test(l.s));if(qi<0)continue;
 const quantity=Number(rr[qi].s.match(/\d+/)[0]);
 const nums=rr.slice(qi+1).map(l=>l.s.match(/^([\d ]+(?:[,.]\d{1,2})?)\s*(?:грн\.?)?$/i)).filter(Boolean);
 if(!nums.length)throw Error('Не вдалося прочитати ціну позиції');
 const amount=Number(nums[0][1].replace(/ /g,'').replace(',','.'));
 const brand=g[0].s,parts=g.slice(1).map(l=>l.s);
 const code=/^(?=[A-Z0-9]*\d)[A-Z0-9]{4,}$|^UAHHELP$/i.test(parts.at(-1))?parts.pop():'';
 rows.push({brand,work:parts.join(' '),code,quantity,amount,unitPrice:Math.round(amount/quantity*100)/100});
 }
 }}finally{await doc.destroy()}
 const order=all.match(/№\s*(\d+)\s*від\s*(\d{2})\.(\d{2})\.(\d{4})/i);
 const total=all.match(/(?:До оплати|Сума замовлення)\s*:\s*([\d ]+)\s*грн/i);
 if(!order||!total||!rows.length)throw Error('Не розпізнано формат замовлення DOK.ua');
 const expected=Number(total[1].replace(/ /g,''));
 if(Math.abs(rows.reduce((s,r)=>s+r.amount,0)-expected)>.01||rows.some(r=>!r.work||!r.quantity||!Number.isFinite(r.amount)))throw Error('Сума позицій не збігається з чеком. Імпорт зупинено.');
 return {order:order[1],date:order[4]+'-'+order[3]+'-'+order[2],total:expected,rows};
}

export async function parseDokPdf(file){
 try{return await parseTextPdf(file)}catch(e){if(!/Не розпізнано формат/.test(e.message))throw e}
 const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
 pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
 const {createWorker}=await import('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js');
 const doc=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
 let worker;
 try{
 worker=await createWorker('ukr+eng');
 let all='',rows=[];
 for(let n=1;n<=doc.numPages;n++){
 const p=await doc.getPage(n),v=p.getViewport({scale:3}),canvas=document.createElement('canvas');canvas.width=v.width;canvas.height=v.height;
 await p.render({canvasContext:canvas.getContext('2d'),viewport:v}).promise;
 const {data}=await worker.recognize(canvas);all+='\n'+data.text;
 const words=data.words||[],groups=[];
 for(const w of words.sort((a,b)=>((a.bbox.y0+a.bbox.y1)-(b.bbox.y0+b.bbox.y1)))){
 const y=(w.bbox.y0+w.bbox.y1)/2;let g=groups.find(g=>Math.abs(g.y-y)<canvas.height*.006);if(!g){g={y,words:[]};groups.push(g)}g.words.push(w);
 }
 const num=s=>Number(s.replace(/[^\d,.]/g,'').replace(/,(?=\d{3}\b)/g,'').replace(',','.'));
 let pending=null;
 for(const g of groups){
 const cell=(a,b)=>g.words.filter(w=>{const x=(w.bbox.x0+w.bbox.x1)/2/canvas.width;return x>=a&&x<b}).sort((a,b)=>a.bbox.x0-b.bbox.x0).map(w=>w.text).join(' ');
 const brand=cell(.115,.19),code=cell(.19,.285),work=cell(.285,.73),qty=cell(.79,.84),price=cell(.84,.915),sum=cell(.915,1);
 const q=num(qty),u=num(price),a=num(sum);
 if(brand&&code&&work&&/^\d+$/.test(qty.trim())&&q>0&&u>0&&a>0&&Math.abs(q*u-a)<.02){pending={brand,code,work,quantity:q,unitPrice:u,amount:a};rows.push(pending)}
 else if(pending&&work&&!brand&&!code&&!qty&&!price&&!sum)pending.work+=' '+work;
 }
 }
 const date=all.match(/(\d{2})\.(\d{2})\.(\d{4})/),order=all.match(/\b\d{7}\b/);
 const total=all.match(/Всього\s*[:|]?\s*([\d ,.]+[.,]\d{2})/i);
 const expected=total?Number(total[1].replace(/\s/g,'').replace(/,(?=\d{3}\b)/g,'').replace(',','.')):NaN;
 if(!date||!order||!rows.length||!Number.isFinite(expected)||Math.abs(rows.reduce((s,r)=>s+r.amount,0)-expected)>.01)throw Error('Скан розпізнано не повністю. Сума позицій не підтверджена; нічого не збережено.');
 return {order:order[0],date:date[3]+'-'+date[2]+'-'+date[1],total:expected,rows};
 }finally{if(worker)await worker.terminate();await doc.destroy()}
}
