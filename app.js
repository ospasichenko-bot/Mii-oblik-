import {leaveNames,shiftHours,dateRange} from './timesheet.mjs?v=250';
import {mountFinance} from './insights.mjs?v=248';
import { calculate, isWeekend, monthDays, parseQuantity, workConfig } from './payroll.mjs?v=18';
import { createBudget } from './budget.mjs?v=18';

const PREFKEY='mii-oblik.preferences';
const defaults={accounts:['ПриватБанк','Райффайзен','Monobank','Готівка'].map(name=>({name,hidden:false})),income:['Зарплата','Ремонт','Інше'],expense:['Продукти','Комунальні','Транспорт','Інше'],rates:{UAH:1,USD:null,EUR:null,PLN:null,GBP:null,CHF:null},calendar:{money:true,tasks:true,requests:true,savings:true,work:true},taskReminder:'off',start:'',decimals:2,confirmDelete:true,lastBackup:''};
function readPrefs(){try{return {...defaults,...JSON.parse(localStorage.getItem(PREFKEY)||'{}')};}catch{return {...defaults};}}
const prefs=readPrefs();
if(!Array.isArray(prefs.accounts)||prefs.accounts.length<4||!prefs.accounts.every(a=>a&&typeof a.name==='string')||!prefs.accounts.some(a=>!a.hidden))prefs.accounts=defaults.accounts;
for(const k of ['income','expense'])if(!Array.isArray(prefs[k])||!prefs[k].every(x=>typeof x==='string'))prefs[k]=defaults[k];
if(!prefs.rates||typeof prefs.rates!=='object'||Array.isArray(prefs.rates))prefs.rates=defaults.rates;
prefs.rates.UAH=1; if(!prefs.calendar||typeof prefs.calendar!=='object')prefs.calendar=defaults.calendar;
prefs.decimals=prefs.decimals===0?0:2;
const savePrefs=()=>localStorage.setItem(PREFKEY,JSON.stringify(prefs));
const accountNames=prefs.accounts.map(a=>a.name);
const accountChoices=(selected)=>prefs.accounts.flatMap((a,i)=>!a.hidden||i===selected?[[String(i),a.name+(a.hidden?' (прихований)':'')]]:[]);
const htmlSafe=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const accountOpts=selected=>accountChoices(selected).map(([i,n])=>`<option value="${i}">${htmlSafe(n)}</option>`).join('');
const createLedger = (() => {

const KEY = 'mii-oklad.ledger.v1';
const ACCOUNTS = accountNames;
const $ = id => document.getElementById(id);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const monthOf = date => date.slice(0,7);
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function createLedger(money) {
  const root = $('money-ledger');
  const fmt = cents => money.format(cents / 100);
  let data;
  try { data = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { data = null; }
  data ??= {opening:{}, earned:{}, transactions:[]};
  data.opening ??= {}; data.earned ??= {}; data.transactions ??= [];
  let currentMonth = today().slice(0,7);
  let editingId = null; let pendingFixed=null;

  root.innerHTML = `
    <div class="ledger-head"><div><h2>Облік грошей і виплат</h2><p>Окремі залишки карток і готівки, виплати зарплати, доходи, витрати та перекази.</p></div><label class="month-label">Місяць зарплати<input id="ledger-month" type="month" min="1900-01" max="2199-12"></label></div>
    <div class="ledger-payroll"><div><span class="small">Нараховано за місяць</span><strong id="ledger-earned">—</strong></div><div><span class="small">Виплачено</span><strong id="ledger-paid">—</strong></div><div><span class="small">Залишилось отримати</span><strong id="ledger-due">—</strong></div><button id="ledger-payout" class="primary" type="button">Зафіксувати виплату</button></div>
    <h3>Залишки на рахунках</h3>
    <div id="ledger-accounts" class="ledger-accounts"></div><button type="button" data-go="adjustments">Коригувати залишки</button>
    <div class="ledger-actions"><button id="ledger-income" class="subtle" type="button">+ Дохід</button><button id="ledger-expense" class="subtle" type="button">− Витрата</button><button id="ledger-transfer" class="subtle" type="button">⇄ Переказ між рахунками</button></div>
    <h3>Історія операцій</h3><div class="ledger-filter"><label class="label">Показати за місяць<input id="ledger-filter-month" type="month"></label><input id="history-search" placeholder="Пошук операцій"><select id="history-kind"><option value="">Усі типи</option><option value="income">Дохід</option><option value="expense">Витрата</option><option value="payout">Зарплата</option><option value="transfer">Переказ</option><option value="adjustment">Коригування</option></select><button id="ledger-all" class="subtle" type="button">Усі операції</button></div>
    <ul id="ledger-history" class="ledger-history"></ul>
    <dialog id="ledger-dialog"><form id="ledger-form"><div class="dialog-top"><h2 id="ledger-title">Операція</h2><button type="button" class="icon-button" id="ledger-close" aria-label="Закрити">×</button></div>
      <label class="label budget-field" for="ledger-kind">Тип операції</label><select id="ledger-kind" class="day-type"><option value="income">Дохід</option><option value="expense">Витрата</option><option value="transfer">Переказ</option><option value="payout">Виплата зарплати</option></select>
      <label class="label budget-field" for="ledger-date">Дата</label><input id="ledger-date" type="date" required>
      <label class="label budget-field" for="ledger-category">Категорія</label><select id="ledger-category"></select><label class="label budget-field" for="ledger-name">Опис</label><input id="ledger-name" maxlength="80" placeholder="Наприклад, продукти або аванс" required>
      <label class="label budget-field" for="ledger-amount">Сума</label><div class="input-wrap"><input id="ledger-amount" inputmode="decimal" placeholder="0,00" maxlength="16" required><span>₴</span></div>
      <div id="ledger-account-wrap"><label class="label budget-field" for="ledger-account">Рахунок</label><select id="ledger-account" class="day-type"></select></div>
      <div id="ledger-to-wrap" hidden><label class="label budget-field" for="ledger-to">На рахунок</label><select id="ledger-to" class="day-type"></select></div>
      <div id="ledger-period-wrap" hidden><label class="label budget-field" for="ledger-period">За який місяць зарплата</label><input id="ledger-period" type="month"></div>
      <p id="ledger-error" class="error" role="alert" hidden></p><div class="dialog-actions budget-entry-actions"><button id="ledger-delete" class="subtle" type="button" hidden>Видалити</button><button class="primary" type="submit">Зберегти</button></div>
    </form></dialog>`;

  const accountOptions = accountOpts();
  $('ledger-account').innerHTML = accountOptions; $('ledger-to').innerHTML = accountOptions;
  $('ledger-month').value = currentMonth; $('ledger-filter-month').value = currentMonth;
  const persist = () => localStorage.setItem(KEY, JSON.stringify(data));
  const cents = raw => Math.round(parseQuantity(raw) * 100);
  const sum = (predicate) => data.transactions.filter(predicate).reduce((n,t)=>n+t.cents,0);
  const earned = () => Number(data.earned[currentMonth] || 0);
  const paid = () => sum(t=>t.kind==='payout' && t.period===currentMonth);
  const balance = i => Number(data.opening[i] || 0) + sum(t=>t.account===i && ['income','payout','savingIn','adjustment'].includes(t.kind)) - sum(t=>t.account===i && ['expense','savingOut'].includes(t.kind)) + sum(t=>t.kind==='transfer' && t.to===i) - sum(t=>t.kind==='transfer' && t.account===i);

  const parseActual=raw=>{const v=String(raw).trim().replace(/\s/g,'').replace(',','.');return /^-?\d+(?:\.\d{1,2})?$/.test(v)?Math.round(Number(v)*100):NaN;};
  function updateAdjustmentPreview(){for(const f of $('adjust-fields').querySelectorAll('input[data-adjust]')){const i=Number(f.dataset.adjust),target=parseActual(f.value),delta=target-balance(i);f.parentElement.querySelector('.adjust-delta').textContent=Number.isSafeInteger(target)?'Коригування: '+(delta>0?'+':'')+fmt(delta)+' · Новий баланс: '+fmt(target):'Введіть реальний залишок';}}
  function refreshAdjustments(){
    $('adjust-fields').innerHTML=ACCOUNTS.map((a,i)=>`<label class="adjust-field"><strong>${esc(a)}</strong><small>Баланс у програмі: ${fmt(balance(i))}</small><small>Реальний залишок, грн</small><input type="text" aria-label="Реальний залишок ${esc(a)}" data-adjust="${i}" inputmode="decimal" value="${(balance(i)/100).toFixed(2)}"><small class="adjust-delta"></small></label>`).join('');updateAdjustmentPreview();
  }
  $('adjust-fields').addEventListener('input',updateAdjustmentPreview);
  $('adjust-form').noValidate=true;
  $('adjust-form').addEventListener('submit',ev=>{ev.preventDefault();const fields=[...$('adjust-fields').querySelectorAll('input[data-adjust]')];const targets=fields.map(f=>({i:Number(f.dataset.adjust),target:parseActual(f.value)}));if(targets.some(({target})=>!Number.isSafeInteger(target)||Math.abs(target)>99999999999)){$('adjust-status').textContent='Перевірте всі суми (можна ввести 0 або від’ємне число).';return;}const changes=targets.map(({i,target})=>({i,delta:target-balance(i),target}));if(!changes.some(x=>x.delta)){$('adjust-status').textContent='Залишки вже відповідають введеним сумам.';return;}const previous=data.transactions.slice();for(const {i,delta,target} of changes){if(delta)data.transactions.push({id:'adj-'+Date.now()+'-'+i+'-'+Math.random().toString(36).slice(2),kind:'adjustment',name:'Коригування залишку',cents:delta,date:today(),account:i,actualBalance:target});}try{persist();}catch(err){data.transactions=previous;$('adjust-status').textContent='Не вдалося зберегти дані: '+err.message;return;}try{render();}catch(err){console.error('Balance refresh',err);}refreshAdjustments();$('adjust-status').textContent='Залишки успішно збережено.';});
  document.addEventListener('click',ev=>{if(ev.target.closest('[data-go="adjustments"]')){refreshAdjustments();$('adjust-status').textContent='';}});
  const amountClass = kind => kind === "expense" ? "op-expense" : ["income","payout"].includes(kind) ? "op-income" : kind==='adjustment' ? 'op-adjustment' : kind==='transfer' ? "op-transfer" : "op-saving";
  function render() {
    refreshCalendarMoney();
    const hm=today().slice(0,7);
    $('home-balance').textContent=fmt(ACCOUNTS.reduce((n,_,i)=>n+balance(i),0));
    $('home-month').textContent=new Intl.DateTimeFormat('uk-UA',{month:'long',year:'numeric'}).format(new Date(hm+'-01T12:00:00')).replace(/^./,c=>c.toUpperCase());
    $('home-income').textContent=fmt(sum(t=>monthOf(t.date)===hm && ['income','payout'].includes(t.kind)));
    $('home-expense').textContent=fmt(sum(t=>monthOf(t.date)===hm && t.kind==='expense'));
    renderFixed();
    $('home-accounts').innerHTML=`<table class="accounts-table"><thead><tr><th>Рахунок</th><th>Залишок</th></tr></thead><tbody>${ACCOUNTS.map((a,i)=>prefs.accounts[i].hidden?'':`<tr><td>${esc(a)}</td><td class="${balance(i)<0?'negative':''}">${fmt(balance(i))}</td></tr>`).join('')}</tbody><tfoot><tr><th>Всього</th><th>${fmt(ACCOUNTS.reduce((n,a,i)=>n+balance(i),0))}</th></tr></tfoot></table>`;
    const e=earned(), p=paid(); $('ledger-earned').textContent=fmt(e); $('ledger-paid').textContent=fmt(p); $('ledger-due').textContent=fmt(e-p);
    $('ledger-due').classList.toggle('budget-deficit', e-p<0);
    $('ledger-accounts').innerHTML = `<table class="accounts-table current-accounts"><thead><tr><th>Рахунок</th><th>Баланс, ₴</th></tr></thead><tbody>${ACCOUNTS.map((a,i)=>prefs.accounts[i].hidden?'':`<tr><td>${esc(a)}</td><td class="${balance(i)<0?'negative':''}">${fmt(balance(i))}</td></tr>`).join('')}</tbody><tfoot><tr><th>Всього</th><th>${fmt(ACCOUNTS.reduce((n,a,i)=>n+balance(i),0))}</th></tr></tfoot></table>`;
    if(document.body.dataset.page!=='adjustments') refreshAdjustments();
    const filter=$('ledger-filter-month').value;
    const list=data.transactions.filter(t=>(!filter || monthOf(t.date)===filter)&&(!prefs.start||t.date>=prefs.start)&&(!$('history-search')?.value||[t.name,ACCOUNTS[t.account],t.category].join(' ').toLowerCase().includes($('history-search').value.toLowerCase()))&&(!$('history-kind')?.value||t.kind===$('history-kind').value)).slice().sort((a,b)=>b.date.localeCompare(a.date));
    $('ledger-history').innerHTML=list.length ? list.map(t=>{const labels={income:'Дохід',expense:'Витрата',payout:'Виплата зарплати',transfer:'Переказ',savingOut:'До заощаджень',savingIn:'Із заощаджень',savingInitial:'Початкові заощадження',savingRate:'Зміна курсу',adjustment:'Коригування'}; const detail=t.kind==='transfer'?`${ACCOUNTS[t.account]} → ${ACCOUNTS[t.to]}`:`${ACCOUNTS[t.account]}${t.kind==='payout'?' · '+(t.period||''):''}`; const sign=t.kind==='expense'||t.kind==='transfer'?'−':t.kind==='income'||t.kind==='payout'||(t.kind==='adjustment'&&t.cents>0)?'+':''; return `<li><button type="button" data-id="${esc(t.id)}" class="subtle ledger-row"><span><strong>${esc(t.name)}</strong><small>${esc(t.date)} · ${labels[t.kind]} · ${esc(detail)}${t.category?' · '+esc(t.category):''}</small></span><b class="${amountClass(t.kind)}">${sign}${fmt(t.cents)}</b></button></li>`;}).join('') : '<li class="small">Операцій за цей період поки немає.</li>';
  }
  function plansFor(month){let plans=[];try{plans=JSON.parse(localStorage.getItem('mii-oklad.budget.v1')||'{}').expenses||[];}catch{} const [y,m]=month.split('-').map(Number);return plans.filter(p=>p.day).map(p=>({...p, id:p.id||('legacy:'+p.name+':'+p.category+':'+p.cents), due:month+'-'+String(Math.min(p.day,new Date(y,m,0).getDate())).padStart(2,'0'),month}));}
  function isPaid(p){return data.transactions.some(t=>t.kind==='expense'&&t.fixedId===p.id&&t.fixedMonth===p.month);}
  function pay(p){if(isPaid(p))return;open('expense');$('ledger-name').value=p.name;$('ledger-amount').value=String(p.cents/100);$('ledger-account').innerHTML=accountOpts(p.account??0);$('ledger-account').value=String(p.account??0);pendingFixed={fixedId:p.id,fixedMonth:p.month};$('ledger-kind').disabled=true;$('ledger-title').textContent='Підтвердження оплати';$('ledger-form').querySelector('[type=submit]').textContent='Сплатити';}
  function fixedButton(p){const b=document.createElement('button');b.type='button';b.className='subtle fixed-row';b.textContent=p.due+' · '+p.name+' · '+fmt(p.cents)+(isPaid(p)?' · Оплачено':' · Оплатити');b.disabled=isPaid(p);b.onclick=()=>pay(p);return b;}
  function renderFixed(){
    const selectedMonth=$('budget-month').value||today().slice(0,7);const ops=data.transactions.filter(t=>monthOf(t.date)===selectedMonth);const inc=ops.filter(t=>['income','payout'].includes(t.kind)).reduce((n,t)=>n+t.cents,0),out=ops.filter(t=>t.kind==='expense').reduce((n,t)=>n+t.cents,0);$('budget-actual-income').textContent=fmt(inc);$('budget-actual-expense').textContent=fmt(out);$('budget-actual-net').textContent=fmt(inc-out);const actual=$('budget-actual-list');actual.replaceChildren();const entries=ops.filter(t=>['income','expense','payout'].includes(t.kind)).sort((a,b)=>b.date.localeCompare(a.date));const heading=document.createElement('h3');heading.textContent='Фактичні операції за місяць';for(const t of entries){const b=document.createElement('button');b.className='subtle';b.type='button';b.classList.add('ledger-row','actual-row');const info=document.createElement('span'),name=document.createElement('strong'),date=document.createElement('small'),amount=document.createElement('b');name.textContent=t.name;date.textContent=t.date;info.append(name,date);amount.className=amountClass(t.kind);amount.textContent=(t.kind==='expense'?'−':'+')+fmt(t.cents);b.append(info,amount);b.onclick=()=>{if(t.carId)window.dispatchEvent(new CustomEvent('car-expense-open',{detail:t.carId}));else if(t.requestId)document.querySelector('[data-go="requests"]').click();else open(t.kind,t);};actual.append(b);}
    const hm=today().slice(0,7), bm=$('budget-month').value||hm;
    const box=$('home-plans'), budget=$('fixed-payments');box.replaceChildren();budget.replaceChildren();
    let items=[];try{items=JSON.parse(localStorage.getItem('mii-oklad.budget.v1')||'{}').expenses||[];}catch{}
    const plans=plansFor(bm);
    [...$('budget-expenses').children].forEach((row,i)=>{
      row.querySelector('.fixed-actions')?.remove();const item=items[i];if(!item)return;
      const id=item.id||('legacy:'+item.name+':'+item.category+':'+item.cents);
      const p=plans.find(x=>x.id===id)||{...item,id,month:bm,account:item.account??0};
      const paid=data.transactions.find(t=>t.kind==='expense'&&t.fixedId===id&&t.fixedMonth===bm);
      const actions=document.createElement('div');actions.className='fixed-actions';
      const status=document.createElement('span');status.textContent=paid?'✓ Оплачено '+paid.date:p.due?p.due+' · '+ACCOUNTS[p.account??0]:'Дата не задана';status.className=paid?'fixed-paid':p.due&&p.due<today()?'fixed-late':'';actions.append(status);
      const button=document.createElement('button');button.type='button';button.className=paid?'subtle':'primary';button.textContent=paid?'Скасувати оплату':'Сплатити';
      button.onclick=()=>{if(paid){if(confirm('Скасувати оплату та повернути суму на рахунок?')){data.transactions=data.transactions.filter(t=>t.id!==paid.id);persist();render();}}else pay(p);};actions.append(button);row.append(actions);
    });
    for(const p of plansFor(hm).filter(p=>p.due<today()&&!isPaid(p)))box.append(fixedButton(p));$('home-overdue').hidden=!box.children.length;
  }
  function remind(){if(document.hidden||localStorage.getItem('mii-oblik.reminder-days')==='off')return;const now=today(), d=new Date(now+'T12:00:00');d.setDate(d.getDate()+Number(localStorage.getItem('mii-oblik.reminder-days')??3));const end=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');const months=[...new Set([now.slice(0,7),end.slice(0,7)])];const due=months.flatMap(plansFor).filter(p=>p.due>=now&&p.due<=end&&!isPaid(p));if(!due.length)return;const k='mii-oklad.reminder.'+now; if(sessionStorage.getItem(k))return; if(document.querySelector('dialog[open]'))return;sessionStorage.setItem(k,'1');const dlg=document.createElement('dialog');const h=document.createElement('h3');h.textContent='Нагадування про оплату';dlg.append(h);for(const p of due){const b=fixedButton(p);b.onclick=()=>{dlg.close();pay(p);};dlg.append(b);}const close=document.createElement('button');close.textContent='Нагадати пізніше';close.onclick=()=>dlg.close();dlg.append(close);dlg.onclose=()=>dlg.remove();document.body.append(dlg);dlg.showModal();}
  window.addEventListener('fixed-render',renderFixed);$('budget-month').addEventListener('change',renderFixed);document.addEventListener('visibilitychange',()=>{if(!document.hidden){render();remind();}});setInterval(()=>{renderFixed();remind();},60000);setTimeout(remind,1200);
  function updateKind(){const k=$('ledger-kind').value; $('ledger-to-wrap').hidden=k!=='transfer'; $('ledger-period-wrap').hidden=k!=='payout'; $('ledger-title').textContent=({income:'Новий дохід',expense:'Нова витрата',transfer:'Переказ між рахунками',payout:'Виплата зарплати'})[k];}
  function open(kind, item=null, date=null){$('ledger-account').innerHTML=accountOpts(item?.account);$('ledger-to').innerHTML=accountOpts(item?.to);fillCategories(kind,item?.category);$('ledger-kind').disabled=!!item?.fixedId;$('ledger-form').querySelector('[type=submit]').textContent='Зберегти';editingId=item?.id||null; pendingFixed=item?.fixedId?{fixedId:item.fixedId,fixedMonth:item.fixedMonth}:null; $('ledger-kind').value=kind; $('ledger-date').value=item?.date||date||today(); $('ledger-name').value=item?.name||''; $('ledger-amount').value=item?String(item.cents/100).replace('.',','):''; $('ledger-account').value=String(item?.account??accountChoices()[0]?.[0]??0); $('ledger-to').value=String(item?.to??accountChoices()[1]?.[0]??0); $('ledger-period').value=item?.period||date?.slice(0,7)||currentMonth; $('ledger-delete').hidden=!item; $('ledger-error').hidden=true; updateKind(); $('ledger-dialog').showModal();}
  function fillCategories(kind,value=''){const el=$('ledger-category');el.replaceChildren(new Option('Без категорії',''),...[...new Set([...(kind==='expense'?prefs.expense:prefs.income),...(value?[value]:[])])].map(x=>new Option(x,x)));el.value=value;} $('ledger-kind').addEventListener('change',()=>{updateKind();fillCategories($('ledger-kind').value);}); $('ledger-close').addEventListener('click',()=>$('ledger-dialog').close());
  $('ledger-income').addEventListener('click',()=>open('income')); $('ledger-expense').addEventListener('click',()=>open('expense')); $('ledger-transfer').addEventListener('click',()=>open('transfer')); $('ledger-payout').addEventListener('click',()=>open('payout'));
  $('ledger-form').addEventListener('submit',ev=>{ev.preventDefault(); const kind=$('ledger-kind').value, name=$('ledger-name').value.trim(), amount=cents($('ledger-amount').value), account=$('ledger-account').value===''?NaN:Number($('ledger-account').value), to=$('ledger-to').value===''?NaN:Number($('ledger-to').value), date=$('ledger-date').value, period=$('ledger-period').value; let error='';
    if(!name) error='Вкажіть опис операції.'; else if(!Number.isFinite(amount)||amount<=0) error='Вкажіть суму більше нуля.'; else if(!Number.isInteger(account)||!prefs.accounts[account]||(kind==='transfer'&&(!Number.isInteger(to)||!prefs.accounts[to]))) error='Виберіть рахунок.'; else if(!date) error='Вкажіть дату.'; else if(kind==='transfer'&&account===to) error='Оберіть різні рахунки для переказу.'; else if(kind==='payout'&&(!period||amount>Math.max(0,Number(data.earned[period]||0)-sum(t=>t.kind==='payout'&&t.period===period&&t.id!==editingId)))) error='Сума виплати перевищує нараховану, але ще не виплачену зарплату за цей місяць.';
    if(!error&&pendingFixed&&data.transactions.some(t=>t.id!==editingId&&t.fixedId===pendingFixed.fixedId&&t.fixedMonth===pendingFixed.fixedMonth))error='Платіж уже проведено.'; if(error){$('ledger-error').textContent=error;$('ledger-error').hidden=false;return;}
    const item={id:editingId||('op-'+Date.now()+'-'+Math.random().toString(36).slice(2,7)),kind,name,cents:amount,date,account,category:$('ledger-category').value}; if(kind==='expense'&&pendingFixed)Object.assign(item,pendingFixed); if(kind==='transfer')item.to=to; if(kind==='payout')item.period=period;
    if(editingId){const ix=data.transactions.findIndex(t=>t.id===editingId);if(ix>=0)data.transactions[ix]=item;}else data.transactions.push(item);
    persist(); $('ledger-dialog').close(); render();
  });
  $('ledger-delete').addEventListener('click',()=>{if(prefs.confirmDelete&&!confirm('Видалити операцію?'))return;data.transactions=data.transactions.filter(t=>t.id!==editingId);persist();$('ledger-dialog').close();render();});
  $('ledger-history').addEventListener('click',ev=>{const b=ev.target.closest('button[data-id]');if(!b)return;const item=data.transactions.find(t=>t.id===b.dataset.id);if(item?.kind==='adjustment'){alert('Коригування залишку: '+fmt(item.cents)+'. Для нової зміни відкрийте налаштування рахунків.');return;}if(item?.carId){window.dispatchEvent(new CustomEvent('car-expense-open',{detail:item.carId}));return;}if(item?.requestId||item?.saving){document.querySelector('[data-go="'+(item.requestId?'requests':'savings')+'"]').click();return;}if(item)open(item.kind,item);});
  $('ledger-month').addEventListener('change',()=>{currentMonth=$('ledger-month').value;render();}); $('ledger-filter-month').addEventListener('change',render);$('history-search').addEventListener('input',render);$('history-kind').addEventListener('change',render); $('ledger-all').addEventListener('click',()=>{$('ledger-filter-month').value='';render();});
  window.addEventListener('budget-changed',render);
  render();
  function refreshCalendarMoney(){
    document.querySelectorAll('#days button[data-day]').forEach(b=>{
      const date=activeMonth+'-'+pad(b.dataset.day), incoming=sum(t=>t.date===date&&['income','payout'].includes(t.kind)), outgoing=sum(t=>t.date===date&&t.kind==='expense');
      for(const [cls,value,sign] of [['cal-income',incoming,'+'],['cal-expense',outgoing,'−']]){let el=b.querySelector('.'+cls);if(!el){el=document.createElement('span');el.className=cls;b.append(el);}el.textContent=value?sign+number.format(value/100):'';} let mark=b.querySelector('.cal-fixed');if(!mark){mark=document.createElement('span');mark.className='cal-fixed';b.append(mark);}const pending=plansFor(activeMonth).filter(p=>p.due===date&&!isPaid(p));mark.textContent=pending.length?'◷ '+number.format(pending.reduce((n,p)=>n+p.cents,0)/100):'';
    });
    window.dispatchEvent(new Event('unified-calendar'));
  }
  function showDate(date){const list=$('day-money-list');list.replaceChildren();for(const t of data.transactions.filter(t=>t.date===date)){const b=document.createElement('button');b.type='button';b.className='subtle';b.textContent=({income:'+',expense:'−',payout:'+',transfer:'⇄',savingOut:'◇',savingIn:'◇',savingInitial:'◇',savingRate:'◇',adjustment:'≈'})[t.kind]+' '+fmt(t.cents)+' · '+t.name+' · '+ACCOUNTS[t.account];b.addEventListener('click',()=>{dialog.close();if(t.kind==='adjustment'){document.querySelector('[data-go=adjustments]').click();return;}if(t.carId){window.dispatchEvent(new CustomEvent('car-expense-open',{detail:t.carId}));return;}if(t.requestId||t.saving){document.querySelector('[data-go="'+(t.requestId?'requests':'savings')+'"]').click();return;}open(t.kind,t);});list.append(b);}for(const p of plansFor(date.slice(0,7)).filter(p=>p.due===date&&!isPaid(p))){const b=fixedButton(p);b.onclick=()=>{dialog.close();pay(p);};list.append(b);}if(!list.children.length)list.textContent='Операцій немає';window.dispatchEvent(new CustomEvent('unified-day',{detail:date}));}
  return {transactions:()=>data.transactions,availableBalance:()=>ACCOUNTS.reduce((n,_,i)=>n+balance(i),0),fixedPlans:month=>plansFor(month).filter(p=>!isPaid(p)),replaceCarExpense(id,t){const previous=data.transactions;data.transactions=previous.filter(x=>x.carId!==id);if(t)data.transactions.push(t);try{persist()}catch(e){data.transactions=previous;throw e}try{render()}catch(e){console.error(e)}},addLinked(t){data.transactions.push(t);persist();render();},removeLinked(id){data.transactions=data.transactions.filter(t=>t.id!==id);persist();render();},refreshCalendarMoney,showDate,openDate(kind,date){open(kind,null,date);},setEarned(month, amount){if(!month)return; if(amount===null||amount===undefined||!Number.isFinite(amount)){delete data.earned[month];}else data.earned[month]=Math.round(amount*100); persist(); if($('ledger-month').value===month){currentMonth=month;render();}}};
}

return createLedger;
})();
const byId = id => document.getElementById(id);
const dateName = new Intl.DateTimeFormat('uk-UA', {dateStyle: 'full'});
const monthName = new Intl.DateTimeFormat('uk-UA', {month: 'long', year: 'numeric'});
const plural = new Intl.PluralRules('uk-UA');
const number = new Intl.NumberFormat('uk-UA', {maximumFractionDigits: 2});
const money = new Intl.NumberFormat('uk-UA', {style:'currency',currency:'UAH',currencyDisplay:'narrowSymbol',minimumFractionDigits:prefs.decimals,maximumFractionDigits:prefs.decimals});
const storageKey = 'mii-oklad.months.v1';
const salaryFields = [
  {input: byId('salary'), key: 'salary', hint: byId('salary-hint'), defaultHint: 'За повний місяць, '+workConfig().hours+' год на день'},
  {input: byId('unofficial-salary'), key: 'unofficialSalary', hint: byId('unofficial-hint'), defaultHint: 'Додаткова сума за місяць'}
];
const maxAmount = 999999999.99;
const monthPicker = byId('month-picker');
const days = byId('days');
const dialog = byId('day-dialog');
const dayHours = byId('day-hours');
const dayError = byId('day-error');
const dayType = byId('day-type');
const tripFields = byId('trip-fields');
const tripAmount = byId('trip-amount');
const tripHint = byId('trip-hint');
const tripDefaultHint = 'Сума за цю дату. Можна залишити порожньою.';
const saveNotice = byId('storage-status');
const removeDay = byId('remove-day');
const pad = value => String(value).padStart(2, '0');
const currentMonthKey = () => {
  const now = new Date();
  return now.getFullYear() + '-' + pad(now.getMonth() + 1);
};

let saved = {};
let activeMonth = currentMonthKey();
let selectedDay = null;
let storageAvailable = true;
try {
  saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}') || {};
} catch {
  storageAvailable = false;
}

function getRecord(key=activeMonth, persist=true) {
  if(!saved[key]) {
    const previous=Object.keys(saved).filter(k=>k<key).sort().pop();
    const source=previous?saved[previous]:{};
    saved[key]={salary:source.salary??'',unofficialSalary:source.unofficialSalary??'',entries:{},trips:{}};
    if(persist)storeRecord();
  }
  const record=saved[key];
  record.unofficialSalary ??= '';
  record.entries ??= {};
  record.trips ??= {};
  record.regularHours ??= {};
  record.shifts ??= {};
  record.leave ??= {};
  return record;
}

function storeRecord() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(saved));
    storageAvailable = true;
  } catch {
    storageAvailable = false;
  }
  renderStorageNotice();
}

