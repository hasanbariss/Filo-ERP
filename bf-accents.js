// Baris.Flow — Buton renkleri (yalnızca görünüm)
// Ana buton turuncu kalır. Diğer butonlara, yazısına veya ipucuna göre bir
// renk tonu verilir (data-bf-tone): ödeme yeşil, silme kırmızı, Excel teal,
// bakım amber, poliçe mor, rapor camgöbeği… Davranış değişmez.
(function () {
    'use strict';

    var RULES = [
        [/\b(sil|kaldır|delete)\b|cariyi sil|kaydı sil/i, 'red'],
        [/pdf/i, 'red'],
        [/whatsapp/i, 'green'],
        [/ödeme|öde\b|tahsil|ödendi/i, 'green'],
        [/excel|xlsx|içe aktar|aktarım|ekstre/i, 'teal'],
        [/bakım|parça|servis|onarım/i, 'amber'],
        [/poliçe|sigorta|kasko|muayene/i, 'violet'],
        [/rapor|analiz|detay|incele/i, 'cyan'],
        [/sürücü|şoför|ata\b|atama|eşleştir/i, 'blue'],
        [/fatura/i, 'blue'],
        [/düzenle|güncelle|edit/i, 'blue'],
        [/yakıt/i, 'amber'],
        [/yazdır|print|geçmiş|history/i, 'slate']
    ];
    var SKIP_CLOSEST = [
        '[class*="tabs"]', '[class*="segment"]', '[role="tablist"]', '#main-sidebar', '.bf-topbar',
        '.bf-mp', '.bf-theme-menu', '.bf-empty-action-wrap', '.general-modal-footer', '.erp-advanced-filters', '.fr-host'
    ].join(',');
    var SOLID = /\bbg-(red|green|blue|emerald|orange|amber|indigo|violet|rose|teal|sky|cyan|purple|yellow)-[4-7]00\b/;
    var queued = false;

    function labelOf(el) {
        return ((el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.textContent || '')).replace(/\s+/g, ' ').trim();
    }

    function tag(el) {
        el.setAttribute('data-bf-checked', '');
        if (el.hasAttribute('data-tone') || el.hasAttribute('data-bf-tone')) return;
        if (el.classList.contains('btn-primary') || el.closest(SKIP_CLOSEST) || SOLID.test(el.className || '')) return;
        var text = labelOf(el);
        if (!text || text.length > 60) return;
        for (var i = 0; i < RULES.length; i++) {
            if (RULES[i][0].test(text)) {
                el.setAttribute('data-bf-tone', RULES[i][1]);
                var visibleText = (el.textContent || '').replace(/\s+/g, '').length;
                var cs = window.getComputedStyle(el);
                var bare = /rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor) && parseFloat(cs.borderTopWidth || '0') === 0;
                // Yazı bağlantısı, satır içi veya yalnız simgeli düğme: sadece rengi değişir.
                if (!visibleText || bare || /link/.test(el.className || '') || el.closest('td')) el.setAttribute('data-bf-icon', '');
                return;
            }
        }
    }

    function run() {
        queued = false;
        var nodes = document.querySelectorAll(
            '.bf-main-shell button:not([data-bf-checked]), .bf-main-shell a.btn-secondary:not([data-bf-checked]), ' +
            '#general-modal #modal-dynamic-body button:not([data-bf-checked]), ' +
            '#cari-hesap-overlay button:not([data-bf-checked]), #cari-hesap-overlay a:not([data-bf-checked]), ' +
            '#sofor-detay-overlay button:not([data-bf-checked]), .bf-cm-overlay button:not([data-bf-checked])'
        );
        Array.prototype.forEach.call(nodes, tag);
    }

    function schedule() {
        if (queued) return;
        queued = true;
        (window.requestAnimationFrame || setTimeout)(run);
    }

    function init() {
        new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
        schedule();
    }

    // Stil dosyaları yüklendikten sonra başla: düğmenin çerçevesi doğru okunsun.
    if (document.readyState === 'complete') init();
    else window.addEventListener('load', init);
})();
