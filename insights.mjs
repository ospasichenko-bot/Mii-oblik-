// Read-only analytics. Amounts are derived from existing ledger and vehicle journal.
const $=id=>document.getElementById(id);
const mk=(tag,txt,cls)=>{const el=document.createElement(tag);if(txt!==undefined)el.textContent=txt;if(cls)el.className=cls;return el};
const money=v=>Number(v).toLocaleString('uk-UA',{style:'currency',currency:'UAH',maximumFractionDigits:2});
const num=v=>Number.isFinite(Number(v))?Number(v):0;
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const dataList=(key)=>{const d=read(key,[]);return Array.isArray(d)?d:[]};
const day=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const date=s=>new Date(s+'T12:00:00');
const shift=(s,n)=>{const d=date(s);d.setDate(d.getDate()+n);return day(d)};
const dateText=s=>date(s).toLocaleDateString('uk-UA',{day:'numeric',month:'short',year:'numeric'});
export function iso(v){const s=String(v??'').trim();let a=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);if(!a){const b=s.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/);if(b)a=[b[0],b[3],b[2],b[1]]}if(!a)return '';const x=a[1]+'-'+a[2].padStart(2,'0')+'-'+a[3].padStart(2,'0');return !isNaN(date(x))&&day(date(x))===x?x:''}
const periods=[['today','Сьогодні'],['week','Тиждень'],['month','Місяць'],['quarter','Квартал'],['half','Пів року'],['year','Рік'],['all','Весь час'],['custom','Власний період']];
export function bounds(period,now=day(new Date()),from='',to=''){
 const d=date(now), y=d.getFullYear(), m=d.getMonth(); let start=now,end=now;
 if(period==='week')start=shift(now,-((d.getDay()+6)%7));
 if(period==='month')start=day(new Date(y,m,1));
 if(period==='quarter')start=day(new Date(y,Math.floor(m/3)*3,1));
 if(period==='half')start=day(new Date(y,Math.floor(m/6)*6,1));
 if(period==='year')start=day(new Date(y,0,1));
 if(period==='all')return {start:'',end:'',previousStart:'',previousEnd:''};
 if(period==='custom'){start=iso(from);end=iso(to);if(!start||!end||start>end)return null}
 const len=Math.round((date(end)-date(start))/86400000)+1;
 // Compare equal-length elapsed intervals, so partial periods aren't compared to full periods.
 return {start,end,previousStart:shift(start,-len),previousEnd:shift(start,-1)};
}
const inside=(x,b)=>!!x&&(!b.start||x>=b.start)&&(!b.end||x<=b.end);
export function carEntries(rows){return rows.filter(r=>r&&!['Потрібно купити','Замовлено, не оплачено'].includes(r.status)&&num(r.amount)>0).map(r=>({date:iso(r.date),amount:num(r.amount),category:r.category==='Пальне'?'Пальне':r.category==='Запчастини'||/придбано.*не встановлено/i.test(String(r.status||''))?'Запчастини':'Ремонт і ТО',name:r.work||r.category||'Запис авто',id:r.id,group:'out'}))}
export function ledgerEntries(rows,salary=false){return rows.filter(t=>t&&num(t.cents)>0&&(salary?t.kind==='payout':['income','payout','expense'].includes(t.kind))).map(t=>({date:iso(t.date),amount:num(t.cents)/100,category:t.kind==='payout'?'Зарплата':t.category||'Інше',name:t.name||'Операція',group:t.kind==='expense'?'out':'in',id:t.id}))}
const sum=(rows,group)=>rows.filter(r=>!group||r.group===group).reduce((v,r)=>v+r.amount,0);
function mini(label,value,cls=''){const box=mk('div',undefined,'insight-kpi '+cls);box.append(mk('small',label),mk('strong',value));return box}
function button(label,fn,cls=''){const b=mk('button',label,cls);b.type='button';b.onclick=fn;return b}
function metrics(box,rows,type){const cards=mk('div',undefined,'insight-kpis');if(type==='finance'){cards.append(mini('Надходження',money(sum(rows,'in')),'positive'),mini('Витрати',money(sum(rows,'out')),'negative'),mini('Різниця',money(sum(rows,'in')-sum(rows,'out'))))}else if(type==='salary'){cards.append(mini('Фактично отримано',money(sum(rows)),'positive'),mini('Виплат',String(rows.length)))}else{cards.append(mini('Витрати за журналом',money(sum(rows)),'negative'),mini('Списано з рахунків',money(rows.reduce((n,r)=>n+num(window.carFinance?.transaction(r.id)?.cents)/100,0))))}box.append(cards)}
function chart(rows,b,type){
 const wrap=mk('div',undefined,'insight-chart');const valid=rows.filter(r=>r.date);
 const first=b.start||valid.map(r=>r.date).sort()[0],last=b.end||valid.map(r=>r.date).sort().at(-1);
 if(!first||!last){wrap.append(mk('p','Немає записів за цей період.','small'));return wrap}
 const days=Math.round((date(last)-date(first))/86400000)+1;const grouping=days<=14?'day':days<=62?'week':days<=730?'month':'year';
 const cells=new Map();const key=d=>grouping==='day'?d:grouping==='week'?shift(first,Math.floor((date(d)-date(first))/86400000/7)*7):grouping==='month'?d.slice(0,7):d.slice(0,4);
 for(let d=first;d<=last;){cells.set(key(d),{in:0,out:0});if(grouping==='day'||grouping==='week')d=shift(d,grouping==='day'?1:7);else{const x=date(d);d=day(new Date(x.getFullYear()+(grouping==='year'?1:0),grouping==='year'?0:x.getMonth()+1,1))}}
 for(const r of valid){const c=cells.get(key(r.date));if(c)c[r.group]+=r.amount}
 const max=Math.max(1,...[...cells.values()].flatMap(v=>[v.in,v.out]));
 const graph=mk('div',undefined,'insight-bars'); graph.style.setProperty('--columns',cells.size);
 const details=mk('p','Натисніть на стовпчик для суми.','small insight-bar-detail');
 for(const [k,v] of cells){const label=grouping==='year'?k:grouping==='month'?date(k+'-01').toLocaleDateString('uk-UA',{month:'short',year:days>365?'2-digit':undefined}):date(k).toLocaleDateString('uk-UA',{day:'numeric',month:'numeric'});const desc=label+' · '+(type==='finance'?'Дохід '+money(v.in)+' · Витрати '+money(v.out):money(v.in+v.out));const col=button('',()=>{details.textContent=desc},'insight-bar-col');col.setAttribute('aria-label',desc);col.title=desc;const track=mk('span',undefined,'insight-track');for(const g of type==='finance'?['in','out']:type==='salary'?['in']:['out']){const bar=mk('i',undefined,'insight-bar '+g);bar.style.height=(v[g]/max*100)+'%';track.append(bar)}col.append(track,mk('small',label));graph.append(col)}
 wrap.append(graph,details);if(type==='finance')wrap.append(mk('small','● Надходження   • Витрати','insight-legend'));return wrap
}
function breakdown(box,rows,type){if(type==='salary')return;const select=type==='finance'?rows.filter(r=>r.group==='out'):rows;const map=new Map();for(const r of select)map.set(r.category,(map.get(r.category)||0)+r.amount);const total=sum(select);box.append(mk('h4',type==='finance'?'Структура витрат':'За категоріями'));for(const [category,amount] of [...map].sort((a,b)=>b[1]-a[1])){const detail=mk('details',undefined,'insight-category');const header=mk('summary');header.append(mk('span',category),mk('strong',money(amount)));const bar=mk('progress');bar.max=total||1;bar.value=amount;header.append(bar);detail.append(header);for(const r of select.filter(x=>x.category===category).sort((a,b)=>b.date.localeCompare(a.date))){const line=mk('div',undefined,'insight-operation');line.append(mk('span',(r.date?dateText(r.date):'Без дати')+' · '+r.name),mk('strong',money(r.amount)));if(type==='car'&&r.id){line.append(button('Відкрити',()=>window.dispatchEvent(new CustomEvent('car-expense-open',{detail:r.id}))))}detail.append(line)}box.append(detail)}if(!map.size)box.append(mk('p','Витрат немає.','small'))}
export function mountAnalytics(root,type,source,rawSource=null){
 if(!root)return ()=>{};
 root.classList.add('insight-panel');root.replaceChildren();const title=mk('h3',type==='car'?'Статистика авто':type==='salary'?'Статистика виплат зарплати':'Фінансова статистика');
 const controls=mk('div',undefined,'insight-controls');const period=mk('select');period.setAttribute('aria-label','Період статистики');for(const [k,label] of periods)period.add(new Option(label,k));period.value='month';
 const range=mk('div',undefined,'insight-range');range.hidden=true;const from=mk('input'),to=mk('input');from.type=to.type='date';from.value=day(new Date(new Date().getFullYear(),new Date().getMonth(),1));to.value=day(new Date());for(const [x,l] of [[from,'Від'],[to,'До']]){const label=mk('label',l);label.append(x);range.append(label)}controls.append(period,range);const result=mk('div');root.append(title,controls,result);
 let signature='';function refresh(force=false){const all=source(),raw=rawSource?rawSource():null;const sig=JSON.stringify([all,raw,period.value,from.value,to.value,day(new Date()),type==='car'?read('mii-oklad.ledger.v1',{}).transactions:0]);if(!force&&sig===signature)return;signature=sig;range.hidden=period.value!=='custom';result.replaceChildren();const b=bounds(period.value,day(new Date()),from.value,to.value);if(!b){result.append(mk('p','Вкажіть коректний діапазон дат.','small'));return}
 const rows=all.filter(r=>inside(r.date,b)||(period.value==='all'&&!r.date));result.append(mk('p',b.start?dateText(b.start)+' — '+dateText(b.end):'Усі збережені записи','small'));metrics(result,rows,type);
 if(b.previousStart){const group=type==='salary'?'in':'out';const prev=sum(all.filter(r=>inside(r.date,{start:b.previousStart,end:b.previousEnd})),group),cur=sum(rows,group);const delta=prev?((cur-prev)/prev*100):null;result.append(mk('p',(type==='salary'?'Виплати':'Витрати')+' за попередній рівний період: '+money(prev)+(delta===null?'': ' · '+(delta>=0?'+':'')+delta.toFixed(1)+'%'),'small insight-comparison'))}
 if(type==='car'&&raw)renderTelemetry(result,raw,b,rows);result.append(chart(rows,b,type));breakdown(result,rows,type);if(type==='salary')result.append(mk('p','Враховано фактичні виплати за датою отримання; нарахування й прогноз залишаються в таблиці зарплати.','small'));if(type==='car'&&rows.some(r=>!r.date))result.append(mk('p','Записи без дати включено лише в загальну суму.','small'))}
 period.onchange=from.onchange=to.onchange=()=>refresh(true);refresh();return refresh
}
export function fuelCalculation(mode,distance,consumption,price,litres,budget){const c=num(consumption),p=num(price),v=mode==='trip'?num(distance)*c/100:mode==='range'?num(litres):p>0?num(budget)/p:0;return {litres:v,distance:mode==='trip'?num(distance):c>0?v/c*100:0,cost:v*p,perKm:c*p/100}}
export function mountCalculator(trigger,rows){
 trigger.onclick=()=>{const d=mk('dialog',undefined,'fuel-calc');const head=mk('header',undefined,'car-window-header');head.append(button('‹',()=>d.close(),'window-icon'),mk('h2','Калькулятор пального'),button('×',()=>d.close(),'window-icon'));d.append(head);
 const options=mk('select');for(const [k,t] of [['trip','Вартість поїздки'],['range','Запас ходу'],['budget','Відстань за бюджетом']])options.add(new Option(t,k));options.setAttribute('aria-label','Режим калькулятора');d.append(options);
 const diesel=rows().filter(r=>r.category==='Пальне'&&num(r.pricePerLitre)>0&&(!r.work||/дизель|заправка$/i.test(r.work))).sort((a,b)=>String(b.date).localeCompare(String(a.date)));const last=diesel[0];const fields={};const history=fuelCycles(rows()).filter(c=>c.kind==='diesel'||c.kind==='unknown').slice(-5),actual=weightedFuel(history);
 for(const [id,label,value] of [['distance','Відстань, км','300'],['litres','Пальне в баку, л','40'],['budget','Бюджет, грн','1500'],['consumption','Середня витрата, л/100 км',actual===null?'7':String(Number(actual.toFixed(2)))],['price','Ціна дизеля, грн/л',last?String(last.pricePerLitre):'']]){const l=mk('label',label),i=mk('input');i.type='number';i.min='0';i.step='any';i.value=value;i.inputMode='decimal';l.append(i);fields[id]={l,i};d.append(l)}
 d.append(mk('small',(last?'Ціна з останньої заправки '+(last.date||'')+'. ':'Введіть актуальну ціну. ')+(actual===null?'Витрата 7 л/100 км — приклад, уточніть.':'Середня витрата з останніх '+history.length+' підтверджених циклів; можна змінити.'),'small'));
 const result=mk('div',undefined,'insight-kpis');const plan=button('Запланувати витрати',()=>{const r=calc();if(!valid()||r.cost<=0)return;d.close();$('car-dialog')?.close();document.querySelector('.bottom-nav [data-go="budget"]')?.click();window.dispatchEvent(new CustomEvent('oblik-trip-plan',{detail:{name:'Пальне на поїздку '+r.distance.toFixed(0)+' км',cents:Math.round(r.cost*100)}}))},'primary');d.append(result,plan);
 const vals=()=>['distance','consumption','price','litres','budget'].map(k=>fields[k].i.value);const calc=()=>fuelCalculation(options.value,...vals());const valid=()=>{const keys=['consumption','price',options.value==='trip'?'distance':options.value==='range'?'litres':'budget'];return keys.every(k=>fields[k].i.value!==''&&fields[k].i.validity.valid&&num(fields[k].i.value)>0)};
 const update=()=>{for(const [key,mode] of [['distance','trip'],['litres','range'],['budget','budget']])fields[key].l.hidden=options.value!==mode;result.replaceChildren();plan.disabled=!valid()||options.value==='range';if(!valid()){result.append(mk('p','Введіть додатні значення для розрахунку.','small'));return}const r=calc();result.append(mini('Вартість',money(r.cost),'negative'),mini('Відстань',r.distance.toLocaleString('uk-UA',{maximumFractionDigits:1})+' км'),mini('Пальне',r.litres.toFixed(2)+' л'),mini('Ціна 1 км',money(r.perKm)))};
 options.onchange=update;Object.values(fields).forEach(v=>v.i.oninput=update);d.onclose=()=>d.remove();document.body.append(d);update();d.showModal();
 }
}
export function renderResource(box,rows){box.replaceChildren();box.append(mk('h4','Ресурс за регламентом'));let any=false;for(const r of rows.filter(r=>!r.inspect&&r.last)){const metrics=[];if(r.interval>0&&r.left!==null)metrics.push(1-r.left/r.interval);if(r.months>0&&r.date&&r.dueDate&&r.days!==null){const duration=(date(r.dueDate)-date(r.date))/86400000;if(duration>0)metrics.push(1-r.days/duration)}if(!metrics.length)continue;any=true;const used=Math.max(0,Math.max(...metrics));const line=mk('div',undefined,'insight-resource');const label=mk('div',undefined,'insight-resource-label');label.append(mk('strong',r.name),mk('span',used>=1?'Термін настав':Math.round(used*100)+'%'));const bar=mk('progress');bar.max=1;bar.value=Math.min(1,used);bar.style.accentColor=used>=1?'var(--danger)':used>=.75?'#d97706':'var(--good)';const left=[r.left!==null?(r.left<0?'Перевищено '+(-r.left)+' км':'Залишок '+r.left+' км'):'',r.days!==null?(r.days<0?'Прострочено '+(-r.days)+' дн.':'Залишок '+r.days+' дн.'):''].filter(Boolean).join(' · ');line.append(label,bar,mk('small',left));if(r.forecast)line.append(mk('small','Прогноз за пробігом: ≈ '+dateText(r.forecast)));box.append(line)}if(!any)box.append(mk('p','Додайте попередні роботи з датою або пробігом.','small'));box.append(mk('small','Показано використану частку інтервалу, не фізичний стан деталі.','small'))}
export function mountFinance(){
 const source=()=>{const x=read('mii-oklad.ledger.v1',{});return Array.isArray(x.transactions)?x.transactions:[]};
 const finance=mk('section');finance.id='finance-insights';$('budget-actual')?.after(finance);
 const salary=mk('section');salary.id='salary-insights';salary.dataset.screen='salary';document.querySelector('.ledger-payroll')?.after(salary);
 const f=mountAnalytics(finance,'finance',()=>ledgerEntries(source())),s=mountAnalytics(salary,'salary',()=>ledgerEntries(source(),true));
 const update=()=>{if(document.body.dataset.page==='budget')f();if(document.body.dataset.page==='salary')s()};
 new MutationObserver(update).observe(document.body,{attributes:true,attributeFilter:['data-page']});window.addEventListener('unified-calendar',update);window.addEventListener('fixed-render',update);document.addEventListener('visibilitychange',update);setInterval(update,2000);
}