function renderStorageNotice() {
  if (!storageAvailable) {
    saveNotice.classList.add('storage-warning');
    saveNotice.textContent = 'Застосунок не зберігає записи. Дані доступні до закриття або оновлення сторінки.';
    return;
  }
  saveNotice.textContent = 'Записи й оклад зберігаються на цьому телефоні окремо для кожного місяця.';
}

function period() {
  const [year, month] = activeMonth.split('-').map(Number);
  return [year, month - 1];
}

function renderSummary() {
  const record = getRecord();
  const hasSalary = record.salary !== '';
  const salary = hasSalary ? parseQuantity(record.salary) : 0;
  const hasUnofficial = record.unofficialSalary !== '';
  const unofficial = hasUnofficial ? parseQuantity(record.unofficialSalary) : 0;
  const result = calculate(...period(), salary, record.entries, record.trips, unofficial);
  const hasBase = hasSalary || hasUnofficial;
  const hasTrip = Object.keys(record.trips).length > 0;
  const hasRateForExtras = hasSalary || (result.extra === 0 && result.weekend === 0);
  byId('norm').textContent = result.norm + ' год';
  const dayLabel = {one: 'робочий день', few: 'робочі дні', many: 'робочих днів'};
  byId('workdays').textContent = result.workdays + ' ' + dayLabel[plural.select(result.workdays)] + ' × 8 год';
  byId('rate').textContent = hasSalary ? money.format(result.rate) + '/год' : '—';
  byId('base').textContent = hasSalary ? money.format(salary) : '—';
  byId('extra-hours').textContent = number.format(result.extra) + ' год × 2';
  byId('weekend-hours').textContent = number.format(result.weekend) + ' год × 2';
  byId('extra-pay').textContent = hasSalary ? money.format(result.extraPay) : '—';
  byId('weekend-pay').textContent = hasSalary ? money.format(result.weekendPay) : '—';
  byId('trip-pay').textContent = hasSalary || hasTrip ? money.format(result.tripPay) : '—';
  byId('total').textContent = hasSalary ? money.format(result.total) : '—';
  byId('combined-official').textContent = hasSalary ? money.format(salary) : '—';
  byId('combined-unofficial').textContent = hasUnofficial ? money.format(unofficial) : '—';
  byId('combined-base').textContent = hasBase ? money.format(result.combinedBase) : '—';
  const combinedTotal = hasBase && hasRateForExtras ? result.combinedTotal : null;
  byId('combined-total').textContent = combinedTotal === null ? '—' : money.format(combinedTotal);
  const [wy,wm]=period(), now=new Date(), todayKey=currentMonthKey(), limit=activeMonth<todayKey?monthDays(wy,wm):activeMonth===todayKey?now.getDate():0;
  let regular=0,extra=0,weekend=0,tripActual=0,assumed=0;
  for(let d=1;d<=limit;d++){
    const h=Number(record.entries[d]||0);
    if(isWeekend(wy,wm,d))weekend+=h;
    else {const explicit=record.regularHours[d]; if(explicit!==undefined)regular+=Number(explicit);else {regular+=workConfig().hours;assumed++;}extra+=h;}
    tripActual+=Number(record.trips[d]||0);
  }
  const round=n=>Math.round(n*100)/100;
  const regularPay=round(regular*result.rate),extraPay=round(extra*result.rate*workConfig().extra),weekendPay=round(weekend*result.rate*workConfig().weekend);
  const rows=[['Норма за місяць',result.norm,hasSalary?salary:null],['Відпрацьовано у будні',regular,hasSalary?regularPay:null],['Перепрацювання у будні ×'+workConfig().extra,extra,hasSalary?extraPay:null],['Робота у вихідні ×'+workConfig().weekend,weekend,hasSalary?weekendPay:null],['Всього відпрацьовано',regular+extra+weekend,hasSalary?round(regularPay+extraPay+weekendPay):null],['Доплата за відрядження',null,tripActual],['Залишилось планових годин',Math.max(0,result.norm-regular),null],['Неофіційний оклад за місяць',null,hasUnofficial?unofficial:null],['Прогноз зарплати за місяць',null,combinedTotal]];
  byId('work-totals').innerHTML=rows.map(([label,hours,pay],i)=>`<tr class="${i===4||i===8?'work-total':''}"><td>${label}</td><td>${hours===null?'—':number.format(hours)}</td><td>${pay===null?'—':money.format(pay)}</td></tr>`).join('');
  byId('work-assumption').textContent=assumed?`Будні без окремого запису: ${assumed} дн. × ${workConfig().hours} год (за графіком). Фактичні години можна уточнити в календарі.`:'Години за записами календаря. Майбутні дні не враховано.';
  byId('work-period').textContent=new Intl.DateTimeFormat('uk-UA',{month:'long',year:'numeric'}).format(new Date(activeMonth+'-01T12:00:00'));
  byId('work-month').value=activeMonth;
  budget.setCalculatedSalary(combinedTotal);
  try { ledger?.setEarned(activeMonth, combinedTotal); } catch(e) { console.error(e); }
}

