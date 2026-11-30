// An offline copy of the app shell only. Workspace and calendar data never enter this cache.
const cacheName = 'cadence-shell-v1.9.0';
const files = ['index.html','manifest.webmanifest','favicon.svg','cadence-192.png','cadence-512.png',
  'app.js','appearance.css','boards.css','checklist.css','checklist.js','colors.css','colors.js','dates.js',
  'focus.css','focus.js','focus-entry.js','focus-files.js','focus-imports.css','focus-imports.js','focus-model.js',
  'focus-plan.css','focus-plan.js','focus-reports.css','focus-reports.js','focus-sync.js','focus-reminders.js','i18n.js',
  'life-model.js','life.js','life.css','language.css','layout.js','map-preview.js','score-preview.js','drag-scroll.js','snapshots.js','store.js','styles.css',
  'workspace-transfer.js','transfer-dialog.js','transfer.css'];
const urls = new Set(files.map(name=>new URL(name,self.registration.scope).href));
self.addEventListener('install', e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(files))));
self.addEventListener('activate', e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('cadence-shell-') && key!==cacheName)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);const scope=self.registration.scope;
  const home=e.request.mode==='navigate' && (u.origin+u.pathname===scope || u.origin+u.pathname===scope+'index.html');
  if(!home&&!urls.has(u.href))return;
  // Prefer the network so deploying a fixed module is immediately visible. Cache only public static assets.
  e.respondWith((async()=>{const key=home?scope+'index.html':u.href;const cache=await caches.open(cacheName);
    try{const response=await fetch(e.request);if(response.ok&&response.type==='basic'){try{await cache.put(key,response.clone());}catch{}return response;}
      if(response.status<500)return response;
      return await cache.match(key)??response;
    }catch{const cached=await cache.match(key);return cached??Response.error();}
  })());
});

