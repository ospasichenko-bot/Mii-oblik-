export async function parseDokPdf(file){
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