function updateDayButton(button, year, month, day, hours, trip) {
  const weekend = isWeekend(year, month, day);
  button.classList.toggle('rest', weekend);
  button.classList.toggle('overtime', hours > 0 && !weekend);
  button.classList.toggle('weekend', hours > 0 && weekend);
  button.querySelector('.day-hours').textContent = hours
    ? number.format(hours) + ' год'
    : '';
  const isTrip = trip !== undefined;
  button.classList.toggle('has-trip', isTrip);
  button.querySelector('.day-trip').textContent = isTrip ? 'Відр.' : '';
  const description = weekend ? 'робота у вихідний' : 'перепрацювання';
  const details = [dateName.format(new Date(year, month, day))];
  const absence=getRecord().leave[day];
  if(absence&&leaveNames[absence.type]){
    button.dataset.leave=absence.type;
    button.querySelector('.day-leave').title=leaveNames[absence.type];
    details.push(leaveNames[absence.type]);
  }else delete button.dataset.leave;
  if (hours) details.push(description + ', ' + number.format(hours) + ' год');
  if (isTrip) details.push('відрядження' + (trip > 0 ? ', доплата ' + money.format(trip) : ''));
  if (!hours && !isTrip) details.push('додати запис');
  button.setAttribute('aria-label', details.join(', '));
}

function renderCalendar() {
  const [year, month] = period();
  const first = new Date(year, month, 1);
  const formatted = monthName.format(first);
  const label = formatted[0].toLocaleUpperCase('uk-UA') + formatted.slice(1);
  byId('month-title').textContent = label;
  byId('summary-month').textContent = label;
  const fragment = document.createDocumentFragment();
  const offset = (first.getDay() + 6) % 7;
  const count = monthDays(year, month);
  const today = new Date();
  const isCurrentMonth = activeMonth === currentMonthKey();
  const slots = Math.ceil((offset + count) / 7) * 7;
  const {entries, trips} = getRecord();
  for (let slot = 0; slot < slots; slot++) {
    const day = slot - offset + 1;
    if (day < 1 || day > count) {
      const blank = document.createElement('span');
      blank.setAttribute('aria-hidden', 'true');
      fragment.append(blank);
      continue;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'day';
    button.dataset.day = day;
    button.setAttribute('aria-haspopup', 'dialog');
    if (isCurrentMonth && day === today.getDate()) button.setAttribute('aria-current', 'date');
    const numeral = document.createElement('span');
    numeral.className = 'day-number';
    numeral.textContent = day;
    const hourLabel = document.createElement('span');
    hourLabel.className = 'day-hours';
    const tripLabel = document.createElement('span');
    tripLabel.className = 'day-trip';
    const leaveLabel=document.createElement('span');leaveLabel.className='day-leave';leaveLabel.setAttribute('aria-hidden','true');
    button.append(numeral, hourLabel, tripLabel,leaveLabel);
    updateDayButton(button, year, month, day, entries[day] ?? 0, trips[day]);
    fragment.append(button);
  }
  days.replaceChildren(fragment);
  ledger?.refreshCalendarMoney();
  selectAgenda(Math.min(count, isCurrentMonth ? today.getDate() : 1));
}

function setMonth(key) {
  if (!/^(19\d{2}|20\d{2}|21\d{2})-(0[1-9]|1[0-2])$/.test(key)) {
    monthPicker.value = activeMonth;
    return;
  }
  activeMonth = key;
  monthPicker.value = key;
  budget.setMonth(key);
  const record = getRecord();
  for (const {input, key, hint, defaultHint} of salaryFields) {
    input.value = record[key];
    updateMoneyError(input, hint, defaultHint, false);
  }
  renderCalendar();
  renderSummary();
}

function updateMoneyError(input, hint, defaultHint, invalid) {
  input.setAttribute('aria-invalid', String(invalid));
  hint.classList.toggle('error', invalid);
  hint.textContent = invalid ? 'Введіть суму від 0 до 999 999 999,99 грн.' : defaultHint;
}

function updateDayError(invalid) {
  dayHours.setAttribute('aria-invalid', String(invalid));
  dayError.hidden = !invalid;
  dayError.textContent = invalid ? 'Введіть число від 0 до 24 з точністю до сотих години.' : '';
}

function selectAgenda(day) {
  selectedDay=day;
  const [year,month]=period();
  byId('agenda-title').textContent=dateName.format(new Date(year,month,day));
  const {entries,trips}=getRecord();
  byId('agenda-work').textContent=[leaveNames[getRecord().leave[day]?.type]||'',getRecord().regularHours[day]!==undefined?`Звичайні години: ${getRecord().regularHours[day]}`:'',entries[day]?`${isWeekend(year,month,day)?'Робота у вихідний':'Перепрацювання'}: ${entries[day]} год`:'',trips[day]!==undefined?'Відрядження':''].filter(Boolean).join(' · ');
  days.querySelectorAll('button[data-day]').forEach(b=>b.classList.toggle('agenda-selected',Number(b.dataset.day)===day));
  ledger?.showDate(activeMonth+'-'+pad(day));
}
byId('agenda-edit').addEventListener('click',()=>{if(selectedDay!==null)openDay(selectedDay);});
function openDay(day) {
  selectedDay = day;
  const [year, month] = period();
  const weekend = isWeekend(year, month, day);
  const {entries, trips} = getRecord();
  const previous = entries[day];
  byId('regular-hours-wrap').hidden=weekend;
  byId('regular-hours').value=weekend?'':String(getRecord().regularHours[day]??(activeMonth+'-'+pad(day)<=currentMonthKey()+'-'+pad(new Date().getDate())?workConfig().hours:0));

  const previousTrip = trips[day];
  byId('day-title').textContent = dateName.format(new Date(year, month, day));
  byId('day-multiplier').textContent='×'+(weekend?workConfig().weekend:workConfig().extra);
  byId('day-multiplier').className = 'multiplier ' + (weekend ? 'weekend' : 'overtime');
  byId('day-hint').textContent = weekend
    ? 'Вкажіть усі години, відпрацьовані у вихідний.'
    : 'Вкажіть звичайні години та окремо перепрацювання понад '+workConfig().hours+' годин.';
  dayHours.value = previous ? number.format(previous) : '';
  const record=getRecord(), absence=record.leave[day], shift=record.shifts[day];
  dayType.value=absence?.type||(previousTrip===undefined?'regular':'trip');
  byId('shift-start').value=shift?.start||'';
  byId('shift-end').value=shift?.end||'';
  byId('leave-end').value='';
  byId('leave-end').min=activeMonth+'-'+pad(day);
  byId('leave-end').max='2199-12-31';
  byId('leave-end-wrap').hidden=Boolean(absence);
  byId('leave-pay').value=absence?.pay??'';
  updateShiftEditor();
  tripFields.hidden = dayType.value !== 'trip';
  tripAmount.value = previousTrip > 0 ? number.format(previousTrip) : '';
  updateMoneyError(tripAmount, tripHint, tripDefaultHint, false);
  removeDay.hidden = !previous && previousTrip === undefined && record.regularHours[day]===undefined&&!absence&&!shift;
  updateDayError(false);
  const presets = (weekend ? [4, 8, 12] : [1, 2, 4]).map(hours => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'subtle';
    button.textContent = hours + ' год';
    button.addEventListener('click', () => {
      dayHours.value = hours;
      updateDayError(false);
    });
    return button;
  });
  byId('presets').replaceChildren(...presets);
  ledger?.showDate(activeMonth+'-'+pad(day));
  dialog.showModal();
  dayType.focus({preventScroll: true});
}

function saveDay(hours, trip, regularHours, shift) {
  const record=getRecord();
  delete record.leave[selectedDay];
  if(shift)record.shifts[selectedDay]=shift;else delete record.shifts[selectedDay];
  if(regularHours===undefined)delete record.regularHours[selectedDay];else record.regularHours[selectedDay]=regularHours;
  const {entries, trips} = getRecord();
  if (hours > 0) {
    entries[selectedDay] = hours;
  } else {
    delete entries[selectedDay];
  }
  if (trip === undefined) {
    delete trips[selectedDay];
  } else {
    trips[selectedDay] = trip;
  }
  storeRecord();
  updateDayButton(days.querySelector('[data-day="' + selectedDay + '"]'), ...period(), selectedDay, hours, trip);
  renderSummary();
  selectAgenda(selectedDay);
  dialog.close();
}

