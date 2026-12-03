// ============================================================
// Excel kütüphaneleri (SheetJS ~900KB, ExcelJS ~1MB) artık sayfa
// açılışında değil, yalnızca bir Excel işlemi (yükleme / indirme)
// başlatıldığında indirilir. Aynı sürümler, aynı CDN adresleri.
//   await window.ensureXLSX();     -> window.XLSX hazır
//   await window.ensureExcelJS();  -> window.ExcelJS hazır
// Yükleme başarısız olursa hata fırlatmaz; çağıran kod eskisi gibi
// "kütüphane yüklenemedi" uyarısını kendisi gösterir.
// ============================================================
(function () {
    'use strict';

    const LIBS = {
        XLSX: 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
        ExcelJS: 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js'
    };
    const pending = {};

    function loadScript(url) {
        return new Promise(resolve => {
            const existing = document.querySelector(`script[data-excel-lib="${url}"]`);
            const script = existing || document.createElement('script');
            const done = () => resolve();
            script.addEventListener('load', done, { once: true });
            script.addEventListener('error', () => {
                console.error('[Excel] Kütüphane yüklenemedi:', url);
                script.remove();
                resolve();
            }, { once: true });
            if (!existing) {
                script.src = url;
                script.async = true;
                script.dataset.excelLib = url;
                document.head.appendChild(script);
            }
        });
    }

    function ensure(globalName) {
        if (window[globalName]) return Promise.resolve(window[globalName]);
        if (!pending[globalName]) {
            pending[globalName] = loadScript(LIBS[globalName]).then(() => {
                // Başarısız olduysa bir sonraki denemede tekrar indirmeyi dene
                if (!window[globalName]) delete pending[globalName];
                return window[globalName];
            });
        }
        return pending[globalName];
    }

    window.ensureXLSX = () => ensure('XLSX');
    window.ensureExcelJS = () => ensure('ExcelJS');
}());
