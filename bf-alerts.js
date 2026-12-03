// Baris.Flow — Ana sayfa uyarı merkezi
// Süresi dolan / yaklaşan evraklar, biten poliçeler, şoförsüz özmal araçlar ve
// sahipliği atanmamış araçlar tek şeritte gösterilir. Her kart ilgili mevcut
// ekranı açar. Sadece okur, veri değiştirmez.
(function () {
    'use strict';

    var WARN_DAYS = 30;
    var DOC_FIELDS = { vize_bitis: 'Vize', sigorta_bitis: 'Trafik sig.', kasko_bitis: 'Kasko', koltuk_bitis: 'Koltuk sig.' };
    var running = null;
    var lastRun = 0;

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function dayDiff(value) {
        if (!value) return null;
        var d = new Date(String(value).slice(0, 10) + 'T00:00:00');
        if (isNaN(d)) return null;
        var t = new Date(); t.setHours(0, 0, 0, 0);
        return Math.round((d - t) / 86400000);
    }

    function upper(v) { return String(v || '').trim().toLocaleUpperCase('tr-TR'); }

    async function safe(query) {
        try {
            var res = await query;
            return (res && !res.error && Array.isArray(res.data)) ? res.data : null;
        } catch (_) { return null; }
    }

    function isoOffset(days) {
        var d = new Date(); d.setDate(d.getDate() + days);
        return d.toISOString().slice(0, 10);
    }

    async function collect() {
        var db = window.supabaseClient;
        if (!db) return null;
        var r = await Promise.all([
            safe(db.from('araclar').select('id, plaka, mulkiyet_durumu, sofor_id, vize_bitis, sigorta_bitis, kasko_bitis, koltuk_bitis')),
            safe(db.from('arac_policeler').select('id, police_turu, bitis_tarihi, araclar(plaka)').gte('bitis_tarihi', isoOffset(-30)).lte('bitis_tarihi', isoOffset(WARN_DAYS)))
        ]);
        var araclar = r[0];
        if (!araclar) return null;
        var policeler = r[1] || [];

        var docExpired = [], docSoon = [], noDriver = [], pending = [];
        araclar.forEach(function (a) {
            var own = upper(a.mulkiyet_durumu);
            if (own !== 'ÖZMAL' && own !== 'TAŞERON') { pending.push(a.plaka); return; }
            if (own === 'ÖZMAL' && !a.sofor_id) noDriver.push(a.plaka);
            Object.keys(DOC_FIELDS).forEach(function (f) {
                var diff = dayDiff(a[f]);
                if (diff == null) return;
                if (diff < 0) docExpired.push(a.plaka + ' · ' + DOC_FIELDS[f]);
                else if (diff <= WARN_DAYS) docSoon.push(a.plaka + ' · ' + DOC_FIELDS[f] + ' (' + diff + ' gün)');
            });
        });
        var polExpired = [], polSoon = [];
        policeler.forEach(function (p) {
            var diff = dayDiff(p.bitis_tarihi);
            if (diff == null || diff > WARN_DAYS || diff < -30) return;
            var label = ((p.araclar && p.araclar.plaka) || 'Araç') + ' · ' + (p.police_turu || 'Poliçe');
            if (diff < 0) polExpired.push(label);
            else polSoon.push(label + ' (' + diff + ' gün)');
        });

        return [
            { id: 'doc-expired', tone: 'red', icon: 'file-x', count: docExpired.length, label: 'evrakın süresi doldu', items: docExpired, go: 'cizelge' },
            { id: 'pol-expired', tone: 'red', icon: 'shield-alert', count: polExpired.length, label: 'poliçe son 30 günde bitti', items: polExpired, go: 'police' },
            { id: 'doc-soon', tone: 'amber', icon: 'file-clock', count: docSoon.length, label: 'evrak 30 gün içinde bitiyor', items: docSoon, go: 'cizelge' },
            { id: 'pol-soon', tone: 'amber', icon: 'shield', count: polSoon.length, label: 'poliçe 30 gün içinde bitiyor', items: polSoon, go: 'police' },
            { id: 'pending', tone: 'violet', icon: 'circle-help', count: pending.length, label: 'araç sahiplik ataması bekliyor', items: pending, go: 'pending' },
            { id: 'no-driver', tone: 'blue', icon: 'user-x', count: noDriver.length, label: 'özmal araçta şoför yok', items: noDriver, go: 'filo' }
        ].filter(function (x) { return x.count > 0; });
    }

    function host() {
        var dash = document.getElementById('module-dashboard');
        if (!dash) return null;
        var el = document.getElementById('bf-alert-center');
        if (el) return el;
        el = document.createElement('section');
        el.id = 'bf-alert-center';
        el.className = 'bf-alert-center';
        el.setAttribute('aria-label', 'Dikkat gerekenler');
        var header = dash.querySelector('.dashboard-page-header');
        if (header && header.nextSibling) dash.insertBefore(el, header.nextSibling);
        else dash.insertBefore(el, dash.firstChild);
        el.addEventListener('click', onClick);
        return el;
    }

    function render(alerts) {
        var el = host();
        if (!el) return;
        if (!alerts) { el.hidden = true; return; }
        el.hidden = false;
        if (!alerts.length) {
            el.innerHTML = '<div class="bf-alert-ok"><i data-lucide="shield-check"></i><span>Her şey yolunda — süresi dolan evrak, poliçe veya bekleyen atama yok.</span></div>';
        } else {
            el.innerHTML = '<div class="bf-alert-head"><i data-lucide="bell-ring"></i><strong>Dikkat gerekenler</strong></div>'
                + '<div class="bf-alert-grid">' + alerts.map(function (a) {
                    var preview = a.items.slice(0, 3).map(esc).join('<br>') + (a.items.length > 3 ? '<br>+' + (a.items.length - 3) + ' daha' : '');
                    return '<button type="button" class="bf-alert-card" data-tone="' + a.tone + '" data-go="' + a.go + '">'
                        + '<span class="bf-alert-icon"><i data-lucide="' + a.icon + '"></i></span>'
                        + '<span class="bf-alert-body"><span class="bf-alert-title"><b>' + a.count + '</b> ' + esc(a.label) + '</span>'
                        + '<small>' + preview + '</small></span>'
                        + '<i data-lucide="chevron-right" class="bf-alert-go"></i></button>';
                }).join('') + '</div>';
        }
        if (window.lucide && window.lucide.createIcons) { try { window.lucide.createIcons({ nodes: [el] }); } catch (_) { window.lucide.createIcons(); } }
    }

    function openModule(target) {
        var nav = document.querySelector('#main-nav-buttons [data-target="' + target + '"]');
        if (nav) nav.click();
        else if (typeof window.showModule === 'function') window.showModule(target);
    }

    function onClick(e) {
        var card = e.target.closest('.bf-alert-card');
        if (!card) return;
        var go = card.getAttribute('data-go');
        if (go === 'pending') { if (window.openAtamaBekleyenler) window.openAtamaBekleyenler(); return; }
        if (go === 'cizelge' || go === 'filo') {
            openModule('module-filo');
            setTimeout(function () { if (typeof window.switchFiloTab === 'function') window.switchFiloTab(go === 'cizelge' ? 'cizelge' : 'araclar'); }, 150);
            return;
        }
        if (go === 'police') {
            openModule('module-cari');
            setTimeout(function () { var tab = document.getElementById('tab-police'); if (tab) tab.click(); }, 150);
        }
    }

    function refresh(force) {
        if (running) return running;
        if (!force && Date.now() - lastRun < 20000) return Promise.resolve();
        lastRun = Date.now();
        running = collect().then(function (alerts) { if (!alerts) lastRun = 0; render(alerts); }).catch(function () { lastRun = 0; }).finally(function () { running = null; });
        return running;
    }

    function hook() {
        var orig = window.fetchDashboardData;
        if (typeof orig !== 'function' || orig.__bfAlerts) return;
        var wrapped = function () {
            var p = orig.apply(this, arguments);
            refresh(false);
            return p;
        };
        wrapped.__bfAlerts = true;
        window.fetchDashboardData = wrapped;
        if (window.fetchDashboard === orig) window.fetchDashboard = wrapped;
    }

    window.BfAlerts = { refresh: function () { return refresh(true); }, _collect: collect, _dayDiff: dayDiff };

    function start() {
        hook();
        if (window.supabaseClient) refresh(true);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