for (const {input, key, hint, defaultHint} of salaryFields) {
  input.addEventListener('input', () => {
    const raw = input.value.trim();
    const amount = raw ? parseQuantity(raw) : 0;
    const invalid = !Number.isFinite(amount) || amount > maxAmount;
    updateMoneyError(input, hint, defaultHint, invalid);
    if (invalid) return;
    getRecord()[key] = raw;
    storeRecord();
    renderSummary();
  });
}
monthPicker.addEventListener('change', () => setMonth(monthPicker.value));
byId('current-month').addEventListener('click', () => setMonth(currentMonthKey()));
function calendarAdd(kind){if(selectedDay===null)return;window.dispatchEvent(new CustomEvent('calendar-new-'+kind,{detail:activeMonth+'-'+pad(selectedDay)}));}
document.querySelectorAll('[data-day-add]').forEach(b=>b.addEventListener('click',()=>calendarAdd(b.dataset.dayAdd)));
let calendarHold=null,holdTimer,blockedClickUntil=0;
function cancelCalendarHold(){clearTimeout(holdTimer);calendarHold=null;}
function calendarAddMenu(day){if(document.body.dataset.page==='home')document.querySelector('.bottom-nav [data-go="calendar"]').click();selectAgenda(day);const d=document.createElement('dialog');const title=document.createElement('h3');title.textContent=byId('agenda-title').textContent;d.append(title);for(const [kind,label] of [['task','+ Нове завдання'],['request','+ Нова заявка'],['cancel','Скасувати']]){const b=document.createElement('button');b.type='button';b.textContent=label;b.style.display='block';b.style.width='100%';b.style.margin='8px 0';b.onclick=()=>{d.close();if(kind!=='cancel')calendarAdd(kind);};d.append(b);}document.body.append(d);d.onclose=()=>d.remove();d.showModal();}
days.addEventListener('pointerdown',e=>{const b=e.target.closest('button[data-day]');if(!b||!e.isPrimary||e.button!==0)return;cancelCalendarHold();calendarHold={x:e.clientX,y:e.clientY,id:e.pointerId};holdTimer=setTimeout(()=>{if(!calendarHold)return;blockedClickUntil=Date.now()+1000;cancelCalendarHold();calendarAddMenu(Number(b.dataset.day));},650);});
days.addEventListener('pointermove',e=>{if(calendarHold&&e.pointerId===calendarHold.id&&Math.hypot(e.clientX-calendarHold.x,e.clientY-calendarHold.y)>12)cancelCalendarHold();});
for(const type of ['pointerup','pointercancel','scroll'])window.addEventListener(type,cancelCalendarHold,true);
days.addEventListener('contextmenu',e=>{if(e.target.closest('button[data-day]'))e.preventDefault();});
days.addEventListener('click', event => {
  if(Date.now()<blockedClickUntil){event.preventDefault();return;}
  const button = event.target.closest('button[data-day]');
  if (button) {if(document.body.dataset.page==='home')document.querySelector('.bottom-nav [data-go="calendar"]').click();selectAgenda(Number(button.dataset.day));}
});
const tsDialog=byId('timesheet-dialog');
let returnToTimesheet=false;
function renderTimesheet(){
  const [y,m]=period(), r=getRecord(), rows=byId('timesheet-rows');
  byId('timesheet-period').textContent=byId('work-period').textContent;
  rows.replaceChildren();
  let regular=0,extra=0,weekendHours=0,daysOff={unpaid:0,vacation:0,sick:0}, leavePay={vacation:0,sick:0};
  const cell=(tr,value,tag='td')=>{const e=document.createElement(tag);e.textContent=value;tr.append(e);return e;};
  const show=value=>value===undefined?'—':number.format(value);
  for(let day=1;day<=monthDays(y,m);day++){
    const tr=rows.insertRow(), shift=r.shifts[day], absence=r.leave[day], weekend=isWeekend(y,m,day);
    const button=document.createElement('button');
    button.type='button';button.className='subtle';button.textContent=pad(day)+'.'+pad(m+1);
    button.setAttribute('aria-label','Редагувати '+dateName.format(new Date(y,m,day)));
    button.onclick=()=>{tsDialog.close();returnToTimesheet=true;openDay(day);};
    cell(tr,'','th').append(button);
    const reg=absence?undefined:r.regularHours[day], ext=absence?undefined:(r.entries[day]??(reg===undefined?undefined:0));
    regular+=Number(reg||0);if(weekend)weekendHours+=Number(ext||0);else extra+=Number(ext||0);
    cell(tr,shift?.start||'—');cell(tr,shift?.end||'—');cell(tr,shift?'1 год':'—');
    cell(tr,show(reg));cell(tr,show(weekend?undefined:ext));
    if(absence&&leaveNames[absence.type]){
      tr.dataset.leave=absence.type;
      daysOff[absence.type]++;
      if(absence.pay!==null&&absence.pay!==undefined)leavePay[absence.type]+=Number(absence.pay);
      cell(tr,leaveNames[absence.type]+(absence.pay!=null?' · '+money.format(absence.pay):''));
    }else cell(tr,weekend?(ext?'Вихідний · '+show(ext)+' год':'Вихідний'):(r.trips[day]!==undefined?'Відрядження':'—'));
  }
  const total=byId('timesheet-total');total.replaceChildren();const tr=total.insertRow();
  cell(tr,'Разом','th').colSpan=4;cell(tr,show(regular));cell(tr,show(extra));cell(tr,'У вихідні: '+show(weekendHours)+' год');
  byId('timesheet-leave').textContent=Object.entries(leaveNames).filter(([key])=>daysOff[key]).map(([key,label])=>label+': '+daysOff[key]+' дн.'+(leavePay[key]?' · '+money.format(leavePay[key]):'')).join(' • ');
}
byId('work-timesheet').onclick=()=>{renderTimesheet();tsDialog.showModal();};
byId('timesheet-close').onclick=()=>tsDialog.close();
dialog.addEventListener('close',()=>{if(returnToTimesheet){returnToTimesheet=false;renderTimesheet();tsDialog.showModal();}});
function shiftError(message=''){
  const el=byId('shift-error');el.textContent=message;el.hidden=!message;
}
function updateShiftEditor(){
  const leave=Boolean(leaveNames[dayType.value]), start=byId('shift-start').value,end=byId('shift-end').value;
  byId('leave-fields').hidden=!leave;
  byId('leave-pay-wrap').hidden=dayType.value==='unpaid';
  byId('shift-fields').hidden=leave;
  byId('manual-work-fields').hidden=leave||Boolean(start||end);
  const weekend=isWeekend(...period(),selectedDay), computed=shiftHours(start,end,weekend);
  byId('shift-result').textContent=computed?(weekend?number.format(computed.extra)+' год у вихідний':number.format(computed.regular)+' звичайних год · '+number.format(computed.extra)+' понаднормових год'):'';
  shiftError();
}
function saveAbsence(){
  const from=activeMonth+'-'+pad(selectedDay),end=byId('leave-end-wrap').hidden?from:(byId('leave-end').value||from);
  const dates=dateRange(from,end);
  if(!dates.length||end>'2199-12-31')return shiftError('Перевір кінцеву дату (період не довший за рік).');
  const raw=dayType.value==='unpaid'?'':byId('leave-pay').value.trim();
  const pay=raw?parseQuantity(raw):null;
  if(raw&&(!Number.isFinite(pay)||pay>maxAmount))return shiftError('Вкажи коректну суму або залиш поле порожнім.');
  for(const key of dates){
    const r=saved[key.slice(0,7)], d=Number(key.slice(8));
    if(!r)continue;
    const selected=key===from;
    if(r.trips?.[d]!==undefined||r.entries?.[d]>0||r.shifts?.[d]||(!selected&&(r.leave?.[d]||r.regularHours?.[d]!==undefined))||(!r.leave?.[d]&&r.regularHours?.[d]>0)){
      return shiftError('На '+key+' вже є запис. Перевір його окремо, щоб не перезаписати.');
    }
  }
  for(const [i,key] of dates.entries()){
    const r=getRecord(key.slice(0,7),false),d=Number(key.slice(8)),[y,m]=key.split('-').map(Number);
    r.leave[d]={type:dayType.value,pay:i===0?pay:null};
    if(!isWeekend(y,m-1,d))r.regularHours[d]=0;
  }
  const day=selectedDay;
  storeRecord();renderCalendar();selectAgenda(day);renderSummary();dialog.close();
}
for(const id of ['shift-start','shift-end'])byId(id).addEventListener('input',updateShiftEditor);
byId('close-dialog').addEventListener('click', () => dialog.close());
removeDay.addEventListener('click', () => saveDay(0));
dayHours.addEventListener('input', () => updateDayError(false));
dayType.addEventListener('change', () => {
  tripFields.hidden = dayType.value !== 'trip';
  updateMoneyError(tripAmount, tripHint, tripDefaultHint, false);
  updateShiftEditor();
});
tripAmount.addEventListener('input', () => updateMoneyError(tripAmount, tripHint, tripDefaultHint, false));
byId('day-form').addEventListener('submit', event => {
  event.preventDefault();
  if(leaveNames[dayType.value]){saveAbsence();return;}
  const start=byId('shift-start').value,end=byId('shift-end').value;
  if(start||end){
    const computed=shiftHours(start,end,isWeekend(...period(),selectedDay));
    if(!computed)return shiftError('Вкажи початок і кінець в один день. Зміна має тривати довше за годину обіду.');
    let trip;
    if(dayType.value==='trip'){
      const raw=tripAmount.value.trim();trip=raw?parseQuantity(raw):0;
      if(!Number.isFinite(trip)||trip>maxAmount)return shiftError('Вкажи коректну доплату за відрядження.');
    }
    saveDay(computed.extra,trip,computed.regular,{start,end});return;
  }
  const raw = dayHours.value.trim();
  const amount = raw ? parseQuantity(raw) : 0;
  if (!Number.isFinite(amount) || amount > 24) {
    updateDayError(true);
    dayHours.focus();
    return;
  }
  let trip;
  if (dayType.value === 'trip') {
    const rawTrip = tripAmount.value.trim();
    trip = rawTrip ? parseQuantity(rawTrip) : 0;
    if (!Number.isFinite(trip) || trip > maxAmount) {
      updateMoneyError(tripAmount, tripHint, tripDefaultHint, true);
      tripAmount.focus();
      return;
    }
  }
  let regularHours;
  if(!isWeekend(...period(),selectedDay)){
    regularHours=parseQuantity(byId('regular-hours').value);
    if(!Number.isFinite(regularHours)||regularHours>workConfig().hours||regularHours+amount>24){byId('regular-hours').focus();alert('Вкажіть звичайні години від 0 до '+workConfig().hours+'. Загалом не більше 24 годин.');return;}
  }
  saveDay(amount, trip, regularHours);
});

let ledger = null;
for(const b of document.querySelectorAll("[data-day-money]"))b.addEventListener("click",()=>{const date=activeMonth+"-"+pad(selectedDay);if(ledger){dialog.close();ledger.openDate(b.dataset.dayMoney,date);}});
byId('fixed-account').innerHTML=prefs.accounts.map((a,i)=>`<option value="${i}">${htmlSafe(a.name)}${a.hidden?' (прихований)':''}</option>`).join('');
const budget = createBudget({setMonth, money});
setMonth(activeMonth);
renderStorageNotice();


try { ledger = createLedger(money); window.carFinance={accounts:selected=>accountChoices(selected),transaction:id=>ledger.transactions().find(t=>t.carId===id),replace:(id,t)=>ledger.replaceCarExpense(id,t)}; renderSummary(); } catch(e) { console.error(e); }

// Navigation is independent of calculator and ledger initialization.
try {
 const tag=(el,page)=>{if(el)el.dataset.screen=page;};
 tag(byId('home-screen'),'home'); tag(byId('work-time'),'work'); byId('work-month').addEventListener('change',()=>{const m=byId('month-picker');m.value=byId('work-month').value;m.dispatchEvent(new Event('change'));}); tag(document.querySelector('.intro'),'work'); tag(document.querySelector('.settings'),'work'); tag(document.querySelector('.calendar'),'calendar'); tag(document.querySelector('.rules'),'work'); tag(document.querySelector('.summary'),'salary'); tag(document.querySelector('.combined'),'salary'); tag(byId('budget'),'budget');
 const root=byId('money-ledger');
 for(const el of root.children){if(el.matches('dialog'))continue; tag(el,el.matches('.ledger-head,.ledger-payroll')?'salary':el.matches('.ledger-filter,.ledger-history')||el.textContent==='Історія операцій'?'history':'accounts');}
 function go(page){document.body.dataset.page=page;if(page==='home'&&activeMonth!==currentMonthKey())setMonth(currentMonthKey());document.querySelectorAll('#calendar-agenda .budget-fold').forEach(x=>{x.open=page!=='home';const q=x.querySelector('summary');if(q){q.tabIndex=page==='calendar'?-1:0;q.onkeydown=page==='calendar'?e=>{if(e.key==='Enter'||e.key===' ')e.preventDefault();}:null;}});document.querySelectorAll('.bottom-nav button').forEach(b=>{b.classList.toggle('selected',b.dataset.go===page);b.setAttribute('aria-current',b.dataset.go===page?'page':'false');});document.querySelector('main').scrollTop=0;window.scrollTo(0,0);}
 document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();go(b.dataset.go);}));
 document.querySelectorAll('[data-quick]').forEach(b=>b.addEventListener('click',()=>{const target=byId(b.dataset.quick);if(target)target.click();}));
 go('home');
} catch(e){console.error(e);}

// Independent daily planner and portable backup.
try {
 const ask=(title,value='',yesNo=false)=>new Promise(resolve=>{const d=document.createElement('dialog'),f=document.createElement('form'),h=document.createElement('h3'),i=document.createElement('input'),ok=document.createElement('button'),no=document.createElement('button');h.textContent=title;i.value=value;ok.textContent='OK';no.textContent='Скасувати';no.type='button';f.append(h);if(!yesNo)f.append(i);f.append(ok,no);d.append(f);document.body.append(d);const finish=v=>{d.close();d.remove();resolve(v);};f.onsubmit=e=>{e.preventDefault();finish(yesNo?true:i.value);};no.onclick=()=>finish(null);d.oncancel=e=>{e.preventDefault();finish(null);};d.showModal();});
 const key='mii-oklad.tasks.v1', el=id=>document.getElementById(id);
 const localDay=()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;};
 const nextDay=s=>{const [y,m,d]=s.split('-').map(Number), n=new Date(y,m-1,d+1);return `${n.getFullYear()}-${pad(n.getMonth()+1)}-${pad(n.getDate())}`;};
 let tasks=JSON.parse(localStorage.getItem(key)||'[]');
 const date=el('task-date');date.value=localDay();
 function markers(){document.querySelectorAll('.day[data-day]').forEach(b=>{b.querySelector('.task-marker')?.remove();const n=tasks.filter(t=>t.date===activeMonth+'-'+pad(Number(b.dataset.day))).length;if(n){const x=document.createElement('span');x.className='task-marker';x.textContent='✓ '+n;b.append(x);}});}
 function save(){localStorage.setItem(key,JSON.stringify(tasks));render();markers();window.dispatchEvent(new Event('unified-calendar'));}
 function roll(){let changed=false;for(const t of tasks)if(t.autoMove&&!t.done&&t.date<localDay()){t.date=localDay();changed=true;}if(changed)save();}
 function button(parent,label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;parent.append(b);}
 function check(parent,obj,fn){const l=document.createElement('label'),c=document.createElement('input'),s=document.createElement('span');c.type='checkbox';c.checked=obj.done;s.textContent=obj.title;if(obj.done)s.style.textDecoration='line-through';c.onchange=()=>{obj.done=c.checked;fn();save();};l.append(c,s);parent.append(l);}
 const expanded=new WeakSet();
 function timing(t){const d=document.createElement('dialog'),f=document.createElement('form');const h=document.createElement('h3');h.textContent='Час завдання та нагадування';f.append(h);const fields={};for(const [k,label,type] of [['date','Дата завдання','date'],['time','Час виконання (необов’язково)','time'],['reminderAt','Нагадати (дата і час)','datetime-local']]){const l=document.createElement('label'),i=document.createElement('input');l.textContent=label;i.type=type;i.value=t[k]||'';i.required=k==='date';l.append(i);f.append(l);fields[k]=i;}const ok=document.createElement('button');ok.textContent='Зберегти';ok.type='submit';f.append(ok);button(f,'Скасувати',()=>d.close());f.onsubmit=e=>{e.preventDefault();for(const [k,i] of Object.entries(fields))t[k]=i.value;t.reminderShown='';save();d.close();};d.append(f);document.body.append(d);d.onclose=()=>d.remove();d.showModal();}
 function timedReminder(){if(document.hidden)return;const due=tasks.filter(t=>!t.done&&t.reminderAt&&t.reminderShown!==t.reminderAt&&new Date(t.reminderAt).getTime()<=Date.now());if(!due.length)return;for(const t of due)t.reminderShown=t.reminderAt;save();alert('Нагадування: '+due.map(t=>t.title).join('; '));}setInterval(timedReminder,15000);setTimeout(timedReminder,1500);

 function menu(parent,items){const d=document.createElement('details'),q=document.createElement('summary');d.className='task-menu';q.textContent='⋮';q.setAttribute('aria-label','Дії');d.append(q);const panel=document.createElement('div');for(const [name,fn] of items)button(panel,name,()=>{d.open=false;fn();});d.append(panel);parent.append(d);}
 function taskHandle(head,card,list,selected,i,applyOrder=null,sub=false){
 if(selected.length<2)return;
 const grip=document.createElement('button');
 grip.type='button';grip.className='task-grip';grip.textContent='⠿';
 grip.setAttribute('aria-label','Перемістити '+(sub?'підзавдання ':'завдання ')+(i+1)+' стрілками вгору або вниз');
 head.prepend(grip);
 function move(to){
  if(to===i||to<0||to>=selected.length)return;
  const order=selected.slice();order.splice(to,0,order.splice(i,1)[0]);
  if(applyOrder){applyOrder(order);save();}else{let k=0;tasks=tasks.map(t=>t.date===date.value?order[k++]:t);save();list.children[to]?.querySelector('.task-grip')?.focus({preventScroll:true});}
 }
 grip.onkeydown=e=>{if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();move(i+(e.key==='ArrowUp'?-1:1));}};
 grip.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  grip.setPointerCapture(e.pointerId);
  const rows=Array.from(list.children).filter(row=>!sub||row.classList.contains('task-sub'));
  let to=i,y=e.clientY,frame;
  function mark(){
   rows.forEach(row=>row.style.boxShadow='');
   to=rows.filter(row=>{const r=row.getBoundingClientRect();return row!==card&&(y>r.top+r.height/2||(y===r.top+r.height/2&&r.top>card.getBoundingClientRect().top))}).length;
   if(to!==i)rows[to].style.boxShadow='0 '+(to<i?'-3':'3')+'px #159c95';
  }
  function scroll(){
   if(!card.isConnected)return;
   const main=document.querySelector('main'),r=main.getBoundingClientRect();const dy=y<r.top+48?-7:y>r.bottom-48?7:0;
   if(dy){main.scrollBy(0,dy);mark();}
   frame=requestAnimationFrame(scroll);
  }
  card.style.opacity='.6';scroll();
  grip.onpointermove=p=>{if(p.pointerId===e.pointerId){y=p.clientY;mark();}};
  grip.onpointerup=grip.onlostpointercapture=grip.onpointercancel=p=>{
   if(p.pointerId!==e.pointerId)return;
   cancelAnimationFrame(frame);card.style.opacity='';rows.forEach(row=>row.style.boxShadow='');
   grip.onpointermove=grip.onpointerup=grip.onlostpointercapture=grip.onpointercancel=null;
   if(p.type==='pointerup')move(to);
  };
 };
}
function render(){const list=el('task-list');list.replaceChildren();const selected=tasks.filter(t=>t.date===date.value);const total=selected.reduce((n,t)=>n+(t.sub.length||1),0), completed=selected.reduce((n,t)=>n+(t.sub.length?t.sub.filter(s=>s.done).length:Number(t.done)),0);const progress=el('task-progress');progress.textContent=`${completed} / ${total} (${total?Math.round(completed/total*100):0}%)`;const bar=document.createElement('progress');bar.max=total||1;bar.value=completed;progress.prepend(bar);if(!selected.length)list.textContent='На цей день завдань немає.';selected.forEach((t,i)=>{const card=document.createElement('article');card.className='task-item';const head=document.createElement('div');head.className='task-group';taskHandle(head,card,list,selected,i);const n=t.sub.filter(s=>s.done).length; if(t.sub.length){const ring=document.createElement('span');ring.className='task-ring';ring.style.setProperty('--pct',`${n/t.sub.length*100}%`);ring.textContent=`${n}/${t.sub.length}`;head.append(ring);const title=document.createElement('button');title.className='task-title'+(t.done?' task-done':'');title.textContent=`${i+1}. ${t.title}`;title.onclick=()=>{if(expanded.has(t))expanded.delete(t);else expanded.add(t);render();};head.append(title);button(head,!expanded.has(t)?'⌄':'⌃',title.onclick);}else{check(head,t,()=>{});head.querySelector('label span').textContent=`${i+1}. ${t.title}`;}menu(head,[['+ Підзадача',async()=>{const v=await ask('Нова підзадача');if(v?.trim()){t.sub.push({title:v.trim(),done:false});t.done=false;save();}}],['Редагувати',async()=>{const v=await ask('Завдання',t.title);if(v?.trim()){t.title=v.trim();save();}}],['Позначити виконаним / відкрити',()=>{t.done=!t.done;t.sub.forEach(s=>s.done=t.done);save();}],['Дата, час і нагадування',()=>timing(t)],['Пріоритет',async()=>{const v=await ask('1 — високий, 2 — звичайний, 3 — низький','2');if(['1','2','3'].includes(v)){t.priority=['високий','звичайний','низький'][Number(v)-1];save();}}],[t.autoMove?'☑ Автоперенесення':'☐ Автоперенесення',()=>{t.autoMove=!t.autoMove;save();}],['На завтра',()=>{t.date=nextDay(t.date);save();}],['Інша дата',async()=>{const v=await ask('Дата РРРР-ММ-ДД',t.date);if(v&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))){t.date=v;save();}}],['Видалити',async()=>{if(await ask('Видалити завдання?','',true)){tasks=tasks.filter(x=>x!==t);save();}}]]);card.append(head);if(t.time||t.reminderAt){const timingLabel=document.createElement('small');timingLabel.textContent=[t.time?'Час: '+t.time:'',t.reminderAt?'Нагадування: '+t.reminderAt.replace('T',' '):''].filter(Boolean).join(' · ');card.append(timingLabel);}if(!t.done&&t.date<localDay())card.classList.add('task-overdue');if(t.autoMove){const tag=document.createElement('small');tag.textContent='↻ Автоперенесення';card.append(tag);}if(t.priority!=='звичайний'){const pr=document.createElement('small');pr.textContent=t.priority;card.append(pr);}if(expanded.has(t))t.sub.forEach((sub,j)=>{const row=document.createElement('div');row.className='task-sub';taskHandle(row,row,card,t.sub,j,order=>{t.sub=order},true);check(row,sub,()=>{t.done=t.sub.every(x=>x.done);});row.querySelector('label span').textContent=`${i+1}.${j+1}. ${sub.title}`;menu(row,[['Редагувати',async()=>{const v=await ask('Підзадача',sub.title);if(v?.trim()){sub.title=v.trim();save();}}],['Видалити',async()=>{if(await ask('Видалити підзадачу?','',true)){t.sub=t.sub.filter(x=>x!==sub);if(t.sub.length)t.done=t.sub.every(x=>x.done);save();}}]]);card.append(row);});list.append(card);});}
 el('task-add').onclick=async()=>{const v=await ask('Нове завдання');if(v?.trim()&&date.value){const t={title:v.trim(),date:date.value,done:false,priority:'звичайний',sub:[]};tasks.push(t);save();timing(t);}};date.onchange=render;window.addEventListener('calendar-new-task',e=>{date.value=e.detail;render();el('task-add').click();});
 const keys=['mii-oklad.months.v1','mii-oklad.budget.v1','mii-oklad.ledger.v1',key,'mii-oklad.requests.v1','mii-oklad.directory.v1','mii-oblik.theme','mii-oblik.reminder-days',PREFKEY,'mii-oblik.work','mii-oblik.car.v1','mii-oblik.car.plans.v1','mii-oblik.car.odo.v1','mii-oblik.car.profile.v1','mii-oblik.planning.v1'];
 el('backup-export').onclick=()=>{prefs.lastBackup=new Date().toISOString();savePrefs();el('backup-text').value=JSON.stringify({format:'mii-oklad-backup',version:1,data:Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)]))});el('backup-status').textContent='Копію створено. Збережіть код у безпечному місці.';};
 el('backup-select').onclick=()=>{el('backup-text').focus();el('backup-text').select();};
 el('backup-restore').onclick=async()=>{try{const b=JSON.parse(el('backup-text').value);if(b.format!=='mii-oklad-backup'||b.version!==1||!b.data)throw Error();for(const k of keys){if(k.startsWith('mii-oblik.car.')||k==='mii-oblik.planning.v1'){if(k in b.data&&b.data[k]!==null){const v=JSON.parse(b.data[k]);if(k==='mii-oblik.car.odo.v1'?!Number.isFinite(Number(v)):k==='mii-oblik.car.profile.v1'?(!v||typeof v!=='object'||Array.isArray(v)):!Array.isArray(v))throw Error();}continue;}if([PREFKEY,'mii-oblik.work'].includes(k)){if(k in b.data&&b.data[k]!==null){const obj=JSON.parse(b.data[k]);if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error();if(k===PREFKEY&&(!Array.isArray(obj.accounts)||obj.accounts.length<4||obj.accounts.some(a=>typeof a.name!=='string')||!obj.accounts.some(a=>!a.hidden)))throw Error();}continue;}if(k.startsWith('mii-oblik.')){if(k in b.data&&b.data[k]!==null&&!(k==='mii-oblik.theme'?['system','light','dark','ocean','emerald']:['off','0','1','3','5','7']).includes(b.data[k]))throw Error();continue;}if(!(k in b.data)){if(['mii-oklad.requests.v1','mii-oklad.directory.v1'].includes(k))continue;throw Error();}if(b.data[k]!==null){if(typeof b.data[k]!=='string')throw Error();const v=JSON.parse(b.data[k]);if(!v||typeof v!=='object'||(k===key&&!Array.isArray(v)))throw Error();}}if(!await ask('Замінити всі поточні записи резервною копією?','',true))return;for(const k of keys){if(!(k in b.data)&&k.startsWith('mii-oblik.'))continue;if(b.data[k]==null)localStorage.removeItem(k);else localStorage.setItem(k,b.data[k]);}location.reload();}catch(e){el('backup-status').textContent='Не вдалося відновити: перевірте резервний код.';}};
 roll();render();markers();monthPicker.addEventListener('change',markers);el('current-month').addEventListener('click',markers);document.addEventListener('visibilitychange',()=>{if(!document.hidden)roll();});setInterval(roll,60000);
} catch(e){console.error('Planner',e);}

