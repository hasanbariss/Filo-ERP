// ============================================================
// Ay seçici — tüm <input type="month"> alanlarını ve
// data-month-picker işaretli <select> (YYYY-MM seçenekli) alanlarını
// modern bir seçiciye çevirir:  ‹  [ Aralık 2026 ]  ›
// Ortadaki düğme yıl + 12 aylık ızgara açar ("Bu ay" kısayolu ile).
// Asıl alan (input / select) gizli olarak yerinde kalır; değeri ve
// onchange davranışı aynen korunur, yani mevcut kodlar değişmeden çalışır.
// ============================================================
(function () {
    'use strict';

    var MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    var SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
    var openPicker = null;

    function validMonth(value) {
        return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || ''));
    }
    function pad(n) { return String(n).padStart(2, '0'); }
    function key(year, month) { return year + '-' + pad(month); }
    function currentMonth() { var d = new Date(); return key(d.getFullYear(), d.getMonth() + 1); }
    function shift(value, delta) {
        var y = Number(value.slice(0, 4)), m = Number(value.slice(5, 7)) - 1 + delta;
        var d = new Date(y, m, 1);
        return key(d.getFullYear(), d.getMonth() + 1);
    }
    function labelFor(value) {
        if (!validMonth(value)) return 'Dönem seçin';
        return MONTHS[Number(value.slice(5, 7)) - 1] + ' ' + value.slice(0, 4);
    }
    function icon(name) {
        var paths = {
            left: '<path d="m15 18-6-6 6-6"/>',
            right: '<path d="m9 18 6-6-6-6"/>',
            cal: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'
        };
        return '<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
    }

    // Kaynak alan (input veya select) için ortak erişim
    function sourceAdapter(el) {
        var proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        var native = Object.getOwnPropertyDescriptor(proto, 'value');
        return {
            el: el,
            native: native,
            get: function () { return native.get.call(el); },
            set: function (value) { native.set.call(el, value); },
            bounds: function () {
                if (el.tagName === 'SELECT') {
                    var values = Array.prototype.map.call(el.options, function (o) { return o.value; }).filter(validMonth).sort();
                    if (values.length) return { min: values[0], max: values[values.length - 1] };
                }
                var now = new Date();
                return {
                    min: validMonth(el.min) ? el.min : key(now.getFullYear() - 7, 1),
                    max: validMonth(el.max) ? el.max : key(now.getFullYear() + 2, 12)
                };
            }
        };
    }

    function closeOpen() {
        if (!openPicker) return;
        var p = openPicker;
        openPicker = null;
        p.pop.hidden = true;
        p.trigger.setAttribute('aria-expanded', 'false');
    }

    function enhance(el) {
        if (!el || el.dataset.trMonthEnhanced === 'true') return;
        el.dataset.trMonthEnhanced = 'true';
        var src = sourceAdapter(el);

        var wrap = document.createElement('div');
        wrap.className = 'bf-month-picker';
        if (el.id) wrap.id = el.id + '-picker';
        wrap.innerHTML =
            '<button type="button" class="bf-mp-step" data-step="-1" aria-label="Önceki ay">' + icon('left') + '</button>' +
            '<button type="button" class="bf-mp-trigger" aria-haspopup="dialog" aria-expanded="false">' + icon('cal') + '<span class="bf-mp-label"></span></button>' +
            '<button type="button" class="bf-mp-step" data-step="1" aria-label="Sonraki ay">' + icon('right') + '</button>' +
            '<div class="bf-mp-pop" role="dialog" hidden>' +
                '<div class="bf-mp-year"><button type="button" class="bf-mp-ystep" data-ystep="-1" aria-label="Önceki yıl">' + icon('left') + '</button><strong></strong><button type="button" class="bf-mp-ystep" data-ystep="1" aria-label="Sonraki yıl">' + icon('right') + '</button></div>' +
                '<div class="bf-mp-grid"></div>' +
                '<div class="bf-mp-foot"><button type="button" class="bf-mp-today">Bu ay</button></div>' +
            '</div>';

        var trigger = wrap.querySelector('.bf-mp-trigger');
        var label = wrap.querySelector('.bf-mp-label');
        var pop = wrap.querySelector('.bf-mp-pop');
        var yearEl = wrap.querySelector('.bf-mp-year strong');
        var grid = wrap.querySelector('.bf-mp-grid');
        var viewYear = new Date().getFullYear();
        var picker = { pop: pop, trigger: trigger };
        trigger.setAttribute('aria-label', (el.getAttribute('aria-label') || 'Dönem') + ' seçin');

        function inRange(value) {
            var b = src.bounds();
            return value >= b.min && value <= b.max;
        }

        function refresh() {
            var value = src.get();
            label.textContent = labelFor(value);
            var steps = wrap.querySelectorAll('.bf-mp-step');
            steps[0].disabled = !validMonth(value) || !inRange(shift(value, -1));
            steps[1].disabled = !validMonth(value) || !inRange(shift(value, 1));
            if (!pop.hidden) renderGrid();
        }

        function renderGrid() {
            var value = src.get();
            var b = src.bounds();
            var now = currentMonth();
            yearEl.textContent = viewYear;
            wrap.querySelector('[data-ystep="-1"]').disabled = key(viewYear - 1, 12) < b.min;
            wrap.querySelector('[data-ystep="1"]').disabled = key(viewYear + 1, 1) > b.max;
            var html = '';
            for (var m = 1; m <= 12; m += 1) {
                var k = key(viewYear, m);
                var cls = 'bf-mp-month' + (k === value ? ' is-selected' : '') + (k === now ? ' is-current' : '');
                html += '<button type="button" class="' + cls + '" data-month="' + k + '"' + (inRange(k) ? '' : ' disabled') + ' aria-pressed="' + (k === value) + '">' + SHORT[m - 1] + '</button>';
            }
            grid.innerHTML = html;
        }

        // Açılır pencere sabit konumlanır; tablo/panel kenarlarında kesilmez.
        function place() {
            var r = wrap.getBoundingClientRect();
            var w = pop.offsetWidth || 264, h = pop.offsetHeight || 260;
            var left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
            var top = r.bottom + 6;
            if (top + h > window.innerHeight - 8 && r.top - h - 6 > 8) top = r.top - h - 6;
            pop.style.left = left + 'px';
            pop.style.top = top + 'px';
        }
        picker.place = place;

        function choose(value) {
            if (!validMonth(value) || !inRange(value)) return;
            var changed = value !== src.get();
            src.set(value);
            refresh();
            if (changed) el.dispatchEvent(new Event('change', { bubbles: true }));
        }

        function toggle() {
            if (!pop.hidden) { closeOpen(); return; }
            closeOpen();
            var value = src.get();
            viewYear = validMonth(value) ? Number(value.slice(0, 4)) : new Date().getFullYear();
            pop.hidden = false;
            trigger.setAttribute('aria-expanded', 'true');
            openPicker = picker;
            renderGrid();
            place();
            var sel = grid.querySelector('.is-selected') || grid.querySelector('button:not([disabled])');
            if (sel) sel.focus();
        }

        wrap.addEventListener('click', function (event) {
            var t = event.target.closest('button');
            if (!t || t.disabled) return;
            if (t === trigger) toggle();
            else if (t.dataset.step) choose(shift(validMonth(src.get()) ? src.get() : currentMonth(), Number(t.dataset.step)));
            else if (t.dataset.ystep) { viewYear += Number(t.dataset.ystep); renderGrid(); }
            else if (t.dataset.month) { choose(t.dataset.month); closeOpen(); trigger.focus(); }
            else if (t.classList.contains('bf-mp-today')) { choose(currentMonth()); closeOpen(); trigger.focus(); }
        });
        wrap.addEventListener('keydown', function (event) {
            if (event.key === 'Escape' && !pop.hidden) { closeOpen(); trigger.focus(); event.stopPropagation(); }
        });

        // Kod tarafından yapılan değer atamaları seçiciye de yansısın
        Object.defineProperty(el, 'value', {
            configurable: true,
            get: function () { return src.native.get.call(el); },
            set: function (value) { src.native.set.call(el, value); refresh(); }
        });
        el.addEventListener('change', refresh);
        if (el.tagName === 'SELECT') {
            // Seçenekler yeniden yazıldığında (dönem listesi tazelenince) etiketi güncelle
            new MutationObserver(refresh).observe(el, { childList: true });
        } else if (!validMonth(src.get())) {
            src.set(currentMonth());
        }

        el.hidden = true;
        el.setAttribute('aria-hidden', 'true');
        el.tabIndex = -1;
        el.insertAdjacentElement('afterend', wrap);
        refresh();
    }

    function enhanceAll(root) {
        (root || document).querySelectorAll('input[type="month"], select[data-month-picker]').forEach(enhance);
    }

    function init() {
        enhanceAll(document);
        document.addEventListener('mousedown', function (event) {
            if (openPicker && !openPicker.pop.parentNode.contains(event.target)) closeOpen();
        }, true);
        window.addEventListener('resize', closeOpen);
        document.addEventListener('scroll', function (event) {
            if (openPicker && !openPicker.pop.contains(event.target)) openPicker.place();
        }, true);
        new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.addedNodes.forEach(function (node) {
                    if (node.nodeType !== 1) return;
                    if (node.matches && node.matches('input[type="month"], select[data-month-picker]')) enhance(node);
                    else if (node.querySelector) enhanceAll(node);
                });
            });
        }).observe(document.body, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
