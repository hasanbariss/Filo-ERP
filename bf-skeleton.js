// Baris.Flow — "Yükleniyor..." yazıları yerine iskelet görünüm (yalnızca görünüm)
// Tablo içindeki tek satırlık yükleniyor satırlarını ve .loading-state kutularını
// işaretler; çizimi bf-focus.css yapar. Metin DOM'da kalır (ekran okuyucu ve
// mevcut kod için), sadece görsel olarak gizlenir. Veri veya akış değişmez.
(function () {
    'use strict';

    var LOADING = /(yükleniyor|hazırlanıyor)/i;
    var queued = false;

    function mark() {
        queued = false;
        var cells = document.querySelectorAll('tbody > tr:only-child > td[colspan]:not([data-bf-skel])');
        for (var i = 0; i < cells.length; i++) {
            var td = cells[i];
            var text = (td.textContent || '').trim();
            if (text.length > 80 || !LOADING.test(text)) continue;
            td.setAttribute('data-bf-skel', '');
            td.parentElement.classList.add('bf-skel-row');
        }
        var blocks = document.querySelectorAll('.loading-state:not([data-bf-skel])');
        for (var j = 0; j < blocks.length; j++) {
            var block = blocks[j];
            if (block.closest('td[data-bf-skel]')) { block.setAttribute('data-bf-skel', ''); continue; }
            if (!LOADING.test(block.textContent || '')) continue;
            block.setAttribute('data-bf-skel', '');
            block.classList.add('bf-skel-block');
        }
    }

    function schedule() {
        if (queued) return;
        queued = true;
        (window.requestAnimationFrame || setTimeout)(mark);
    }

    function start() {
        mark();
        if (!window.MutationObserver) return;
        new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
