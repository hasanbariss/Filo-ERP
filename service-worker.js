// ============================================================
// SERVICE-WORKER.JS
// PWA offline destek + statik asset caching
// ============================================================

var CACHE_NAME = 'filo-erp-v1.0.137';

var STATIC_ASSETS = [
    '/filoyonetim.html',
    '/style.css',
    '/design-system.css?v=2.0.17',
    '/fleet-bulk-edit.css?v=1.0.1',
    '/config.js',
    '/supabase-paging.js?v=1.0.1',
    '/sidebar-flyout.js?v=1.0.2',
    '/bf-layout.js?v=1.0.0',
    '/puantaj-silme.js?v=1.0.1',
    '/sidebar-flyout.css?v=1.0.3',
    '/keyboard-shortcuts.js?v=1.0.1',
    '/lucide-subset.js?v=1.0.1',
    '/lucide-fast.js?v=1.0.0',
    '/excel-loader.js?v=1.0.0',
    '/lib-loader.js?v=1.0.0',
    '/company-branding.js?v=2.0.5',
    '/plate-utils.js',
    '/puantaj-import-shared.js',
    '/arac-atama.js?v=1.0.1',
    '/personel-kart.js?v=1.0.0',
    '/cari-kart.js?v=1.0.3',
    '/cari-merkezi.js?v=1.0.2',
    '/cari-merkezi.css?v=1.0.1',
    '/hakedis-calculations.js?v=1.0.1',
    '/teklif-management.js',
    '/fuel-analytics.js?v=2.0.4',
    '/data-services.js?v=2.0.45',
    '/ui-manager.js?v=2.0.31',
    '/theme-modes.js?v=1.0.1',
    '/bf-empty-states.js?v=1.0.0',
    '/bf-accents.js?v=1.0.1',
    '/bf-menus.js?v=1.0.0',
    '/fuel-analytics-ui.js?v=2.0.10',
    '/fleet-bulk-edit.js?v=1.0.2',
    '/fleet-scope.js?v=1.0.2',
    '/maintenance-workspace.js?v=1.0.0',
    '/maintenance-tracking.js?v=1.0.0',
    '/maintenance-planner.js?v=1.0.0',
    '/app-fixes.js?v=2.0.6',
    '/ios-mobile.js?v=2.0.3',
    '/bf-mobile-app.js?v=1.2.0',
    '/dashboard-funcs.js?v=2.0.16',
    '/cache-manager.js',
    '/toast-manager.js?v=3.1.0',
    '/vehicle-deletion.js?v=1.0.0',
    '/feedback-ui.css?v=1.0.0',
    '/interface-polish.css?v=1.1.1',
    '/hakedis-panel.css?v=2.0.5',
    '/dagitim-analizi.css?v=4.7.0',
    '/genesis-theme.css?v=1.0.1',
    '/bf-type-scale.css?v=1.0.0',
    '/bf-dark-fix.css?v=1.0.0',
    '/tailwind.css?v=1.0.5',
    '/bf-unified.css?v=1.2.2',
    '/bf-fuel.css?v=1.0.0',
    '/bf-factory.css?v=1.0.0',
    '/interface-polish.js?v=2.0.1',
    '/taseron-kazanc.js?v=1.0.0',
    '/dagitim-analizi.js?v=4.4.0',
    '/dagitim-analizi-ui.js?v=4.6.0',
    '/dagitim-fatura.js?v=1.3.0',
    '/dagitim-karlilik.js?v=1.3.0',
    '/dagitim-karlilik-rapor.js?v=1.0.0',
    '/taseron-kazanc.css?v=1.0.1',
    '/fiyat-analizi.js?v=1.0.0',
    '/fiyat-analizi.css?v=1.0.0',
    '/fuel-report.js?v=2.0.0',
    '/fuel-report.css?v=2.0.0',
    '/bf-focus.css?v=1.0.5',
    '/bf-compact.css?v=1.0.0',
    '/puantaj-silme.css?v=1.0.0',
    '/bf-search.css?v=1.0.0',
    '/bf-search.js?v=1.0.0',
    '/bf-skeleton.js?v=1.0.0',
    '/bf-alerts.js?v=1.0.0',
    '/manifest.json',
    '/icons/icon-transparent-192.png?v=2',
    '/icons/icon-transparent-512.png?v=2',
    '/icons/baris-flow-logo-transparent.png?v=2'
];

// --- Install: Statik dosyaları cache'le ---
self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME).then(function (cache) {
            console.log('[SW] Statik dosyalar cache\'leniyor...');
            // addAll yerine tek tek ekle, bir dosya hata verse tümü başarısız olmasın
            return Promise.allSettled(
                STATIC_ASSETS.map(function (url) {
                    return cache.add(url).catch(function (err) {
                        console.warn('[SW] Cache eklenemedi:', url, err);
                    });
                })
            );
        })
    );
    self.skipWaiting();
});

// --- Activate: Eski cache'leri temizle ---
self.addEventListener('activate', function (event) {
    event.waitUntil(
        caches.keys().then(function (cacheNames) {
            return Promise.all(
                cacheNames
                    .filter(function (name) { return name !== CACHE_NAME; })
                    .map(function (name) {
                        console.log('[SW] Eski cache siliniyor:', name);
                        return caches.delete(name);
                    })
            );
        })
    );
    self.clients.claim();
});

// --- Fetch: Strateji belirle ---
self.addEventListener('fetch', function (event) {
    var url;
    try { url = new URL(event.request.url); } catch (e) { return; }

    // POST / non-GET istekler → her zaman network
    if (event.request.method !== 'GET') return;

    // Supabase API → Doğrudan Network (Asla cache'lenmez, canlı data şart)
    if (url.hostname.includes('supabase.co')) {
        event.respondWith(fetch(event.request));
        return;
    }

    // Runtime config ve diğer sunucu fonksiyonları hiçbir zaman cache'lenmez.
    if (url.pathname.startsWith('/api/')) {
        event.respondWith(fetch(event.request, { cache: 'no-store' }));
        return;
    }

    // CDN kaynakları (jsdelivr, unpkg vb.) → Network First
    if (url.hostname.includes('jsdelivr') || url.hostname.includes('unpkg') ||
        url.hostname.includes('cdn') || url.hostname.includes('sentry')) {
        event.respondWith(
            fetch(event.request).catch(function () {
                return caches.match(event.request);
            })
        );
        return;
    }

    // Kendi statik dosyaları → Network First, hiç yoksa Cache
    event.respondWith(
        fetch(event.request)
            .then(function (response) {
                if (response && response.status === 200) {
                    var cloned = response.clone();
                    caches.open(CACHE_NAME).then(function (cache) {
                        cache.put(event.request, cloned);
                    });
                }
                return response;
            })
            .catch(function () {
                return caches.match(event.request);
            })
    );
});
