// Baris.Flow — Hızlı arama (Ctrl+K)
// Plaka, personel, cari, fabrika veya menü adı yazılır; seçilen kayıt mevcut
// kart / ekran açma fonksiyonlarıyla açılır. Sadece okur, veri değiştirmez.
(function () {
    'use strict';

    var CACHE_MS = 60 * 1000;
    var LIMIT = 6;
    var cache = { at: 0, items: [] };
    var loading = null;
    var state = { open: false, results: [], active: 0 };
    var overlay, input, list;

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function norm(value) {
        return String(value || '').toLocaleLowerCase('tr-TR')
            .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c')
            .replace(/[^a-z0-9]+/g, ' ').trim();
    }

    function compact(value) { return norm(value).replace(/ /g, ''); }

    function moduleItems() {
        var seen = {};
        var out = [];
        document.querySelectorAll('#main-nav-buttons [data-target], #main-sidebar [data-target^="module-"]').forEach(function (el) {
            var target = el.getAttribute('data-target');
            var label = (el.textContent || '').replace(/\s+/g, ' ').trim();
            if (!target || !label || seen[target]) return;
            seen[target] = true;
            out.push({ type: 'module', title: label, sub: 'Menü', key: norm(label), keyC: compact(label), el: el });
        });
        return out;
    }

    async function safe(query) {
        try {
            var res = await query;
            return (res && !res.error && Array.isArray(res.data)) ? res.data : [];
        } catch (_) { return []; }
    }

    async function loadData() {
        if (Date.now() - cache.at < CACHE_MS && cache.items.length) return cache.items;
        if (loading) return loading;
        var db = window.supabaseClient;
        if (!db) return [];
        loading = (async function () {
            var r = await Promise.all([
                safe(db.from('araclar').select('id, plaka, marka_model, mulkiyet_durumu, sirket')),
                safe(db.from('soforler').select('id, ad_soyad, telefon, sirket')),
                safe(db.from('cariler').select('id, unvan, tur')),
                safe(db.from('musteriler').select('id, ad'))
            ]);
            var items = [];
            r[0].forEach(function (a) {
                if (!a.plaka) return;
                var m = String(a.mulkiyet_durumu || '').toLocaleUpperCase('tr-TR');
                var own = m.indexOf('TAŞERON') === 0 ? 'Taşeron' : (m.indexOf('ÖZMAL') === 0 ? 'Özmal' : '');
                items.push({ type: 'arac', id: a.id, title: a.plaka, sub: [a.marka_model, own, a.sirket].filter(Boolean).join(' · '),
                    key: norm(a.plaka + ' ' + (a.marka_model || '')), keyC: compact(a.plaka) });
            });
            r[1].forEach(function (s) {
                if (!s.ad_soyad) return;
                items.push({ type: 'sofor', id: s.id, title: s.ad_soyad, sub: [s.telefon, s.sirket].filter(Boolean).join(' · '),
                    key: norm(s.ad_soyad + ' ' + (s.telefon || '')), keyC: compact(s.telefon || '') });
            });
            r[2].forEach(function (c) {
                if (!c.unvan) return;
                items.push({ type: 'cari', id: c.id, title: c.unvan, sub: c.tur || 'Cari', key: norm(c.unvan), keyC: compact(c.unvan) });
            });
            r[3].forEach(function (m) {
                if (!m.ad) return;
                items.push({ type: 'fabrika', id: m.id, title: m.ad, sub: 'Fabrika', key: norm(m.ad), keyC: compact(m.ad) });
            });
            cache = { at: Date.now(), items: items };
            loading = null;
            return items;
        })();
        return loading;
    }

    var GROUPS = [
        { type: 'arac', label: 'Araçlar', icon: 'truck' },
        { type: 'sofor', label: 'Personel', icon: 'user' },
        { type: 'cari', label: 'Cariler', icon: 'landmark' },
        { type: 'fabrika', label: 'Fabrikalar', icon: 'factory' },
        { type: 'module', label: 'Menüler', icon: 'layout-grid' }
    ];

    function score(item, q, qc) {
        if (!q) return 0;
        if (item.key.indexOf(q) === 0 || (qc && item.keyC.indexOf(qc) === 0)) return 3;
        if (item.key.indexOf(' ' + q) !== -1) return 2;
        if (item.key.indexOf(q) !== -1 || (qc.length > 2 && item.keyC.indexOf(qc) !== -1)) return 1;
        return 0;
    }

    function search(raw) {
        var q = norm(raw);
        var qc = q.replace(/ /g, '');
        var pool = moduleItems().concat(cache.items);
        if (!q) return moduleItems().slice(0, 12);
        var out = [];
        GROUPS.forEach(function (g) {
            var hits = pool.filter(function (it) { return it.type === g.type; })
                .map(function (it) { return { it: it, s: score(it, q, qc) }; })
                .filter(function (x) { return x.s > 0; })
                .sort(function (a, b) { return b.s - a.s || a.it.title.localeCompare(b.it.title, 'tr'); })
                .slice(0, LIMIT)
                .map(function (x) { return x.it; });
            out = out.concat(hits);
        });
        return out;
    }

    function render() {
        var html = '';
        var lastType = null;
        if (!state.results.length) {
            html = '<div class="bf-gs-empty">' + (input.value.trim() ? 'Sonuç bulunamadı' : 'Aramak için yazın') + '</div>';
        }
        state.results.forEach(function (it, i) {
            var g = GROUPS.filter(function (x) { return x.type === it.type; })[0];
            if (it.type !== lastType) { html += '<div class="bf-gs-group">' + esc(g.label) + '</div>'; lastType = it.type; }
            html += '<button type="button" class="bf-gs-item' + (i === state.active ? ' is-active' : '') + '" data-i="' + i + '" data-type="' + it.type + '">'
                + '<span class="bf-gs-icon"><i data-lucide="' + g.icon + '"></i></span>'
                + '<span class="bf-gs-text"><strong>' + esc(it.title) + '</strong>' + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</span>'
                + '<span class="bf-gs-go" aria-hidden="true">↵</span></button>';
        });
        list.innerHTML = html;
        if (window.lucide && window.lucide.createIcons) { try { window.lucide.createIcons({ nodes: [list] }); } catch (_) { window.lucide.createIcons(); } }
        var active = list.querySelector('.is-active');
        if (active) active.scrollIntoView({ block: 'nearest' });
    }

    function update() {
        state.results = search(input.value);
        state.active = 0;
        render();
    }

    function goModule(target) {
        var nav = document.querySelector('#main-nav-buttons [data-target="' + target + '"], #main-sidebar [data-target="' + target + '"]');
        if (nav) nav.click();
        else if (typeof window.showModule === 'function') window.showModule(target);
    }

    function fillSearch(id, value) {
        setTimeout(function () {
            var el = document.getElementById(id);
            if (!el) return;
            el.value = value;
            el.dispatchEvent(new Event('input', { bubbles: true }));
        }, 400);
    }

    function choose(i) {
        var it = state.results[i];
        if (!it) return;
        close();
        if (it.type === 'module') { it.el.click(); return; }
        if (it.type === 'arac' && window.openAracDetay) { window.openAracDetay(it.id); return; }
        if (it.type === 'sofor' && window.openSoforDetay) { window.openSoforDetay(it.id); return; }
        if (it.type === 'cari') {
            if (window.openCariKart) window.openCariKart(it.id);
            else if (window.openCariDetail) window.openCariDetail(it.id);
            return;
        }
        if (it.type === 'fabrika') { goModule('module-musteri'); fillSearch('factory-filter-search', it.title); }
    }

    function build() {
        overlay = document.createElement('div');
        overlay.className = 'bf-gs-overlay';
        overlay.hidden = true;
        overlay.innerHTML = '<div class="bf-gs-sheet" role="dialog" aria-modal="true" aria-label="Hızlı arama">'
            + '<label class="bf-gs-input"><i data-lucide="search" aria-hidden="true"></i>'
            + '<input type="search" autocomplete="off" spellcheck="false" placeholder="Plaka, personel, cari veya menü ara">'
            + '<button type="button" class="bf-gs-close" aria-label="Kapat"><kbd>Esc</kbd></button></label>'
            + '<div class="bf-gs-list" role="listbox"></div>'
            + '<div class="bf-gs-foot"><span><kbd>↑</kbd><kbd>↓</kbd> seç</span><span><kbd>↵</kbd> aç</span><span><kbd>Ctrl</kbd><kbd>K</kbd> aç/kapat</span></div>'
            + '</div>';
        document.body.appendChild(overlay);
        input = overlay.querySelector('input');
        list = overlay.querySelector('.bf-gs-list');
        overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) close(); });
        overlay.querySelector('.bf-gs-close').addEventListener('click', close);
        input.addEventListener('input', update);
        input.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown') { e.preventDefault(); state.active = Math.min(state.active + 1, state.results.length - 1); render(); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); state.active = Math.max(state.active - 1, 0); render(); }
            else if (e.key === 'Enter') { e.preventDefault(); choose(state.active); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
        });
        list.addEventListener('click', function (e) {
            var btn = e.target.closest('.bf-gs-item');
            if (btn) choose(Number(btn.getAttribute('data-i')));
        });
        list.addEventListener('mousemove', function (e) {
            var btn = e.target.closest('.bf-gs-item');
            if (!btn) return;
            var i = Number(btn.getAttribute('data-i'));
            if (i !== state.active) { state.active = i; list.querySelectorAll('.bf-gs-item').forEach(function (b, j) { b.classList.toggle('is-active', j === i); }); }
        });
        if (window.lucide && window.lucide.createIcons) { try { window.lucide.createIcons({ nodes: [overlay] }); } catch (_) { /* yoksay */ } }
    }

    function open() {
        if (!overlay) build();
        if (state.open) { close(); return; }
        state.open = true;
        overlay.hidden = false;
        document.documentElement.classList.add('bf-gs-lock');
        input.value = '';
        update();
        setTimeout(function () { input.focus(); }, 10);
        loadData().then(function () { if (state.open) update(); });
    }

    function close() {
        if (!overlay || !state.open) return;
        state.open = false;
        overlay.hidden = true;
        document.documentElement.classList.remove('bf-gs-lock');
    }

    function addTrigger() {
        var actions = document.querySelector('.bf-topbar .page-actions');
        if (!actions || actions.querySelector('.bf-gs-trigger')) return;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bf-topbar-tool bf-gs-trigger';
        btn.setAttribute('aria-label', 'Hızlı arama (Ctrl+K)');
        btn.title = 'Hızlı arama (Ctrl+K)';
        btn.innerHTML = '<i data-lucide="search" aria-hidden="true"></i><span>Ara…</span><kbd>Ctrl K</kbd>';
        btn.addEventListener('click', open);
        var date = actions.querySelector('.bf-topbar-date');
        actions.insertBefore(btn, date ? date.nextSibling : actions.firstChild);
        if (window.lucide && window.lucide.createIcons) { try { window.lucide.createIcons({ nodes: [btn] }); } catch (_) { /* yoksay */ } }
    }

    window.openERPGlobalSearch = open;
    window.BfSearch = { open: open, close: close, _search: search, _norm: norm, _cache: function (items) { cache = { at: Date.now(), items: items }; } };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addTrigger);
    else addTrigger();
})();