// Repair requests and savings share the existing financial ledger.
try {
 const $=id=>document.getElementById(id), key='mii-oklad.requests.v1';
 const banks=accountNames;
 const today=()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;};
 const uid=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
 const load=(k, fallback)=>{try{return JSON.parse(localStorage.getItem(k))??fallback;}catch{return fallback;}};
 let requests=load(key,[]); const tx=()=>ledger.transactions();
 const fmt=n=>new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2,minimumFractionDigits:2}).format(n);
 const num=v=>Number(String(v).replace(',','.'));
 const create=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
 const btn=(root,label,fn)=>{const b=create('button',label,'subtle');b.type='button';b.onclick=fn;root.append(b);return b;};
 const go=page=>document.querySelector(`[data-go="${page}"]`).click();
 const paid=r=>tx().filter(t=>t.kind==='income'&&t.requestId===r.id).reduce((n,t)=>n+Number(t.cents||0),0);
 const save=()=>{localStorage.setItem(key,JSON.stringify(requests));renderRequests();markers();};
 function form(title,fields,submit){const d=create('dialog'),f=create('form');f.append(create('h2',title));const inputs={};for(const [id,label,type,val,options,required=true] of fields){const l=create('label',label);l.className='label';let e;if(options){e=create('select');for(const [v,n] of options){const o=create('option',n);o.value=v;e.append(o);}}else{e=create(type==='textarea'?'textarea':'input');if(type!=='textarea')e.type=type;if(type==='number'){e.step='any';e.min='0';}}e.value=val??'';e.required=required;inputs[id]=e;f.append(l,e);}if(inputs.currency&&inputs.rate)inputs.currency.onchange=()=>{inputs.rate.value=prefs.rates[inputs.currency.value]||'';};const err=create('p','','error');f.append(err);const ok=create('button','Зберегти','primary');ok.type='submit';f.append(ok);btn(f,'Скасувати',()=>d.close());f.onsubmit=e=>{e.preventDefault();try{submit(Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value])));d.close();}catch(ex){err.textContent=ex.message;}};d.append(f);document.body.append(d);d.onclose=()=>d.remove();d.showModal();}
 const bankOptions=accountChoices();const firstBank=bankOptions[0][0];
 const statuses=['Нова','У роботі','Очікування запчастин','Виконано'];
 const directoryKey='mii-oklad.directory.v1';
 const directory=load(directoryKey,{clients:[],equipment:[]});
 const norm=v=>String(v||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('uk-UA');
 const persistDirectory=()=>localStorage.setItem(directoryKey,JSON.stringify(directory));
 function clientFor(name,phone='',address=''){let c=directory.clients.find(x=>norm(x.name)===norm(name));if(!c){c={id:uid(),name:name.trim(),phone,address};directory.clients.push(c);}else if(!c.phone&&phone)c.phone=phone;return c;}
 function equipmentFor(c,name,separate=false){let e=!separate&&directory.equipment.find(x=>x.clientId===c.id&&norm(x.name)===norm(name));if(!e){e={id:uid(),clientId:c.id,name:name.trim()};directory.equipment.push(e);}return e;}
 for(const r of requests){const c=directory.clients.find(x=>x.id===r.clientId)||clientFor(r.client||'Без назви',r.phone||'');const e=directory.equipment.find(x=>x.id===r.equipmentId&&x.clientId===c.id)||equipmentFor(c,r.equipment||'Без назви');r.clientId=c.id;r.equipmentId=e.id;}
 persistDirectory();localStorage.setItem(key,JSON.stringify(requests));
 let view='journal',sortField='date',ascending=false;
 function editClient(x){form('Редагувати контрагента',[['name','Назва','text',x.name],['contact','Клієнт','text',x.contact||'',null,false],['phone','Телефон','tel',x.phone||'',null,false],['address','Адреса','text',x.address||'',null,false],['notes','Примітки','textarea',x.notes||'',null,false]],v=>{if(!v.name.trim()||directory.clients.some(c=>c.id!==x.id&&norm(c.name)===norm(v.name)))throw Error('Вкажіть унікальну назву або об’єднайте дублікати');Object.assign(x,v,{name:v.name.trim()});for(const r of requests.filter(r=>r.clientId===x.id)){r.client=x.name;}persistDirectory();save();});}
 function editEquipment(x){form('Редагувати обладнання',[['name','Назва','text',x.name],['notes','Примітки','textarea',x.notes||'',null,false]],v=>{if(!v.name.trim())throw Error('Вкажіть назву');Object.assign(x,v,{name:v.name.trim()});for(const r of requests.filter(r=>r.equipmentId===x.id))r.equipment=x.name;persistDirectory();save();});}
 function mergeClient(x){const others=directory.clients.filter(c=>c.id!==x.id);if(!others.length)return alert('Немає інших контрагентів.');form('Об’єднати контрагентів',[['target','Залишити контрагента','text',others[0].id,others.map(c=>[c.id,c.name])]],v=>{const target=others.find(c=>c.id===v.target);if(!target)throw Error('Виберіть контрагента');if(!confirm('Перенести всі заявки та обладнання «'+x.name+'» до «'+target.name+'»?'))throw Error('Об’єднання скасовано');for(const k of ['contact','phone','address','notes'])if(!target[k]&&x[k])target[k]=x[k];for(const e of directory.equipment)if(e.clientId===x.id)e.clientId=target.id;for(const r of requests)if(r.clientId===x.id){r.clientId=target.id;r.client=target.name;}directory.clients=directory.clients.filter(c=>c.id!==x.id);persistDirectory();save();});}
 function editRequest(r,initialDate){const d=create('dialog'),f=create('form');d.className='request-editor';f.append(create('h2',r?'Редагувати заявку':'Нова заявка'));const inputs={};
 function field(id,label,type,value='',required=true){const l=create('label',label,'label');const e=create(type==='select'?'select':type==='textarea'?'textarea':'input');if(!['select','textarea'].includes(type))e.type=type;if(type==='textarea'){e.rows=4;e.addEventListener('input',()=>{e.style.height='auto';e.style.height=Math.max(112,e.scrollHeight+4)+'px';});}if(type==='number'){e.min='0';e.step='0.01';}e.required=required;inputs[id]=e;f.append(l,e);if(type!=='select')e.value=value??'';return e;}
 function options(el,items,value){el.replaceChildren();for(const [v,n] of items){const o=create('option',n);o.value=v;el.append(o);}el.value=value;}
 const cl=field('clientId','Контрагент','select');options(cl,[['','Виберіть контрагента'],...directory.clients.map(c=>[c.id,c.name]),['new','+ Новий контрагент']],r?.clientId||'');
 const name=field('client','Назва нового контрагента','text','',false),contact=field('contact','Клієнт','text','',false),phone=field('phone','Номер клієнта','tel','',false),address=field('address','Адреса','text','',false);
 const pick=btn(f,'Вибрати з контактів телефону',async()=>{try{if(!navigator.contacts?.select){alert('Вибір контактів недоступний у цьому браузері. Відкрийте сайт у Chrome на Android або введіть дані вручну.');return;}const [entry]=await navigator.contacts.select(['name','tel'],{multiple:false});if(entry){contact.value=entry.name?.[0]||'';const phones=entry.tel||[];phone.value=phones[0]||'';if(phones.length>1){const chooser=create('select');for(const n of phones)chooser.append(new Option(n,n));chooser.onchange=()=>{phone.value=chooser.value;};phone.after(chooser);}}}catch(e){alert('Не вдалося відкрити контакти. Введіть дані вручну.');}});const savedContact=field('savedContact','Збережені клієнти','select','',false);savedContact.onchange=()=>{const c=directory.clients.find(x=>x.id===cl.value);const t=c?.contacts?.[Number(savedContact.value)];if(savedContact.value!==''&&t){contact.value=t.name;phone.value=t.phone;}};const eq=field('equipmentId','Обладнання','select'),eqname=field('equipment','Назва нового обладнання','text','',false);
 function visible(el,show,req=false){el.hidden=!show;el.previousElementSibling.hidden=!show;el.required=show&&req;}
 const clientHints=create('div','','directory-hints'),equipmentHints=create('div','','directory-hints');name.after(clientHints);eqname.after(equipmentHints);
 function hints(){clientHints.replaceChildren();equipmentHints.replaceChildren();clientHints.hidden=cl.value!=='new'||!norm(name.value);equipmentHints.hidden=eq.value!=='new';if(!clientHints.hidden){const matches=directory.clients.filter(c=>norm(c.name).includes(norm(name.value))).slice(0,8);if(matches.length)clientHints.append(create('p','Контрагенти в базі:','small'));for(const c of matches)btn(clientHints,c.name,()=>{cl.value=c.id;syncClient();});}if(!equipmentHints.hidden){const matches=directory.equipment.filter(e=>norm(eqname.value).split(/\s+/).every(word=>norm(e.name).includes(word))).sort((a,b)=>Number(b.clientId===cl.value)-Number(a.clientId===cl.value)).slice(0,8);if(matches.length)equipmentHints.append(create('p',norm(eqname.value)?'Знайдене обладнання — натисніть для вибору:':'Наявне обладнання — виберіть або введіть нову назву:','small'));for(const e of matches){const own=e.clientId===cl.value;const owner=directory.clients.find(c=>c.id===e.clientId);btn(equipmentHints,e.name+(own?' · вибрати':' · '+(owner?.name||'інший клієнт')+' (назва)'),()=>{if(own){eq.value=e.id;syncEquipment();}else{eqname.value=e.name;hints();}});}}}
 name.addEventListener('input',hints);eqname.addEventListener('input',hints);
 function syncEquipment(){visible(eqname,eq.value==='new',true);hints();}
 function syncClient(initial=false){const c=directory.clients.find(x=>x.id===cl.value);visible(name,cl.value==='new',true);visible(phone,!!c||cl.value==='new');visible(address,!!c||cl.value==='new');visible(contact,!!c||cl.value==='new');pick.hidden=!(c||cl.value==='new');visible(savedContact,!!c?.contacts?.length);options(savedContact,[['','Вибрати збереженого клієнта'],...(c?.contacts||[]).map((t,i)=>[String(i),t.name+(t.phone?' · '+t.phone:'')])],'');contact.value=initial?(r?.contact||c?.contact||''):(c?.contact||'');phone.value=initial?(r?.phone||c?.phone||''):(c?.phone||'');address.value=c?.address||'';options(eq,[['','Виберіть обладнання'],...directory.equipment.filter(e=>e.clientId===cl.value).map(e=>[e.id,e.name]),['new','+ Нове обладнання']],initial?r?.equipmentId||'':cl.value==='new'?'new':'');syncEquipment();}
 cl.onchange=()=>syncClient();eq.onchange=syncEquipment;syncClient(true);
 field('date','Дата заявки','date',r?.date||initialDate||today());field('repair','Дата ремонту','date',r?.repair||'',false);field('fault','Несправність','textarea',r?.fault||'',false);field('amount','Сума ремонту, грн','number',r?r.cents/100:0);const st=field('status','Стан ремонту','select');options(st,statuses.map(x=>[x,x]),r?.status||statuses[0]);
 const err=create('p','','error');f.append(err);const ok=create('button','Зберегти','primary');ok.type='submit';f.append(ok);btn(f,'Скасувати',()=>d.close());
 f.onsubmit=ev=>{ev.preventDefault();try{const v=Object.fromEntries(Object.entries(inputs).map(([k,e])=>[k,e.value]));const cents=Math.round(num(v.amount)*100);if(!Number.isSafeInteger(cents)||cents<0||(r&&cents<paid(r)))throw Error('Сума не може бути меншою за отриману оплату');if(v.clientId==='new'&&!v.client.trim())throw Error('Вкажіть клієнта');if(v.equipmentId==='new'&&!v.equipment.trim())throw Error('Вкажіть обладнання');const existingClient=v.clientId==='new'&&directory.clients.find(x=>norm(x.name)===norm(v.client));if(existingClient&&!confirm('Такий контрагент уже є. Використати наявний запис?'))return;const c=v.clientId==='new'?clientFor(v.client,v.phone,v.address):directory.clients.find(x=>x.id===v.clientId);if(!c)throw Error('Виберіть контрагента');c.phone=v.phone;c.contact=v.contact.trim();c.address=v.address;c.contacts??=[];if((c.contact||c.phone)&&!c.contacts.some(t=>t.name===c.contact&&t.phone===c.phone))c.contacts.push({name:c.contact,phone:c.phone});const duplicate=v.equipmentId==='new'&&directory.equipment.find(x=>x.clientId===c.id&&norm(x.name)===norm(v.equipment));let separate=false;if(duplicate){if(confirm('Таке обладнання вже записане. Використати наявну одиницю?')){}else if(confirm('Створити окрему одиницю обладнання з такою самою назвою?'))separate=true;else return;}const e=v.equipmentId==='new'?equipmentFor(c,v.equipment,separate):directory.equipment.find(x=>x.id===v.equipmentId&&x.clientId===c.id);if(!e)throw Error('Виберіть обладнання');const item={...v,client:c.name,phone:c.phone,equipment:e.name,clientId:c.id,equipmentId:e.id,cents,id:r?.id||uid()};if(r)Object.assign(r,item);else requests.push(item);persistDirectory();save();d.close();}catch(ex){err.textContent=ex.message;}};d.append(f);document.body.append(d);d.onclose=()=>d.remove();d.showModal();}
 function payRequest(r){form('Оплата ремонту',[['amount','Сума оплати, грн','number',(r.cents-paid(r))/100],['date','Дата оплати','date',today()],['account','Рахунок','text',firstBank,bankOptions]],v=>{const cents=Math.round(num(v.amount)*100);if(!Number.isSafeInteger(cents)||cents<=0||cents>r.cents-paid(r))throw Error('Перевірте суму оплати');ledger.addLinked({id:uid(),kind:'income',requestId:r.id,name:'Ремонт: '+r.client+' · '+r.equipment,cents,date:v.date,account:Number(v.account)});renderRequests();markers();});}
 function debt(r){return r.status==='Виконано'?Math.max(0,r.cents-paid(r)):0;}
 function payState(r){return r.status!=='Виконано'?'pending':debt(r)>0?'unpaid':'paid';}
 const statusLabels={paid:'Оплачено',unpaid:'Борг',pending:''};
 function totals(list){const cents=list.reduce((n,r)=>n+r.cents,0),p=list.reduce((n,r)=>n+paid(r),0);return {cents,p,debt:list.reduce((n,r)=>n+debt(r),0)};}
 function totalLine(root,list){const t=totals(list);root.append(create('p',`Нараховано: ${fmt(t.cents/100)} ₴ · Оплачено: ${fmt(t.p/100)} ₴ · Борг: ${fmt(t.debt/100)} ₴`,'request-totals'));}
 function detail(r){const d=create('dialog');d.append(create('h2',r.client+' · '+r.equipment),create('p',r.fault||'Несправність не зазначено'),create('p',r.date+(r.repair?' · ремонт '+r.repair:'')+' · '+r.status));const c=directory.clients.find(x=>x.id===r.clientId);if(r.contact||c?.contact)d.append(create('p','Клієнт: '+(r.contact||c.contact)));if(r.phone||c?.phone){const phone=r.phone||c.phone,a=create('a',phone);a.href='tel:'+phone.replace(/[^+\d]/g,'');d.append(a);}if(c?.address)d.append(create('p',c.address));totalLine(d,[r]);if(paid(r)<r.cents)btn(d,'Отримати оплату',()=>{d.close();payRequest(r);});btn(d,'Редагувати',()=>{d.close();editRequest(r);});const eqRecord=directory.equipment.find(x=>x.id===r.equipmentId);if(eqRecord)btn(d,'Редагувати обладнання',()=>{d.close();editEquipment(eqRecord);});for(const t of tx().filter(t=>t.requestId===r.id)){const row=create('div',`${t.date} · ${fmt(t.cents/100)} ₴ · ${banks[t.account]} `);btn(row,'Скасувати оплату',()=>{if(confirm('Скасувати отримання коштів?')){ledger.removeLinked(t.id);renderRequests();markers();d.close();detail(r);}});d.append(row);}btn(d,'Видалити',()=>{if(!confirm('Видалити заявку? Контрагент та обладнання залишаться.'))return;const linked=tx().filter(t=>t.requestId===r.id);if(linked.length){if(confirm('Скасувати також отримані оплати? OK — скасувати, Скасувати — залишити гроші в обліку.')){for(const t of linked)ledger.removeLinked(t.id);}else{for(const t of linked){ledger.removeLinked(t.id);const copy={...t};delete copy.requestId;ledger.addLinked(copy);}}}requests=requests.filter(x=>x.id!==r.id);save();d.close();});btn(d,'Закрити',()=>d.close());document.body.append(d);d.onclose=()=>d.remove();d.showModal();}
 function table(root,headers,rows){const wrap=create('div',undefined,'request-table-wrap'),t=create('table',undefined,'request-table'),head=create('thead'),hr=create('tr');for(const [label,key] of headers){const th=create('th',label+(sortField===key?(ascending?' ↑':' ↓'):''));if(key){th.tabIndex=0;th.onclick=()=>{ascending=sortField===key?!ascending:true;sortField=key;renderRequests();};th.onkeydown=e=>{if(e.key==='Enter')th.click();};}hr.append(th);}head.append(hr);t.append(head);const body=create('tbody');for(const row of rows){const tr=create('tr');for(const [value,cls] of row.cells)tr.append(create('td',value,cls));tr.tabIndex=0;tr.onclick=row.open;tr.onkeydown=e=>{if(e.key==='Enter')row.open();};body.append(tr);}t.append(body);wrap.append(t);root.append(wrap);if(!rows.length)root.append(create('p','Записів немає.'));}
 function renderRequests(){const root=$('request-list');root.replaceChildren();const q=norm($('request-search').value),filter=$('request-payment-filter').value,client=$('request-client-filter');const selected=client.value;client.replaceChildren();for(const [v,n] of [['','Усі клієнти'],...directory.clients.map(c=>[c.id,c.name])]){const o=create('option',n);o.value=v;client.append(o);}client.value=directory.clients.some(c=>c.id===selected)?selected:'';const from=$('request-from').value,to=$('request-to').value;
 document.querySelectorAll('[data-request-view]').forEach(b=>b.classList.toggle('active',b.dataset.requestView===view));
 if(view==='journal'){const list=requests.filter(r=>(!client.value||r.clientId===client.value)&&(!filter||payState(r)===filter)&&(!from||r.date>=from)&&(!to||r.date<=to)&&norm([r.client,r.contact,r.equipment,r.phone,r.fault].join(' ')).includes(q));const value=r=>sortField==='payment'?payState(r):sortField==='debt'?debt(r):r[sortField]??'';list.sort((a,b)=>{const x=value(a),y=value(b);return (typeof x==='number'?x-y:String(x).localeCompare(String(y),'uk'))*(ascending?1:-1);});table(root,[['Контрагент','client'],['Обладнання','equipment'],['Дата','date'],['Сума, ₴','cents'],['Оплата','payment']],list.map(r=>({cells:[[r.client],[r.equipment],[r.date.split('-').reverse().join('.')],[fmt(r.cents/100),'numeric'],[statusLabels[payState(r)]+(payState(r)==='unpaid'?' '+fmt(debt(r)/100)+' ₴':''),'payment-'+payState(r)]],open:()=>detail(r)})));totalLine(root,list);return;}
 const entities=view==='clients'?directory.clients:directory.equipment;const list=entities.filter(x=>norm([x.name,x.phone,directory.clients.find(c=>c.id===x.clientId)?.name].join(' ')).includes(q)&&(!client.value||(view==='clients'?x.id:x.clientId)===client.value));
 if(view==='equipment'){table(root,[['Назва обладнання','name']],list.slice().sort((a,b)=>a.name.localeCompare(b.name,'uk')*(ascending?1:-1)).map(x=>({cells:[[x.name]],open:()=>editEquipment(x)})));return;}if(view==='clients')btn(root,'+ Контрагент',()=>form('Новий контрагент',[['name','Назва','text',''],['phone','Телефон','tel','',null,false],['address','Адреса','text','',null,false]],v=>{if(!v.name.trim())throw Error('Вкажіть назву');if(directory.clients.some(c=>norm(c.name)===norm(v.name)))throw Error('Контрагент уже існує');clientFor(v.name,v.phone,v.address);persistDirectory();renderRequests();}));
 const linked=x=>requests.filter(r=>view==='clients'?r.clientId===x.id:r.equipmentId===x.id);const rows=list.map(x=>{const rs=linked(x),t=totals(rs);return {x,rs,t};}).filter(x=>filter!=='unpaid'||x.t.debt>0);rows.sort((a,b)=>{const val=z=>sortField==='name'?z.x.name:sortField==='count'?z.rs.length:z.t[sortField]??z.x.name;const x=val(a),y=val(b);return (typeof x==='number'?x-y:String(x).localeCompare(String(y),'uk'))*(ascending?1:-1);});
 table(root,[[view==='clients'?'Клієнт':'Обладнання','name'],['Заявок','count'],['Сума, ₴','cents'],['Оплачено','p'],['Борг','debt']],rows.map(({x,rs,t})=>({cells:[[x.name+(view==='equipment'?' · '+(directory.clients.find(c=>c.id===x.clientId)?.name||''):'')],[String(rs.length)],[fmt(t.cents/100),'numeric'],[fmt(t.p/100),'payment-paid'],[fmt(t.debt/100),t.debt?'payment-unpaid':'payment-paid']],open:()=>{const d=create('dialog');d.append(create('h2',x.name));if(x.phone)d.append(create('p',x.phone));if(x.address)d.append(create('p',x.address));totalLine(d,rs);if(view==='clients'){btn(d,'Редагувати контрагента',()=>{d.close();editClient(x);});btn(d,'Об’єднати з іншим контрагентом',()=>{d.close();mergeClient(x);});}else btn(d,'Редагувати обладнання',()=>{d.close();editEquipment(x);});for(const r of rs){btn(d,r.date+' · '+r.equipment+' · '+(debt(r)>0?fmt(debt(r)/100)+' ₴ борг':statusLabels[payState(r)]),()=>{d.close();detail(r);});for(const t of tx().filter(t=>t.requestId===r.id))d.append(create('p',t.date+' · Оплата '+fmt(t.cents/100)+' ₴ · '+banks[t.account]));}btn(d,'Закрити',()=>d.close());document.body.append(d);d.onclose=()=>d.remove();d.showModal();}})));totalLine(root,rows.flatMap(x=>x.rs));const editBox=create('div',undefined,'directory-edit');editBox.append(create('h3',view==='clients'?'Редагувати контрагента':'Редагувати обладнання'));const sel=create('select');for(const {x} of rows){const o=create('option',x.name+(view==='equipment'?' · '+(directory.clients.find(c=>c.id===x.clientId)?.name||''):''));o.value=x.id;sel.append(o);}editBox.append(sel);if(rows.length)btn(editBox,'Редагувати',()=>{const x=entities.find(e=>e.id===sel.value);if(x)(view==='clients'?editClient:editEquipment)(x);});root.append(editBox);}
 document.querySelectorAll('[data-request-view]').forEach(b=>b.onclick=()=>{view=b.dataset.requestView;sortField=view==='journal'?'date':'name';ascending=view!=='journal';renderRequests();});for(const id of ['request-payment-filter','request-client-filter','request-from','request-to'])$(id).onchange=renderRequests;
 const sav=()=>tx().filter(t=>t.saving);const groupKey=t=>t.currency+'|'+t.bank;
 function groups(){const map=new Map();for(const t of sav().slice().sort((a,b)=>a.date.localeCompare(b.date))){const k=groupKey(t),g=map.get(k)||{currency:t.currency,bank:t.bank,qty:0,rate:1};g.qty+=(t.kind==='savingIn'?-1:t.kind==='savingRate'?0:1)*t.qty;g.rate=t.rate;map.set(k,g);}return [...map.values()];}
 function savingForm(g){form('Операція із заощадженнями',[['action','Тип операції','text','savingOut',[['savingOut','Поповнення з рахунку'],['savingIn','Зняття на рахунок'],['savingInitial','Початкові накопичення'],['savingRate','Оновити курс (без руху коштів)']]],['currency','Валюта','text',g?.currency||'USD',Object.keys(prefs.rates).map(x=>[x,x])],['bank','Місце зберігання','text',g?.bank||banks[0]],['qty','Сума валюти (0 для зміни курсу)','number',0],['rate','Курс, грн за одиницю','number',g?.rate||prefs.rates.USD||''],['account','Поточний рахунок','text',firstBank,bankOptions],['date','Дата','date',today()]],v=>{const qty=num(v.qty),rate=v.currency==='UAH'?1:num(v.rate),cents=Math.round(qty*rate*100);if(!Number.isFinite(qty)||qty<0||!Number.isFinite(rate)||rate<=0||!Number.isSafeInteger(cents)||(v.action!=='savingRate'&&qty<=0))throw Error('Перевірте суму і курс');const bank=v.bank.trim();if(!bank)throw Error('Вкажіть місце зберігання');const existing=groups().find(x=>x.currency===v.currency&&x.bank===bank);if(v.action==='savingIn'&&qty>(existing?.qty||0)+1e-8)throw Error('Недостатньо заощаджень');if(v.action==='savingRate'&&!existing)throw Error('Немає таких заощаджень');ledger.addLinked({id:uid(),saving:true,kind:v.action,currency:v.currency,bank,qty:v.action==='savingRate'?0:qty,rate,cents:v.action==='savingRate'?0:cents,date:v.date,account:Number(v.account),name:'Заощадження: '+v.currency+' · '+bank});renderSavings();markers();});}
 function renderSavings(){const root=$('saving-list'),hist=$('saving-history');root.replaceChildren();hist.replaceChildren();const gs=groups();$('saving-total').textContent=fmt(gs.reduce((n,g)=>n+g.qty*g.rate,0))+' ₴';for(const g of gs){const c=create('article',undefined,'extra-item');c.append(create('h3',g.currency+' · '+g.bank),create('strong',fmt(g.qty)+' '+g.currency),create('p','Курс: '+fmt(g.rate)+' ₴ · '+fmt(g.qty*g.rate)+' ₴'));btn(c,'Операція / курс',()=>savingForm(g));root.append(c);}for(const t of sav().slice().reverse()){const c=create('article',undefined,'extra-item');c.append(create('p',`${t.date} · ${t.bank} · ${t.kind==='savingRate'?'Курс':t.kind==='savingIn'?'Зняття':t.kind==='savingInitial'?'Початкові':'Поповнення'} · ${fmt(t.qty)} ${t.currency} × ${fmt(t.rate)}`));btn(c,'Скасувати',()=>{if(sav().filter(x=>groupKey(x)===groupKey(t)).at(-1)!==t){alert('Спочатку скасуйте наступні операції цієї валюти та місця зберігання.');return;}if(confirm('Скасувати операцію?')){ledger.removeLinked(t.id);renderSavings();markers();}});hist.append(c);}}
 function events(date){const tasks=load('mii-oklad.tasks.v1',[]).filter(t=>t.date===date).map(t=>({label:(t.done?'✓ ':'☐ ')+(t.time?t.time+' · ':'')+t.title,page:'tasks'}));const orders=window.oblikPlanning?.orders().filter(o=>o.date===date)||[];tasks.push(...orders.map(o=>({label:'📦 Забрати '+o.name+' · '+o.amountText,order:o})));const req=requests.filter(r=>r.date===date||r.repair===date).map(r=>({label:'⚒ '+r.client+' · '+r.equipment,page:'requests'}));const savings=sav().filter(t=>t.date===date).map(t=>({label:'◇ '+t.name,page:'savings'}));const transfers=tx().filter(t=>t.date===date&&t.kind==='transfer');return {tasks,req,savings,transfers};}
 function markers(){document.querySelectorAll('#days button[data-day]').forEach(b=>{b.querySelectorAll('.unified-marker').forEach(e=>e.remove());const e=events(activeMonth+'-'+pad(Number(b.dataset.day)));for(const [list,symbol,color] of [[e.tasks,'✓','#60a5fa'],[e.req,'⚒','#d97706'],[e.savings,'◇','#a855f7'],[e.transfers,'⇄','#64748b']])if(list.length){const x=create('span',symbol+' '+list.length,'unified-marker');x.style.color=color;x.dataset.eventType=symbol==='✓'?'tasks':symbol==='⚒'?'requests':symbol==='◇'?'savings':'money';b.append(x);}});}
 window.addEventListener('unified-calendar',markers);window.addEventListener('unified-day',ev=>{const e=events(ev.detail);for(const [id,items] of [['day-task-list',e.tasks],['day-extra-list',e.req]]){const root=$(id);root.replaceChildren();for(const item of items)btn(root,item.label,()=>{dialog.close();if(item.order){window.oblikPlanning.openOrder(item.order);return;}go(item.page);if(item.page==='tasks'){$('task-date').value=ev.detail;$('task-date').dispatchEvent(new Event('change'));}});if(!items.length)root.textContent='Немає записів';root.previousElementSibling.textContent=(id==='day-task-list'?'Завдання':'Заявки')+' ('+items.length+')';}});
 $('request-add').onclick=()=>editRequest();window.addEventListener('calendar-new-request',e=>editRequest(undefined,e.detail));$('request-search').oninput=renderRequests;$('saving-add').onclick=()=>savingForm();renderRequests();renderSavings();markers();
 document.querySelector('[data-go="requests"]').addEventListener('click',renderRequests);document.querySelector('[data-go="savings"]').addEventListener('click',renderSavings);
} catch(e){console.error('Requests and savings',e);}

