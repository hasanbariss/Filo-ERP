// Baris.Flow — Boş liste görünümü (yalnızca masaüstü, yalnızca görünüm)
// Tablolarda "kayıt bulunamadı / henüz yok" satırlarına simge ekler ve
// o bölümün ana "Ekle" düğmesine giden kısa yol koyar. Kısa yol, sayfadaki
// mevcut düğmeye tıklar; yeni bir işlem başlatmaz, veri değiştirmez.
(function () {
    'use strict';

    var EMPTY = /(bulunamad|bulunmuyor|kayıt yok|kaydı yok|henüz|eklenmemiş|görünecek|yok\.)/i;
    var SKIP = /(yükleniyor|hazırlanıyor|hata|alınamadı|başarısız)/i;
    var desktop = window.matchMedia ? window.matchMedia('(min-width: 769px)') : { matches: true };
    var queued = false;

    function visible(el) {
        return !!(el && el.offsetParent !== null && !el.closest('.hidden,[hidden]'));
    }

    function findAddButton(cell) {
        var scopes = [];
        var tab = cell.closest('[id^="content-"]');
        if (tab) scopes.push(tab);
        var module = cell.closest('.main-module');
        if (module) scopes.push(module.querySelector('.page-header') || module);
        for (var i = 0; i < scopes.length; i++) {
            var buttons = scopes[i].querySelectorAll('button.btn-primary, button.bf-cm-btn-primary, .page-header-actions button:first-child');
            for (var j = 0; j < buttons.length; j++) {
                var button = buttons[j];
                if (button.closest('table') || button.closest('.bf-empty-action-wrap')) continue;
                var label = (button.textContent || '').replace(/\s+/g, ' ').trim();
                if (!label || label.length > 32 || !visible(button)) continue;
                if (!/(ekle|yeni|kayd|gir|yükle)/i.test(label)) continue;
                return { button: button, label: label.replace(/^\+\s*/, '') };
            }
        }
        return null;
    }

    function enhance() {
        queued = false;
        if (!desktop.matches) return;
        var cells = document.querySelectorAll('.bf-main-shell tbody > tr > td[colspan]:not([data-bf-empty="no"]):not([data-bf-action])');
        Array.prototype.forEach.call(cells, function (cell) {
            if (!cell.hasAttribute('data-bf-empty')) {
                var row = cell.parentElement;
                var text = (cell.textContent || '').replace(/\s+/g, ' ').trim();
                var isEmpty = row && row.children.length === 1 && text && text.length <= 160 &&
                    !SKIP.test(text) && EMPTY.test(text) && !cell.querySelector('button, a, input, select');
                cell.setAttribute('data-bf-empty', isEmpty ? 'yes' : 'no');
                if (!isEmpty) return;
                cell.classList.add('bf-empty-cell');
                if (cell.querySelector('svg, i, img, .empty-state-icon')) cell.classList.add('bf-empty-has-icon');
            }
            // Gizli sekmedeki tablo, sekme açılınca tekrar denenir.
            if (!visible(cell)) return;
            var target = findAddButton(cell);
            cell.setAttribute('data-bf-action', target ? 'yes' : 'none');
            if (!target) return;
            var wrap = document.createElement('span');
            wrap.className = 'bf-empty-action-wrap';
            var action = document.createElement('button');
            action.type = 'button';
            action.className = 'bf-empty-action';
            action.textContent = '+ ' + target.label;
            action.addEventListener('click', function (event) {
                event.stopPropagation();
                if (target.button.isConnected) target.button.click();
            });
            wrap.appendChild(action);
            cell.appendChild(wrap);
        });
    }

    function schedule() {
        if (queued) return;
        queued = true;
        (window.requestAnimationFrame || setTimeout)(enhance);
    }

    function init() {
        var root = document.querySelector('.bf-main-shell') || document.body;
        new MutationObserver(schedule).observe(root, { childList: true, subtree: true });
        document.addEventListener('click', function (event) {
            if (event.target.closest('.nav-link, [role="tab"], [onclick*="Tab("]')) setTimeout(schedule, 60);
        });
        schedule();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
