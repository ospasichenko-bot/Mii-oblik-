const CACHE='oblik-pwa-250';
const ASSETS=['./','./index.html','./style.css?v=250','./app.js?v=250','./sync.js?v=245','./timesheet.mjs?v=250','./insights.mjs?v=248','./payroll.mjs?v=18','./budget.mjs?v=18','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(ASSETS.map(url=>new Request(url,{cache:'reload'})));await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('oblik-pwa-')&&k!==CACHE)await caches.delete(k);await self.clients.claim();})()));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;if(e.request.mode==='navigate'){e.respondWith((async()=>{try{const r=await fetch(e.request,{cache:'no-cache'});if(r.ok){const c=await caches.open(CACHE);await c.put('./index.html',r.clone());}return r;}catch{return (await caches.match('./index.html'))||(await caches.match('./'))||Response.error();}})());return;}e.respondWith((async()=>{try{return await fetch(e.request);}catch{return (await caches.match(e.request))||Response.error();}})());});

self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url),target=new URL('./share-target',self.registration.scope);
 if(e.request.method!=='POST'||u.href!==target.href)return;
 e.respondWith((async()=>{
 const dest=new URL('./index.html',self.registration.scope);
 try{
 const f=await e.request.formData(),pdf=f.get('pdf');
 if(pdf instanceof Blob&&pdf.size>0){
 if(pdf.size>15*1024*1024)return new Response('PDF перевищує 15 МБ',{status:413});
 const id=crypto.randomUUID(),path=new URL('./share-inbox/'+id,self.registration.scope);
 const cache=await caches.open('oblik-share-inbox');
 await cache.put(path.href,new Response(pdf,{headers:{'Content-Type':'application/pdf'}}));
 dest.searchParams.set('pdfshare',id);
 }else for(const k of ['title','text','url'])if(typeof f.get(k)==='string')dest.searchParams.set(k,f.get(k));
 return Response.redirect(dest.href,303);
 }catch{return new Response('Не вдалося прийняти файл. Скористайтеся імпортом у програмі.',{status:400})}
 })());
});