// Persisted application palette, independent of accounting data.
try {
 const selector=byId('app-theme'), mq=matchMedia('(prefers-color-scheme: dark)');
 const valid=['system','light','dark','ocean','emerald'];
 const apply=()=>{const mode=valid.includes(selector.value)?selector.value:'system';document.documentElement.dataset.theme=mode==='system'?(mq.matches?'dark':'light'):mode;localStorage.setItem('mii-oblik.theme',mode);};
 selector.value=localStorage.getItem('mii-oblik.theme')||'system';if(!valid.includes(selector.value))selector.value='system';selector.addEventListener('change',apply);mq.addEventListener?.('change',apply);apply();
 // Refresh selected-day agenda after money, task or request edits.
 window.addEventListener('unified-calendar',()=>{if(selectedDay!==null)ledger?.showDate(activeMonth+'-'+pad(selectedDay));});
 if(selectedDay!==null)selectAgenda(selectedDay);
} catch(e){console.error('Appearance',e);}

const reminderSetting=byId('reminder-days');reminderSetting.value=localStorage.getItem('mii-oblik.reminder-days')??'3';reminderSetting.onchange=()=>localStorage.setItem('mii-oblik.reminder-days',reminderSetting.value);

// Settings extension: stable numeric account IDs, preferences and exports.
try {
const $=id=>document.getElementById(id), root=$('settings-extra');
const mk=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const button=(parent,label,fn)=>{const b=mk('button',label);b.type='button';b.onclick=fn;parent.append(b);return b;};
const section=(title)=>{const d=mk('details');d.className='setting-group';d.append(mk('summary',title));root.append(d);return d;};
const field=(parent,label,type,value)=>{const l=mk('label',label),e=mk('input');e.type=type;e.value=value??'';l.append(e);parent.append(l);return e;};
const apply=()=>{savePrefs();location.reload();};
const ac=section('Управління рахунками');const ar=mk('div');ac.append(ar);
function drawAccounts(){ar.replaceChildren();prefs.accounts.forEach((a,i)=>{const r=mk('div');r.className='settings-account';const n=field(r,'Назва','text',a.name);n.maxLength=60;const h=field(r,'Приховати','checkbox','');h.checked=a.hidden;button(r,'Зберегти',()=>{const name=n.value.trim();if(!name||prefs.accounts.some((x,j)=>j!==i&&x.name.toLowerCase()===name.toLowerCase()))return alert('Вкажіть унікальну назву.');if(h.checked&&!prefs.accounts.some((x,j)=>j!==i&&!x.hidden))return alert('Залиште хоча б один видимий рахунок.');a.name=name;a.hidden=h.checked;apply();});ar.append(r);});}drawAccounts();const an=field(ac,'Новий рахунок','text','');button(ac,'Додати рахунок',()=>{const name=an.value.trim();if(!name||prefs.accounts.some(a=>a.name.toLowerCase()===name.toLowerCase()))return alert('Вкажіть унікальну назву.');prefs.accounts.push({name,hidden:false});apply();});ac.append(mk('p','Приховані рахунки залишаються в загальному балансі та історії.'));
for(const [key,title] of [['income','Категорії доходів'],['expense','Категорії витрат']]){const d=section(title);prefs[key].forEach((v,i)=>{const row=mk('div');const e=field(row,'Категорія','text',v);button(row,'Перейменувати',()=>{const n=e.value.trim();if(!n||prefs[key].some((x,j)=>j!==i&&x.toLowerCase()===n.toLowerCase()))return alert('Вкажіть унікальну назву.');prefs[key][i]=n;savePrefs();alert('Збережено. Старі операції зберігають попередню назву.');location.reload();});button(row,'Видалити',()=>{if(confirm('Прибрати категорію з довідника? Історія збережеться.')){prefs[key].splice(i,1);apply();}});d.append(row);});const e=field(d,'Нова категорія','text','');button(d,'Додати',()=>{const n=e.value.trim();if(!n||prefs[key].some(x=>x.toLowerCase()===n.toLowerCase()))return alert('Вкажіть унікальну назву.');prefs[key].push(n);apply();});}
const w=section('Робочий графік та коефіцієнти');const wc=workConfig();document.querySelector('.rules .multiplier.overtime').textContent='×'+wc.extra;document.querySelector('.rules .multiplier.weekend').textContent='×'+wc.weekend;const hours=field(w,'Годин на робочий день','number',wc.hours),ex=field(w,'Коефіцієнт перепрацювання','number',wc.extra),we=field(w,'Коефіцієнт вихідних','number',wc.weekend);hours.step=ex.step=we.step='0.25';const weekdays=['Нд','Пн','Вт','Ср','Чт','Пт','Сб'].map((n,i)=>{const e=field(w,n,'checkbox','');e.checked=wc.days.includes(i);return e;});w.append(mk('p','Графік застосовується до розрахунків усіх місяців. Зміна може змінити раніше нараховану зарплату.'));button(w,'Зберегти графік',()=>{const v={hours:Number(hours.value),extra:Number(ex.value),weekend:Number(we.value),days:weekdays.flatMap((e,i)=>e.checked?[i]:[])};if(!(v.hours>0&&v.hours<=24&&v.extra>0&&v.extra<=10&&v.weekend>0&&v.weekend<=10&&v.days.length))return alert('Перевірте графік і коефіцієнти.');if(confirm('Застосувати графік до всіх місяців?')){localStorage.setItem('mii-oblik.work',JSON.stringify(v));location.reload();}});
const cur=section('Валюти та курси');for(const [code,rate] of Object.entries(prefs.rates)){const e=field(cur,code+' · грн за одиницю','number',rate);e.step='any';e.disabled=code==='UAH';e.onchange=()=>{if(Number(e.value)>0){prefs.rates[code]=Number(e.value);savePrefs();}else e.value=prefs.rates[code];};}const code=field(cur,'Нова валюта (код ISO)','text',''),rate=field(cur,'Курс','number','');button(cur,'Додати валюту',()=>{const c=code.value.trim().toUpperCase(),r=Number(rate.value);if(!/^[A-Z]{3}$/.test(c)||!(r>0)||c in prefs.rates)return alert('Перевірте код і курс.');prefs.rates[c]=r;apply();});cur.append(mk('p','Курси вводяться вручну для нових операцій; історичні операції та поточні накопичення не змінюються. Для переоцінки накопичень використайте «Операція / курс».'));
const cal=section('Календар');for(const [k,n] of Object.entries({money:'Фінансові операції',tasks:'Завдання',requests:'Заявки',savings:'Заощадження',work:'Робочі позначки'})){const e=field(cal,n,'checkbox','');e.checked=prefs.calendar[k]!==false;e.onchange=()=>{prefs.calendar[k]=e.checked;savePrefs();setCalendar();};}function setCalendar(){for(const [k,v] of Object.entries(prefs.calendar))document.body.classList.toggle('hide-cal-'+k,!v);}setCalendar();
const fin=section('Фінансовий облік');const date=field(fin,'Показувати історію від дати','date',prefs.start);const dec=field(fin,'Знаків після коми (0 або 2)','number',prefs.decimals);const conf=field(fin,'Підтверджувати видалення фінансових операцій','checkbox','');conf.checked=prefs.confirmDelete;button(fin,'Зберегти',()=>{prefs.start=date.value;prefs.decimals=Number(dec.value)===0?0:2;prefs.confirmDelete=conf.checked;apply();});fin.append(mk('p','Дата фільтрує історію, але не видаляє операції та не змінює залишки.'));
const expt=section('Експорт CSV');const ta=mk('textarea');ta.rows=5;const csvCell=v=>'"'+String(v??'').replace(/^[\s]*[=+@-]/,m=>"'"+m).replace(/"/g,'""')+'"';function exportCsv(kind){const tx=ledger.transactions(),rs=JSON.parse(localStorage.getItem('mii-oklad.requests.v1')||'[]');let rows;if(kind==='finance')rows=[['Дата','Тип','Опис','Категорія','Рахунок','На рахунок','Сума грн'],...tx.map(t=>[t.date,t.kind,t.name,t.category,accountNames[t.account],accountNames[t.to],(t.cents/100).toFixed(2)])];else {const rr=rs.map(r=>{const paid=tx.filter(t=>t.kind==='income'&&t.requestId===r.id).reduce((n,t)=>n+t.cents,0);return [r.client,r.equipment,r.date,r.cents/100,paid/100,(r.status==='Виконано'?Math.max(0,r.cents-paid):0)/100,r.status];});rows=[['Контрагент','Обладнання','Дата','Сума','Оплачено','Борг','Стан'],...rr.filter(r=>kind!=='debt'||r[5]>0)];}ta.value='\uFEFF'+rows.map(r=>r.map(csvCell).join(';')).join('\r\n');const link=mk('a','Завантажити CSV');link.href=URL.createObjectURL(new Blob([ta.value],{type:'text/csv;charset=utf-8'}));link.download=kind+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);}button(expt,'Фінансові операції',()=>exportCsv('finance'));button(expt,'Заявки',()=>exportCsv('requests'));button(expt,'Боржники',()=>exportCsv('debt'));expt.append(ta);button(expt,'Виділити CSV для копіювання',()=>{ta.focus();ta.select();});expt.append(mk('p','Якщо Android не завантажує файл, скопіюйте текст CSV.'));
const rem=section('Нагадування про завдання');const select=mk('select');for(const [v,n] of [['off','Вимкнено'],['0','У день завдання'],['1','За день'],['3','За 3 дні']])select.append(new Option(n,v));select.value=prefs.taskReminder;select.onchange=()=>{prefs.taskReminder=select.value;savePrefs();};rem.append(select,mk('p','Діє при відкритій програмі.'));function taskReminder(){if(document.hidden||prefs.taskReminder==='off')return;const d=new Date(),today=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());d.setDate(d.getDate()+Number(prefs.taskReminder));const end=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());const ts=JSON.parse(localStorage.getItem('mii-oklad.tasks.v1')||'[]').filter(t=>!t.done&&!t.reminderAt&&t.date>=today&&t.date<=end);if(ts.length&&sessionStorage.getItem('task-reminded')!==today){sessionStorage.setItem('task-reminded',today);alert('Нагадування про завдання:\n'+ts.map(t=>t.date+' · '+t.title).join('\n'));}}setTimeout(taskReminder,1200);setInterval(taskReminder,60000);
const security=section('Захист програми');security.append(mk('p','PIN блокує інтерфейс, але не шифрує дані чи резервні копії. Біометрія недоступна.'));const pinKey='mii-oblik.pin';async function digest(v){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');}if(crypto?.subtle){const old=field(security,'Поточний PIN (якщо встановлено)','password',''),np=field(security,'Новий PIN (4–8 цифр; порожній — вимкнути)','password','');button(security,'Змінити PIN',async()=>{const stored=localStorage.getItem(pinKey);if(stored&&await digest(old.value)!==stored)return alert('Неправильний PIN.');if(np.value&&!/^\d{4,8}$/.test(np.value))return alert('Введіть 4–8 цифр.');if(np.value)localStorage.setItem(pinKey,await digest(np.value));else localStorage.removeItem(pinKey);old.value=np.value='';alert('Збережено.');});if(localStorage.getItem(pinKey)){const lock=mk('div');lock.id='pin-lock';lock.append(mk('h2','Мій облік'));const e=field(lock,'PIN-код','password','');e.inputMode='numeric';const unlock=async()=>{if(await digest(e.value)===localStorage.getItem(pinKey)){lock.remove();document.querySelectorAll('body > header,body > main,body > nav').forEach(x=>x.inert=false);}else{e.value='';alert('Неправильний PIN.');}};button(lock,'Розблокувати',unlock);e.onkeydown=ev=>{if(ev.key==='Enter')unlock();};document.querySelectorAll('body > header,body > main,body > nav').forEach(x=>x.inert=true);document.body.append(lock);}}else security.append(mk('p','PIN недоступний у цьому WebView.'));
const last=mk('p',prefs.lastBackup?'Остання копія: '+new Date(prefs.lastBackup).toLocaleString('uk-UA'):'Резервну копію ще не створено.');root.append(last);$('backup-export').addEventListener('click',()=>{last.textContent='Остання копія: '+new Date(prefs.lastBackup).toLocaleString('uk-UA');});
const about=section('Версія програми · 2.17 (веб)');about.append(mk('h3','Історія оновлень'));for(const [v,items] of [['2.17 · 21.12.2026',['Місячний робочий табель, час зміни, понаднормові й окремі позначки відсутності.']],['2.16.1 · 20.12.2026',['Виправлено прозорість вікон автомобіля у світлій темі.']],['2.16 · 20.12.2026',['Витрата пального від повного бака, статистика кілометражу, автоматичне заповнення калькулятора, сортування завдань і підзавдань, регулювання шрифту та інтервалів.']],['2.15 · 17.12.2026',['Графічні картки, статистика фінансів, авто та виплат за періодами; калькулятор пального і графік ресурсу ТО.']],['2.14 · 14.12.2026',['Планування бюджету, очікувана дата отримання замовлень, справи в календарі, контрастні списки вибору.']],['2.13 · 13.12.2026',['Створення завдань і заявок з календаря: кнопки під календарем та тривале натискання на дату.']],['2.12 · 13.12.2026',['Планове ТО переміщено вище витрат на авто на головному екрані.']],['2.9 · 13.12.2026',['Видимий список запчастин, ручне введення, вибір СТО з телефонної книги та номер телефону.']],['2.8 · 13.12.2026',['Вибір майстра / СТО з історії та придбаних запчастин у ремонті без повторного списання.']],['2.7 · 13.12.2026',['Автоматичний план ТО за регламентом та історією ремонтів, нагадування про заміни і перевірки.']],['2.6 · 13.12.2026',['Експериментальний імпорт PDF DOK.ua, приймання через меню Поділитися, перевірка суми і збереження неоплачених позицій.']],['2.5 · 13.12.2026',['Картка автомобіля з VIN, моделлю, роком, двигуном і потужністю; локальне збереження.']],['2.4 · 13.12.2026',['Прибрано поле доставки для нових покупок запчастин. Історичні витрати збережено.']],['2.3 · 13.12.2026',['Повна історія ремонтів і ТО, включно із запчастинами та діагностикою.']],['2.2 · 13.12.2026',['Імпорт посилань і скопійованого тексту DOK.ua, системне меню Поділитися, доставка та підтвердження списання.']],['2.1 · 13.12.2026',['Виправлено запуск головного меню та календаря, відновлено застосування теми.']],['2.0 · 13.12.2026',['Регламент ТО за вузлами автомобіля, редагування інтервалів, прострочені та найближчі ТО, графічна навігація і нова видима нумерація версій. Попередні записи історії наведено нижче.']],['2.1 · 12.12.2026',['Календар на головній, згортання бюджету та підзадач, час завдань і нагадування при відкритій програмі, редагування обладнання із заявки, спрощений довідник обладнання, вибір контактів у сумісному браузері.']],['2.0 · 11.12.2026',['Вебверсія PWA, хмарна синхронізація з перевіркою конфліктів, виправлення видалення заявок і обліку боргу.']],['1.20 · 11.12.2026',['Введення реального залишку та автоматичний розрахунок коригування.','Збереження коригувань окремо від доходів і витрат.','Редагування контрагентів і обладнання, об’єднання контрагентів.']],['1.19 · 11.12.2026',['Компактне нижнє меню та окрема прокручувана область.','Приховано дубльований підсумок бюджету.','Видима кнопка нового завдання, кнопка підзадачі та ширше поле дати.','Підказки наявного обладнання, пошук за частинами слів.','Очищення нульових значень при введенні чисел.','Історія оновлень у налаштуваннях.']],['1.18',['Розширені налаштування рахунків, категорій, графіка, валют, календаря та експорту.','PIN і налаштування нагадувань у відкритій програмі.']],['1.17',['Меню налаштувань, коригування залишків, резервні копії.']],['1.16',['Кольорові суми операцій, таблиця рахунків, робочі години.']],['1.15',['Таблиці банків, робочі години, підказки довідників.']],['1.14',['Теми оформлення, календар, поле несправності.']],['1.13',['Бюджет і календар окремими вкладками, контактні особи.']],['1.12',['Журнал заявок, довідники контрагентів та обладнання.']],['1.11',['Назва «Мій облік», заявки та заощадження.']]]){const entry=mk('details');entry.className='version-entry';entry.open=v.startsWith('2.1');entry.append(mk('summary',v));const ul=mk('ul');for(const item of items)ul.append(mk('li',item));entry.append(ul);about.append(entry);}about.append(mk('p','Телефонна книга доступна у сумісному браузері. Біометрія та фонові сповіщення не реалізовані.'));
} catch(e){console.error('Settings extension',e);}

