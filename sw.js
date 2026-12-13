/* GCAI Academy Engine — service worker.
   Install is fail-closed: if any asset of the approved content cannot be cached,
   the install fails and the previous version keeps serving.
   v1 never deletes another cache (old-cache retirement is deliberately not part
   of this phase), so a bad update can never take the working copy away. */
'use strict';

var CACHE = 'gcai-engine-v1.0.0';
var PRECACHE = ["index.html", "app.css", "app.js", "content.json", "sw.js", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png", "img/cut-app1-bot.webp", "img/cut-app1-top.webp", "img/cut-app2-bot.webp", "img/cut-app2-top.webp", "img/cut-l1-bot.webp", "img/cut-l1-top.webp", "img/cut-l2-bot.webp", "img/cut-l2-top.webp", "img/cut-l3-bot.webp", "img/cut-l3-top.webp", "img/cut-l4-bot.webp", "img/cut-l4-top.webp", "img/cut-l5-bot.webp", "img/cut-l5-top.webp", "img/p01.webp", "img/p02.webp", "img/p03.webp", "img/p04.webp", "img/p05.webp", "img/p06.webp", "img/p07.webp", "img/p08.webp", "img/p09.webp", "img/p10.webp", "img/p11.webp", "img/p12.webp", "img/p13.webp", "img/p14.webp", "img/p15.webp", "img/p16.webp", "img/p17.webp", "img/p18.webp", "img/p19.webp", "img/p20.webp", "img/p21.webp", "img/p22.webp", "img/p23.webp", "img/p24.webp", "img/p25.webp", "img/p26.webp", "img/p27.webp", "img/p28.webp", "img/p29.webp", "img/p30.webp", "img/p31.webp", "img/p32.webp", "img/p33.webp", "img/p34.webp", "img/p35.webp", "img/p36.webp", "img/p37.webp", "img/p38.webp", "img/p39.webp", "img/p40.webp", "img/p41.webp", "img/p42.webp", "img/p43.webp", "img/q-l1-1-a.webp", "img/q-l1-1-xa.webp", "img/q-l1-2-a.webp", "img/q-l1-2-xa.webp", "img/q-l1-3-a.webp", "img/q-l1-3-xa.webp", "img/q-l2-1-a.webp", "img/q-l2-1-xa.webp", "img/q-l2-2-a.webp", "img/q-l2-2-xa.webp", "img/q-l2-3-a.webp", "img/q-l2-3-xa.webp", "img/q-l3-1-a.webp", "img/q-l3-1-xa.webp", "img/q-l3-2-a.webp", "img/q-l3-2-xa.webp", "img/q-l3-3-a.webp", "img/q-l3-3-xa.webp", "img/q-l4-1-a.webp", "img/q-l4-1-xa.webp", "img/q-l4-2-a.webp", "img/q-l4-2-xa.webp", "img/q-l4-3-a.webp", "img/q-l4-3-xa.webp", "img/q-l5-1-a.webp", "img/q-l5-1-xa.webp", "img/q-l5-2-a.webp", "img/q-l5-2-xa.webp", "img/q-l5-3-a.webp", "img/q-l5-3-xa.webp"];

self.addEventListener('install', function (e) {
  e.waitUntil((async function () {
    var list = PRECACHE;
    if (!Array.isArray(list) || !list.length) throw new Error('precache list empty');
    var cache = await caches.open(CACHE);
    for (var i = 0; i < list.length; i++) {
      var url = list[i];
      var r = await fetch(url, { cache: 'reload' });
      if (!r || !r.ok) throw new Error('asset failed: ' + url);
      await cache.put(url, r.clone());
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (e) {
  e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith((async function () {
    var cache = await caches.open(CACHE);
    var hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      var net = await fetch(req);
      if (net && net.ok) cache.put(req, net.clone());
      return net;
    } catch (err) {
      if (req.mode === 'navigate') {
        var idx = await cache.match('index.html');
        if (idx) return idx;
      }
      return new Response('offline', { status: 503, headers: { 'content-type': 'text/plain' } });
    }
  })());
});
