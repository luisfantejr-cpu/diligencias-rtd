const V='rtd-v8';
const SHELL=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png','./config.js','./nuvem.js',
 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css','https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>Promise.allSettled(SHELL.map(u=>c.add(u)))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);if(e.request.method!=='GET')return;
 // APIs de rota/endereço e mapas: sempre rede
// servidor (Supabase): nunca guardar em cache
 if(/supabase\.(co|in)$/.test(u.host)||/^\/(rest|auth|storage|realtime|functions)\/v1\//.test(u.pathname))return;
 if(/router\.project-osrm\.org|nominatim\.openstreetmap\.org|tile\.openstreetmap\.org/.test(u.host))return;
 // app: rede primeiro (pega atualizações), cache se offline
 e.respondWith(fetch(e.request).then(r=>{if(r.ok||r.type==='opaque'){const cp=r.clone();caches.open(V).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.match(e.request).then(m=>m||caches.match('./index.html'))));
});