// Numeric input behavior, including dynamically created dialogs.
{const isNumeric=e=>e instanceof HTMLInputElement&&(e.type==='number'||['decimal','numeric'].includes(e.inputMode))&&!['password','tel','date','month','time'].includes(e.type);const zero=/^[-+]?0+(?:[.,]0+)?$/;const previous=new WeakMap();document.addEventListener('focusin',ev=>{const e=ev.target;if(!isNumeric(e))return;previous.set(e,e.value);if(zero.test(e.value.trim()))e.value='';else try{e.select();}catch(_){}},true);document.addEventListener('input',ev=>{const e=ev.target;if(!isNumeric(e))return;if(/^0+\d/.test(e.value))e.value=e.value.replace(/^0+(?=\d)/,'');},true);document.addEventListener('focusout',ev=>{const e=ev.target;if(!isNumeric(e))return;if(!e.value.trim()&&zero.test((previous.get(e)||'').trim()))e.value=previous.get(e);previous.delete(e);},true);}

/* Compact home dashboard, read-only summaries from existing records. */
try {
 const root=document.getElementById('home-dashboard');
 const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
 const txt=id=>document.getElementById(id)?.textContent?.trim()||'—';
 const cash=c=>new Intl.NumberFormat('uk-UA',{style:'currency',currency:'UAH'}).format(c/100);
 function refreshHomeDashboard(){
  if(document.body.dataset.page!=='home')return;
  if(activeMonth!==currentMonthKey())setMonth(currentMonthKey());
  const month=currentMonthKey(), now=new Date(), date=month+'-'+pad(now.getDate());
  const tasks=read('mii-oklad.tasks.v1',[]), requests=read('mii-oklad.requests.v1',[]);
  const tx=ledger.transactions(), ops=tx.filter(t=>t.date?.startsWith(month));
  const monthlyTasks=tasks.filter(t=>t.date?.startsWith(month)), pending=tasks.filter(t=>!t.done&&t.date<=date);
  const completed=requests.filter(r=>r.status==='Виконано');
  const debt=completed.reduce((n,r)=>n+Math.max(0,r.cents-tx.filter(t=>t.kind==='income'&&t.requestId===r.id).reduce((v,t)=>v+t.cents,0)),0);
  const entries=[
   ['budget','Бюджет','Доходи: '+txt('home-income'),'Витрати: '+txt('home-expense'),...(window.oblikPlanning?[window.oblikPlanning.homeLine()]:[])],
   ['accounts','Рахунки','Залишок: '+txt('home-balance')],
   ['salary','Зарплата','Нараховано: '+txt('ledger-earned'),'Отримано: '+txt('ledger-paid'),'Залишилось: '+txt('ledger-due')],
   ['work','Робота','Відпрацьовано: '+(document.querySelector('#work-totals tr:nth-child(5) td:nth-child(2)')?.textContent||'—')+' год'],
   ['tasks','Завдання','За місяць: '+monthlyTasks.filter(t=>t.done).length+'/'+monthlyTasks.length,'Невиконані до сьогодні: '+pending.length],
   ['requests','Заявки','У роботі: '+requests.filter(r=>r.status!=='Виконано').length,'Борг: '+cash(debt)],
   ['savings','Накопичення','Усього: '+txt('saving-total')+' ₴'],
   ['history','Історія','Операцій за місяць: '+ops.length]
  ];
  const signature=JSON.stringify(entries);if(root.dataset.signature===signature)return;root.dataset.signature=signature;
  root.replaceChildren();
  for(const [page,title,...lines] of entries){const b=document.createElement('button');b.type='button';b.className='home-tile visual-home-tile';b.dataset.tile=page;const icon=document.createElement('span');icon.className='visual-tile-icon';icon.textContent=({budget:'▤',accounts:'▣',salary:'₴',work:'◷',tasks:'✓',requests:'⚙',savings:'◇',history:'☷'})[page];icon.setAttribute('aria-hidden','true');const h=document.createElement('strong');h.textContent=title+' ›';b.append(icon,h);for(const line of lines){const p=document.createElement('span');p.textContent=line;b.append(p);}b.onclick=()=>document.querySelector('.bottom-nav [data-go="'+page+'"]').click();root.append(b);}
 }
 refreshHomeDashboard();document.addEventListener('click',()=>setTimeout(refreshHomeDashboard,0));window.addEventListener('unified-calendar',refreshHomeDashboard);setInterval(refreshHomeDashboard,1000);
} catch(e){console.error('Home dashboard',e);}

