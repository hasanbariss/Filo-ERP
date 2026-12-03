// ============================================================
// PDF (jsPDF + AutoTable) ve harita (Leaflet) kütüphaneleri artık sayfa
// açılışında değil, ilk kullanıldıkları anda indirilir. Aynı sürümler,
// aynı CDN adresleri.
//   await window.ensureJsPDF();    -> window.jspdf (+ autoTable) hazır
//   await window.ensureLeaflet();  -> window.L hazır
// Yükleme başarısız olursa hata fırlatmaz; çağıran kod eskisi gibi
// "kütüphane yüklenemedi" uyarısını kendisi gösterir.
// ============================================================
(function () {
    'use strict';

    var URLS = {
        jspdf: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
        autotable: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.28/jspdf.plugin.autotable.min.js',
        leafletJs: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
        leafletCss: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
    };
    var pending = {};

    function loadScript(url) {
        if (pending[url]) return pending[url];
        pending[url] = new Promise(function (resolve) {
            var script = document.createElement('script');
            script.src = url;
            script.async = false;
            script.addEventListener('load', function () { resolve(true); }, { once: true });
            script.addEventListener('error', function () {
                console.error('[Lib] Kütüphane yüklenemedi:', url);
                script.remove();
                delete pending[url];
                resolve(false);
            }, { once: true });
            document.head.appendChild(script);
        });
        return pending[url];
    }

    function loadCss(url) {
        if (document.querySelector('link[href="' + url + '"]')) return;
        var link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = url;
        document.head.appendChild(link);
    }

    window.ensureJsPDF = async function () {
        if (!window.jspdf) await loadScript(URLS.jspdf);
        if (window.jspdf && window.jspdf.jsPDF && typeof window.jspdf.jsPDF.API.autoTable !== 'function') {
            await loadScript(URLS.autotable);
        }
        return window.jspdf;
    };

    window.ensureLeaflet = async function () {
        loadCss(URLS.leafletCss);
        if (!window.L) await loadScript(URLS.leafletJs);
        return window.L;
    };
})();
