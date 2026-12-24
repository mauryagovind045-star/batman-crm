/* The Cave without a server: this worker answers the same requests the Mac's
   server does, but keeps everything in this browser's own storage. */
const SHELL = 'cave-shell-1', PAGES = ['./', 'style.css', 'app.js', 'icon.svg', 'icon.png', 'manifest.json'];
const INLINE = /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/;
self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(PAGES.map(p => new Request(p, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('cave-shell-') && k !== SHELL) await caches.delete(k); await self.clients.claim(); })()));

let opened;
const open = () => opened ||= new Promise((ok, no) => {
  const r = indexedDB.open('the-cave', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('files'); };
  r.onsuccess = () => { r.result.onclose = () => opened = null; ok(r.result); }; r.onerror = () => { opened = null; no(r.error); };
});
/* One transaction per call; resolves only once the browser has really stored it */
async function tx(store, mode, run) {
  const db = await open();
  return new Promise((ok, no) => { const t = db.transaction(store, mode); let out; run(t.objectStore(store), v => out = v); t.oncomplete = () => ok(out); t.onabort = t.onerror = () => no(t.error); });
}
const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json' } });
const load = () => tx('kv', 'readonly', (s, set) => { s.get('state').onsuccess = e => set(e.target.result || { rev: 0, data: null }); });

async function answer(req, path) {
  const id = path.match(/^api\/files\/([0-9a-f]{32})$/)?.[1];
  if (path === 'api/state' && req.method === 'GET') return json(await load());
  if (path === 'api/rev') return json({ rev: (await load()).rev });
  if (path === 'api/state' && req.method === 'PUT') {
    const { rev, data } = await req.json(); if (!data || typeof data !== 'object') return json({ error: 'Bad data' }, 400);
    const now = await tx('kv', 'readwrite', (s, set) => { s.get('state').onsuccess = e => { const r = e.target.result?.rev || 0; if (r !== rev) return set({ clash: r }); s.put({ rev: r + 1, data }, 'state'); set({ rev: r + 1 }); }; });
    return now.clash != null ? json({ error: 'Changed elsewhere', rev: now.clash }, 409) : json(now);
  }
  if (path === 'api/files' && req.method === 'GET') return json(await tx('files', 'readonly', (s, set) => { s.getAllKeys().onsuccess = e => set(e.target.result); }));
  if ((path === 'api/files' && req.method === 'POST') || (id && req.method === 'PUT')) {
    const fid = id || [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''), buf = await req.arrayBuffer();
    await tx('files', 'readwrite', s => s.put(buf, fid)); return json({ id: fid, size: buf.byteLength });
  }
  if (id && req.method === 'DELETE') { await tx('files', 'readwrite', s => s.delete(id)); return json({ ok: true }); }
  return json({ error: 'Not found' }, 404);
}
const KIND = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf' };
async function file(path) {
  const m = path.match(/^files\/([0-9a-f]{32})\/(.+)$/), buf = m && await tx('files', 'readonly', (s, set) => { s.get(m[1]).onsuccess = e => set(e.target.result); });
  if (!buf) return new Response('Not found', { status: 404 });
  const type = KIND[m[2].split('.').pop().toLowerCase()] || '', ok = INLINE.test(type);
  return new Response(buf, { headers: { 'Content-Type': ok ? type : 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `${ok ? 'inline' : 'attachment'}; filename*=UTF-8''${m[2]}` } });
}
/* App files: the newest copy when online, the stored copy when not */
async function shell(req, path) {
  const cache = await caches.open(SHELL), key = path || './', old = () => cache.match(key);
  const net = fetch(key, { cache: 'no-cache' }).then(r => { if (r.ok) cache.put(key, r.clone()); return r; });
  const slow = new Promise(r => setTimeout(r, 3500)).then(old).then(r => r || net);
  return Promise.race([net, slow]).then(r => r.ok ? r : old().then(o => o || r)).catch(async () => await old() || Response.error());
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), base = new URL(self.registration.scope).pathname;
  if (u.origin !== location.origin || !u.pathname.startsWith(base)) return;
  const path = u.pathname.slice(base.length);
  if (path.startsWith('api/')) e.respondWith(answer(e.request, path).catch(x => json({ error: x?.name === 'QuotaExceededError' ? 'This phone is out of space for The Cave.' : 'This browser couldn’t store that.' }, 500)));
  else if (path.startsWith('files/')) e.respondWith(file(path).catch(() => new Response('Not found', { status: 404 })));
  else if (e.request.method === 'GET' && (PAGES.includes(path) || path === '')) e.respondWith(shell(e.request, path));
});