try{document.getElementById('month-title').addEventListener('click',()=>{if(document.body.dataset.page==='home')document.querySelector('.bottom-nav [data-go="calendar"]').click();});}catch(e){console.error(e);}

/* Planned expenses are derived from unpaid orders, not duplicated in the ledger. */
try {
 const by=id=>document.getElementById(id), planKey='mii-oblik.planning.v1';
 const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
 const day=()=>{const d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());};
 const cash=c=>new Intl.NumberFormat('uk-UA',{style:'currency',currency:'UAH'}).format(c/100);
 const mk=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
 const button=(root,label,fn)=>{const b=mk('button',label);b.type='button';b.className='subtle';b.onclick=fn;root.append(b);return b;};
 const records=()=>read(planKey,[]);
 const tx=()=>ledger.transactions();
 const settled=p=>tx().some(t=>t.planId===p.id);
 function orders(){
  const rows=read('mii-oblik.car.v1',[]).filter(r=>['Потрібно купити','Замовлено, не оплачено'].includes(r.status)&&!tx().some(t=>t.carId===r.id));
  const map=new Map();
  for(const r of rows){const number=r.orderId||String(r.note||'').match(/Замовлення №([^\s]+)/)?.[1];const date=r.receiveDate||'';const id=number?'order:'+number+':'+date:'part:'+r.id;let p=map.get(id);if(!p){p={id,date,name:number?(r.seller||'DOK.ua')+' №'+number:r.work,cents:0,rows:[]};map.set(id,p);}p.rows.push(r);p.cents+=Math.round(Math.max(0,Number(r.amount)||0)*100);}
  return [...map.values()].map(p=>({...p,amountText:cash(p.cents)}));
 }
 function openOrder(p){window.dispatchEvent(new CustomEvent('car-expense-open',{detail:p.rows[0].id}));}
 function summary(month){const fixed=ledger.fixedPlans(month);const orderRows=orders().filter(o=>!o.date||o.date.slice(0,7)<=month);const plans=records().filter(p=>!settled(p)&&p.date.slice(0,7)<=month);const expenses=fixed.reduce((n,p)=>n+p.cents,0)+orderRows.reduce((n,p)=>n+p.cents,0)+plans.filter(p=>p.kind==='expense').reduce((n,p)=>n+p.cents,0);const income=plans.filter(p=>p.kind==='income').reduce((n,p)=>n+p.cents,0);return {fixed,orderRows,plans,expenses,income,balance:ledger.availableBalance()};}
 function changed(){render();window.dispatchEvent(new Event('unified-calendar'));}
 function save(list){localStorage.setItem(planKey,JSON.stringify(list));changed();}
 function edit(p){const d=mk('dialog'),f=mk('form');f.append(mk('h3',p?.id?'Редагувати план':'Нова планова операція'));const fields={};for(const [k,label,type,val] of [['kind','Тип','select',p?.kind||'expense'],['name','Назва','text',p?.name||''],['date','Дата','date',p?.date||day()],['amount','Сума, грн','number',p?p.cents/100:'']]){const l=mk('label',label),i=mk(type==='select'?'select':'input');if(type==='select'){i.add(new Option('Витрата','expense'));i.add(new Option('Надходження','income'));}else i.type=type;if(type==='number'){i.min='0.01';i.step='0.01';}i.value=val;i.required=true;l.append(i);f.append(l);fields[k]=i;}
 const ok=mk('button','Зберегти');ok.type='submit';f.append(ok);button(f,'Скасувати',()=>d.close());f.onsubmit=e=>{e.preventDefault();const cents=Math.round(Number(fields.amount.value)*100);if(!fields.name.value.trim()||!Number.isSafeInteger(cents)||cents<=0)return;save([...records().filter(x=>x.id!==p?.id),{id:p?.id||crypto.randomUUID(),kind:fields.kind.value,name:fields.name.value.trim(),date:fields.date.value,cents}]);d.close();};d.append(f);document.body.append(d);d.onclose=()=>d.remove();d.showModal();}
 function settle(p){if(settled(p))return;const d=mk('dialog'),f=mk('form');f.append(mk('h3',p.name+' · '+cash(p.cents)));const l=mk('label','Рахунок'),a=mk('select');for(const [id,name] of accountChoices())a.add(new Option(name,id));l.append(a);f.append(l);const dl=mk('label','Фактична дата'),date=mk('input');date.type='date';date.value=day();date.required=true;dl.append(date);f.append(dl);const ok=mk('button','Підтвердити операцію');ok.type='submit';f.append(ok);button(f,'Скасувати',()=>d.close());f.onsubmit=e=>{e.preventDefault();if(!settled(p)&&a.value!==''&&date.value){ledger.addLinked({id:'plan-'+p.id,planId:p.id,kind:p.kind,name:p.name,cents:p.cents,date:date.value,account:Number(a.value)});changed();}d.close();};d.append(f);document.body.append(d);d.onclose=()=>d.remove();d.showModal();}
 function render(){const root=by('planning-summary'),list=by('planning-list');if(!root||!list)return;const month=by('budget-month').value||day().slice(0,7),p=summary(month);const lines=[['Обов’язкові платежі за місяць',p.fixed.reduce((n,x)=>n+x.cents,0)],['Передзамовлення та запчастини',p.orderRows.reduce((n,x)=>n+x.cents,0)],['Інші заплановані витрати',p.plans.filter(x=>x.kind==='expense').reduce((n,x)=>n+x.cents,0)],['Очікувані надходження',p.income],['Усього майбутніх витрат',p.expenses],['Вільні кошти зараз',p.balance-p.expenses],['Прогноз залишку',p.balance+p.income-p.expenses]];const sig=JSON.stringify([month,lines,p.fixed,p.orderRows,p.plans]);if(root.dataset.signature===sig)return;root.dataset.signature=sig;root.replaceChildren();for(const [label,value] of lines){const line=mk('p'),strong=mk('strong',cash(value));line.className='planning-line';line.append(mk('span',label),strong);if(value<0)strong.style.color='var(--danger)';root.append(line);}list.replaceChildren();for(const x of p.fixed)button(list,x.due+' · '+x.name+' · '+cash(x.cents),()=>{by('budget-expenses').closest('details').open=true;by('budget-expenses').scrollIntoView({block:'start'});});for(const o of p.orderRows)button(list,(o.date||'Без дати')+' · '+o.name+' · '+o.amountText,()=>openOrder(o));for(const x of p.plans){const row=mk('div');row.className='planning-record';row.append(mk('strong',x.date+' · '+x.name+' · '+(x.kind==='income'?'+':'−')+cash(x.cents)));button(row,'Редагувати',()=>edit(x));button(row,'Підтвердити',()=>settle(x));button(row,'Видалити',()=>{if(confirm('Видалити план?'))save(records().filter(y=>y.id!==x.id));});list.append(row);}if(!list.children.length)list.append(mk('p','Запланованих операцій немає.'));}
 window.oblikPlanning={orders,openOrder,homeLine:()=> 'Вільно: '+cash(summary(day().slice(0,7)).balance-summary(day().slice(0,7)).expenses)};
 by('planning-add').onclick=()=>edit();window.addEventListener('oblik-trip-plan',e=>{const p=e.detail;if(p&&Number.isSafeInteger(p.cents)&&p.cents>0)edit({kind:'expense',name:p.name,cents:p.cents,date:day()})});by('budget-month').addEventListener('change',render);
 window.addEventListener('planned-change',()=>{render();window.dispatchEvent(new Event('unified-calendar'));});window.addEventListener('fixed-render',render);window.addEventListener('unified-calendar',render);setInterval(render,2000);changed();
} catch(e){console.error('Planning',e);}

try{mountFinance()}catch(e){console.error('Analytics',e)}

/* Display preferences are stored with existing portable preferences. */
try {
 const ids=['task-font-size','task-space','task-line'],keys=['font','space','line'],values=[20,3,1.15];
 const controls=ids.map(id=>document.getElementById(id));
 const clamp=(v,i)=>Number.isFinite(Number(v))&&v!==null?Math.min(Number(controls[i].max),Math.max(Number(controls[i].min),Number(v))):values[i];
 const applyTaskAppearance=()=>{const vals=controls.map(x=>Number(x.value));for(const [i,prop] of ['--task-font','--task-space','--task-line'].entries())document.documentElement.style.setProperty(prop,vals[i]+(i===2?'':'px'));['task-font-value','task-space-value','task-line-value'].forEach((id,i)=>document.getElementById(id).textContent=vals[i]+(i===2?'':' px'));prefs.taskAppearance=Object.fromEntries(keys.map((k,i)=>[k,vals[i]]));};
 controls.forEach((x,i)=>{x.value=clamp(prefs.taskAppearance?.[keys[i]],i);x.addEventListener('input',applyTaskAppearance);x.addEventListener('change',()=>{applyTaskAppearance();savePrefs()})});
 document.getElementById('task-appearance-reset').onclick=()=>{controls.forEach((x,i)=>x.value=values[i]);applyTaskAppearance();savePrefs()};
 applyTaskAppearance();
} catch(e){console.error('Task appearance',e);}
