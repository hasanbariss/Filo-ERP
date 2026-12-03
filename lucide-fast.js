// ============================================================
// Lucide ikon çizimini hızlandırır.
// lucide.createIcons() her çağrıda sayfadaki TÜM ikonları (zaten
// çizilmiş SVG'ler dahil) baştan oluşturuyor; bir ekran açılırken
// birkaç kez çağrıldığı için eski bilgisayarlarda belirgin takılma
// yapıyordu. Bu sarmalayıcı yalnızca yeni eklenen (<i data-lucide>)
// ya da ikon adı değiştirilmiş SVG'leri çizer. Sonuç aynıdır.
// ============================================================
(function () {
    'use strict';

    const lib = window.lucide;
    if (!lib || typeof lib.createIcons !== 'function' || lib.__bfFastIcons) return;

    const original = lib.createIcons.bind(lib);
    const PENDING_ATTR = 'data-lucide-pending';
    const RENDERED_ATTR = 'data-lucide-rendered';

    function isUpToDate(el) {
        const name = el.getAttribute('data-lucide');
        // Çizilen SVG'ye hangi adla çizildiği yazılır. Ad sonradan değiştirildiyse
        // (setAttribute('data-lucide', ...)) eşleşmez ve yeniden çizilir.
        return !!name && el instanceof SVGElement && el.getAttribute(RENDERED_ATTR) === name;
    }

    function finishPending() {
        document.querySelectorAll(`[${PENDING_ATTR}]`).forEach(el => {
            if (el instanceof SVGElement) el.setAttribute(RENDERED_ATTR, el.getAttribute(PENDING_ATTR));
            el.removeAttribute(PENDING_ATTR);
        });
    }

    lib.createIcons = function (options) {
        // Özel ikon seti / öznitelik adıyla yapılan çağrılara dokunma.
        if (options && (options.icons || options.nameAttr)) return original(options);
        try {
            const stale = [];
            document.querySelectorAll('[data-lucide]').forEach(el => {
                if (!isUpToDate(el)) stale.push(el);
            });
            if (!stale.length) return undefined;
            stale.forEach(el => el.setAttribute(PENDING_ATTR, el.getAttribute('data-lucide')));
            const result = original({ ...(options || {}), nameAttr: PENDING_ATTR });
            finishPending();
            return result;
        } catch (error) {
            document.querySelectorAll(`[${PENDING_ATTR}]`).forEach(el => el.removeAttribute(PENDING_ATTR));
            return original(options);
        }
    };
    lib.__bfFastIcons = true;
}());