/* Vehicle telemetry: only completed full-to-full intervals certify consumption.
   Existing fuel records remain unknown; no historical full fills are invented. */
const kmValue=r=>r.mileage!==null&&r.mileage!==undefined&&String(r.mileage).trim()!==''&&Number.isFinite(Number(r.mileage))&&Number(r.mileage)>0?Number(r.mileage):null;
const volume=r=>r.litres!==null&&r.litres!==undefined&&Number.isFinite(Number(r.litres))&&Number(r.litres)>0?Number(r.litres):null;
const fuelKind=r=>/бензин/i.test(r.work||'')?'petrol':/газ/i.test(r.work||'')?'gas':/дизель/i.test(r.work||'')?'diesel':'unknown';
const fuelRows=rows=>rows.filter(r=>r&&r.category==='Пальне');
const datedSort=(a,b)=>iso(a.date).localeCompare(iso(b.date))||(kmValue(a)??Infinity)-(kmValue(b)??Infinity);
export function fuelCycles(rows){
 const all=fuelRows(rows);
 const dated=all.filter(r=>iso(r.date)).sort(datedSort);
 // A refuelling without a date cannot safely be assigned to an interval.
 if(all.some(r=>!iso(r.date)))return [];
 let start=null,litres=0,cost=0,valid=true,knownCost=true,lastKm=null,kind='unknown';const cycles=[];
 for(const r of dated){
  const d=iso(r.date),km=kmValue(r),l=volume(r),k=fuelKind(r);
  if(start){
   if(l===null)valid=false;else litres+=l;
   const paid=r.amount!==null&&r.amount!==undefined&&r.amount!==''&&Number.isFinite(Number(r.amount))&&Number(r.amount)>0?Number(r.amount):l!==null&&num(r.pricePerLitre)>0?l*num(r.pricePerLitre):null;
   if(paid===null)knownCost=false;else cost+=paid;
   if(k!=='unknown'&&kind!=='unknown'&&k!==kind)valid=false;
   if(k!=='unknown'&&kind==='unknown')kind=k;
   if(km!==null&&lastKm!==null&&km<lastKm)valid=false;
   if(km!==null)lastKm=km;
   // Without an odometer, same-day ordering around a full fill can be ambiguous.
   if(km===null&&dated.some(x=>x!==r&&iso(x.date)===d&&x.fullTank===true))valid=false;
   if(r.fullTank===true&&km!==null&&km>start.km&&valid&&litres>0){
    cycles.push({from:start.date,date:d,km:km-start.km,litres,cost:knownCost?cost:null,rate:litres/(km-start.km)*100,kind});
   }
  }
  if(r.fullTank===true){
   start=km!==null?{date:d,km}:null;litres=0;cost=0;valid=true;knownCost=true;lastKm=km;kind=k;
   if(dated.some(x=>x!==r&&iso(x.date)===d&&kmValue(x)===null))valid=false;
  }
 }
 return cycles;
}
export function weightedFuel(cycles){const km=cycles.reduce((n,c)=>n+c.km,0),litres=cycles.reduce((n,c)=>n+c.litres,0);return km>0?litres/km*100:null;}
function daysBetween(a,b){return Math.round((date(b)-date(a))/86400000)}
export function mileageSegments(rows){
 const records=rows.filter(r=>r&&r.category!=='Запчастини'&&!/придбано.*не встановлено/i.test(String(r.status||''))&&iso(r.date)&&kmValue(r)!==null).sort(datedSort);
 const segments=[];let rollback=0;
 for(let i=1;i<records.length;i++){
  const a=records[i-1],b=records[i],from=iso(a.date),to=iso(b.date),km=kmValue(b)-kmValue(a);
  if(km<0){rollback++;continue}
  segments.push({from,to,km});
 }
 return {segments,rollback,first:records[0]?iso(records[0].date):'',last:records.length?iso(records.at(-1).date):'',count:records.length};
}
// A dated interval allocates mileage evenly to days following the initial reading.
// This is an estimate unless both edges are observed. Never extrapolate beyond readings.
export function mileagePeriod(data,b){
 const {segments,first,last,count}=data;
 if(count<2)return {km:null,days:0,estimated:false,partial:true,parts:[]};
 const parts=[];let total=0,estimated=false,observed=false,coveredDays=0;
 for(const seg of segments){
  const duration=daysBetween(seg.from,seg.to);
  if(duration===0){if(inside(seg.to,b)){total+=seg.km;observed=true;parts.push({date:seg.to,km:seg.km})}continue}
  const begin=b.start&&b.start>shift(seg.from,1)?b.start:shift(seg.from,1),end=b.end&&b.end<seg.to?b.end:seg.to;
  if(begin>end)continue;
  const n=daysBetween(begin,end)+1;
  if(n<duration)estimated=true;
  total+=seg.km*n/duration;coveredDays+=n;observed=true;
  // Daily buckets are only for the visual; the period sum above is exact for complete intervals.
  for(let d=begin;d<=end;d=shift(d,1))parts.push({date:d,km:seg.km/duration});
 }
 const partial=!!(b.start&&first>=b.start||b.end&&last<b.end||data.rollback);
 return {km:observed?total:null,days:coveredDays,estimated,partial,parts};
}
const decimal=(v,d=1)=>v===null||!Number.isFinite(v)?'—':v.toLocaleString('uk-UA',{minimumFractionDigits:d,maximumFractionDigits:d});
function telemetryBars(title,rows,b,unit,weighted=false){
 const wrap=mk('div',undefined,'insight-chart');wrap.append(mk('h4',title));
 if(!rows.length){wrap.append(mk('p','Недостатньо даних.','small'));return wrap}
 const first=b.start||rows[0].date,last=b.end||rows.at(-1).date,days=daysBetween(first,last)+1;
 const grouping=days<=14?'day':days<=62?'week':days<=730?'month':'year';
 const groups=new Map();const key=d=>grouping==='day'?d:grouping==='week'?shift(first,Math.floor(daysBetween(first,d)/7)*7):grouping==='month'?d.slice(0,7):d.slice(0,4);
 for(const r of rows){const k=key(r.date),g=groups.get(k)||{km:0,litres:0};g.km+=r.km;g.litres+=r.litres||0;groups.set(k,g)}
 const values=[...groups].sort((a,b)=>a[0].localeCompare(b[0])).map(([k,g])=>({k,v:weighted?g.km>0?g.litres/g.km*100:0:g.km}));
 const max=Math.max(1,...values.map(x=>x.v)),graph=mk('div',undefined,'insight-bars');graph.style.setProperty('--columns',values.length);
 const detail=mk('p','Натисніть на стовпчик для значення.','small insight-bar-detail');
 for(const {k,v} of values){const label=grouping==='year'?k:grouping==='month'?date(k+'-01').toLocaleDateString('uk-UA',{month:'short',year:days>365?'2-digit':undefined}):date(k).toLocaleDateString('uk-UA',{day:'numeric',month:'numeric'});
 const desc=label+' · '+decimal(v,weighted?2:0)+' '+unit,col=button('',()=>detail.textContent=desc,'insight-bar-col');col.title=desc;col.setAttribute('aria-label',desc);const track=mk('span',undefined,'insight-track'),bar=mk('i',undefined,'insight-bar');bar.style.height=(v/max*100)+'%';bar.style.background=weighted?'#0891b2':'#2563eb';track.append(bar);col.append(track,mk('small',label));graph.append(col)}
 wrap.append(graph,detail);return wrap;
}
function renderTelemetry(root,raw,b,expenseRows){
 const box=mk('section',undefined,'vehicle-telemetry');box.append(mk('h3','Пальне та пробіг'));
 const cycles=fuelCycles(raw),selected=cycles.filter(c=>inside(c.date,b)),avg=weightedFuel(selected),latest=cycles.at(-1),fuel=fuelRows(raw).filter(r=>inside(iso(r.date),b)||!b.start&&!b.end&&!iso(r.date));
 const litres=fuel.reduce((n,r)=>n+(volume(r)||0),0),distData=mileageSegments(raw),distance=mileagePeriod(distData,b);
 const cards=mk('div',undefined,'insight-kpis');
 cards.append(mini('Остання фактична витрата'+(latest?' · '+dateText(latest.date):''),decimal(latest?.rate??null,2)+' л/100 км'),
 mini('Середня витрата за період',decimal(avg,2)+' л/100 км'),mini('Заправлено за період',decimal(litres,1)+' л'),
 mini('Пройдено за період',(distance.km!==null&&(distance.estimated||distance.partial)?'≈ ':'')+decimal(distance.km,0)+' км'));
 const actualKm=selected.reduce((n,c)=>n+c.km,0),actualCost=selected.reduce((n,c)=>n+(c.cost||0),0);
 cards.append(mini('Пальне на 1 км',actualKm>0&&selected.every(c=>c.cost!==null)?money(actualCost/actualKm):'—'),
 mini('Середньодобовий пробіг',distance.km!==null&&distance.days>0?'≈ '+decimal(distance.km/distance.days,1)+' км':'—'),mini('Середньомісячний пробіг',distance.km!==null&&distance.days>0?'≈ '+decimal(distance.km/distance.days*30.44,0)+' км':'—'),mini('Спожито у завершених циклах',selected.length?decimal(selected.reduce((n,c)=>n+c.litres,0),1)+' л':'—'));
 if(distance.km!==null&&distance.km>0&&!distance.partial)cards.append(mini('Усі витрати на 1 км',(distance.estimated?'≈ ':'')+money(sum(expenseRows)/distance.km)));
 if(avg!==null)cards.append(mini('Мін. / макс. витрата',decimal(Math.min(...selected.map(c=>c.rate)),2)+' / '+decimal(Math.max(...selected.map(c=>c.rate)),2)+' л/100 км'));
 box.append(cards);
 if(b.previousStart){const priorDistance=mileagePeriod(distData,{start:b.previousStart,end:b.previousEnd});if(distance.km!==null&&priorDistance.km>0&&!distance.partial&&!priorDistance.partial){const delta=(distance.km/priorDistance.km-1)*100;box.append(mk('p','Пробіг проти попереднього рівного періоду: '+(delta>0?'+':'')+decimal(delta,1)+'% (за показниками одометра)','small'))}const previous=weightedFuel(cycles.filter(c=>inside(c.date,{start:b.previousStart,end:b.previousEnd})));if(previous!==null&&previous>0&&avg!==null){const delta=(avg/previous-1)*100;box.append(mk('p','Витрата проти попереднього рівного періоду: '+(delta>0?'+':'')+decimal(delta,1)+'%','small'))}}
 box.append(mk('p',selected.length?'Розраховано за '+selected.length+' завершеними циклами від повного до повного бака; цикл віднесено до дати завершення.':'Для розрахунку потрібні щонайменше дві заправки з позначкою «Повний бак» та пробігом. Старі записи можна уточнити.','small'));
 if(fuelRows(raw).some(r=>!iso(r.date)))box.append(mk('p','Є заправки без коректної дати; уточніть дати для достовірної витрати.','small'));
 box.append(telemetryBars('Динаміка витрати пального',selected,b,'л/100 км',true));
 if(distance.km===null)box.append(mk('p','Для статистики пробігу потрібні два датовані показники одометра.','small'));
 else box.append(mk('p','Пробіг за наявними показниками одометра'+(distance.partial?' (період покрито не повністю)':'')+'. Між записами кілометри розподілено рівномірно; без щоденних показників графік приблизний.','small'));
 if(distData.rollback)box.append(mk('p','Знайдено зменшення показника одометра; суперечливий інтервал пропущено.','small'));
 box.append(telemetryBars('Динаміка пробігу',distance.parts,b,'км'));root.append(box);
}

export function mileageForecast(rows,left,today=day(new Date())){
 if(!Number.isFinite(left)||left<=0)return null;
 const data=mileageSegments(rows);
 const window=mileagePeriod(data,{start:shift(today,-89),end:today});
 if(window.km===null||window.days<14||window.km<=0||data.rollback||!data.last||daysBetween(data.last,today)>14)return null;
 const rate=window.km/window.days;if(rate<=0)return null;
 const days=Math.ceil(left/rate);return days<=3650?shift(today,days):null;
}
