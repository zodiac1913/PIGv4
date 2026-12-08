// PIG service worker: caches the app shell only. Audio and per-user data are never cached.
// Bump these to drop every cached file on the next visit.
const CACHE_VERSION = 'pig-shell-v3';
const SHELL_CACHE = 'pig-shell-v3';
const PAGE_CACHE = 'pig-pages-v3';

const PRECACHE_URLS = [
    '/offline.html',
    '/manifest.webmanifest',
    '/css/site.css',
    '/css/catsStrap.css',
    '/lib/bootstrap/dist/css/bootstrap.min.css',
    '/lib/bootstrap/dist/js/bootstrap.bundle.min.js',
    '/js/site.js',
    '/js/songdetail.js',
    '/js/player.js',
    '/js/savedmusic.js',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/icons/icon-maskable-512.png',
    '/icons/apple-touch-icon.png',
    '/pics/pig.png',
    '/pics/pigIconsnout.png',
    '/pics/PIG.ico'
];

const IGNORED_PREFIXES = ['/Player/Stream', '/Player/StreamUrl', '/Songs/Download', '/api/'];
const STATIC_PREFIXES = ['/css/', '/js/', '/lib/', '/icons/', '/pics/'];

self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(SHELL_CACHE)
            .then(function (cache) {
                return cache.addAll(PRECACHE_URLS.map(function (u) { return new Request(u, { cache: 'reload' }); }));
            })
            .then(function () { return self.skipWaiting(); })
    );
});

self.addEventListener('activate', function (event) {
    event.waitUntil(
        caches.keys()
            .then(function (keys) {
                return Promise.all(keys
                    .filter(function (k) { return k !== SHELL_CACHE && k !== PAGE_CACHE; })
                    .map(function (k) { return caches.delete(k); }));
            })
            .then(function () { return self.clients.claim(); })
    );
});

function isStatic(path) {
    return path === '/manifest.webmanifest' || STATIC_PREFIXES.some(function (p) { return path.startsWith(p); });
}

// Files with ?v=<hash> (asp-append-version) never change, so they are served from cache by their FULL url.
// A new deploy gives a new hash, which is a cache miss, so the new file is fetched right away.
function isVersioned(url) {
    return url.searchParams.has('v');
}
function putStatic(cache, request, response) {
    if (!response.ok || response.redirected || response.type !== 'basic') return;
    var url = new URL(request.url);
    // Keep one copy per file: drop older versions of the same path
    cache.keys().then(function (keys) {
        keys.forEach(function (k) {
            var ku = new URL(k.url);
            if (ku.pathname === url.pathname && ku.search !== url.search) cache.delete(k);
        });
    });
    cache.put(request, response.clone());
}
function cacheFirstVersioned(request) {
    return caches.open(SHELL_CACHE).then(function (cache) {
        return cache.match(request).then(function (cached) {
            if (cached) return cached;
            return fetch(request).then(function (response) {
                putStatic(cache, request, response);
                return response;
            });
        });
    });
}
// Unversioned static files (sml modules, icons, precache list): network first so updates show
// immediately, cache only when offline.
function networkFirstStatic(request) {
    return caches.open(SHELL_CACHE).then(function (cache) {
        return fetch(request).then(function (response) {
            putStatic(cache, request, response);
            return response;
        }).catch(function () {
            return cache.match(request).then(function (cached) {
                return cached || cache.match(request, { ignoreSearch: true }).then(function (any) {
                    return any || Response.error();
                });
            });
        });
    });
}
function networkFirst(request, isNavigation) {
    return fetch(request).then(function (response) {
        var type = response.headers.get('content-type') || '';
        var path = new URL(request.url).pathname;
        if (response.ok && !response.redirected
            && (type.startsWith('text/html') || type.startsWith('application/json'))
            && !path.startsWith('/Account/Login')) {
            var copy = response.clone();
            caches.open(PAGE_CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
    }).catch(function () {
        return caches.open(PAGE_CACHE).then(function (cache) {
            return cache.match(request).then(function (cached) {
                if (cached) return cached;
                if (isNavigation) return caches.match('/offline.html');
                return Response.error();
            });
        });
    });
}

self.addEventListener('fetch', function (event) {
    var request = event.request;
    var url = new URL(request.url);

    // (a) never touch audio, ranges, writes or cross-origin requests
    if (request.method !== 'GET'
        || url.origin !== self.location.origin
        || request.headers.has('range')
        || request.destination === 'audio'
        || request.destination === 'video'
        || IGNORED_PREFIXES.some(function (p) { return url.pathname.startsWith(p); })) {
        return;
    }

    // (d) drop cached per-user pages on logout, then pass through
    if (url.pathname.startsWith('/Account/Logout')) {
        event.waitUntil(caches.delete(PAGE_CACHE));
        return;
    }

    // (b) static shell assets
    if (isStatic(url.pathname)) {
        event.respondWith(isVersioned(url) ? cacheFirstVersioned(request) : networkFirstStatic(request));
        return;
    }

    // (c) pages and data
    event.respondWith(networkFirst(request, request.mode === 'navigate'));
});
