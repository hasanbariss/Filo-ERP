/*
 * Baris.Flow — Yakıt Raporu (Yakıt & KM > Yakıt Raporu)
 * Plaka listesi (özmal önde, şoför/firma adı plakanın altında), fiş fiş kontrol,
 * önceki dönem kıyası ve esnek çıktı (gruplama, detay, sütun seçimi, önizleme,
 * yazdırma, Excel). "Arabacıya göre" görünümünde arabacılar ve araçları sürükle-
 * bırak ile sıralanır. Yalnızca okur: araclar, soforler, yakit_takip.
 * Sıralama, seçim ve çıktı ayarları bu cihazda hatırlanır.
 */
(function () {
    'use strict';

    var STORE_KEY = 'bf_fuel_report_order_v1';
    var PRINT_KEY = 'bf_fuel_report_print_v1';
    var TYPE_ORDER = { 'ÖZMAL': 0, 'TAŞERON': 1, 'DİĞER': 2 };
    var TYPE_LABEL = { 'ÖZMAL': 'Özmal', 'TAŞERON': 'Taşeron', 'DİĞER': 'Diğer' };
    var COLS = [
        ['owner', 'Şoför / Firma'], ['sirket', 'Şirket'], ['sinif', 'Araç sınıfı'], ['count', 'Fiş sayısı'],
        ['liters', 'Litre'], ['avg', 'Ort. birim fiyat'], ['cost', 'Tutar'], ['prev', 'Önceki dönem'],
        ['delta', 'Değişim %'], ['share', 'Pay %'], ['warn', 'Kontrol notu']
    ];
    var DEFAULT_PRINT = {
        view: 'plaka', group: 'tur', detail: 'ozet',
        cols: { owner: 1, sirket: 1, sinif: 0, count: 1, liters: 1, avg: 1, cost: 1, prev: 0, delta: 0, share: 0, warn: 0 },
        ozmalFirst: true, subtotals: true, pageBreak: false, landscape: false, signature: false, note: ''
    };

    var state = {
        mode: 'ay', ay: '', start: '', end: '', mulkiyet: 'TÜMÜ', sirket: '', q: '', onlyFueled: true, onlyWarn: false,
        sort: { key: 'cost', dir: -1 },
        vehicles: [], fuel: [], prev: null, all: [], items: [], owners: [], open: {}, openV: {},
        medPrice: 0, loaded: false, request: 0, period: null
    };
    var prefs = readPrefs();
    var out = readPrint();

    function readPrefs() {
        try {
            var raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
            return {
                ownerOrder: Array.isArray(raw.ownerOrder) ? raw.ownerOrder : [],
                vehicleOrder: raw.vehicleOrder && typeof raw.vehicleOrder === 'object' ? raw.vehicleOrder : {},
                offOwners: raw.offOwners && typeof raw.offOwners === 'object' ? raw.offOwners : {},
                offVehicles: raw.offVehicles && typeof raw.offVehicles === 'object' ? raw.offVehicles : {}
            };
        } catch (e) {
            return { ownerOrder: [], vehicleOrder: {}, offOwners: {}, offVehicles: {} };
        }
    }
    function savePrefs() {
        try { localStorage.setItem(STORE_KEY, JSON.stringify(prefs)); } catch (e) { /* gizli pencere vb. */ }
    }
    function readPrint() {
        var base = JSON.parse(JSON.stringify(DEFAULT_PRINT));
        try {
            var raw = JSON.parse(localStorage.getItem(PRINT_KEY) || '{}');
            Object.keys(base).forEach(function (k) {
                if (k === 'cols') { if (raw.cols && typeof raw.cols === 'object') Object.keys(base.cols).forEach(function (c) { if (c in raw.cols) base.cols[c] = raw.cols[c] ? 1 : 0; }); }
                else if (k in raw && typeof raw[k] === typeof base[k]) base[k] = raw[k];
            });
        } catch (e) { /* varsayılan */ }
        return base;
    }
    function savePrint() {
        try { localStorage.setItem(PRINT_KEY, JSON.stringify(out)); } catch (e) { /* yoksay */ }
    }

    // ---------- Biçim ----------
    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function tl(n, dec) {
        return '₺' + (Number(n) || 0).toLocaleString('tr-TR', { minimumFractionDigits: dec ? 2 : 0, maximumFractionDigits: dec ? 2 : 0 });
    }
    function lt(n) { return (Number(n) || 0).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' L'; }
    function num2(n) { return (Number(n) || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function pct(n, sign) {
        if (n == null || !isFinite(n)) return '—';
        var v = (n * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
        return (sign && n > 0 ? '+' : '') + '%' + v;
    }
    function plateKey(p) { return String(p || '').replace(/\s+/g, '').toLocaleUpperCase('tr-TR'); }
    function upper(s) { return String(s || '').toLocaleUpperCase('tr-TR'); }
    function fmtDate(d) { return String(d || '').slice(0, 10).split('-').reverse().join('.'); }
    function monthLabel(ay) {
        var p = String(ay || '').split('-');
        var s = new Date(Number(p[0]), Number(p[1]) - 1, 1).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
        return s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);
    }
    function currentMonth() {
        var d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    }
    function shiftMonth(ay, delta) {
        var p = ay.split('-');
        var d = new Date(Number(p[0]), Number(p[1]) - 1 + delta, 1);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    }
    function bounds(ay) {
        var p = ay.split('-');
        var last = new Date(Number(p[0]), Number(p[1]), 0).getDate();
        return { start: ay + '-01', end: ay + '-' + String(last).padStart(2, '0') };
    }
    function isoAdd(iso, days) {
        var d = new Date(iso + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() + days);
        return d.toISOString().slice(0, 10);
    }
    function dayCount(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5) + 1; }
    function median(arr) {
        if (!arr.length) return 0;
        var s = arr.slice().sort(function (a, b) { return a - b; });
        var m = Math.floor(s.length / 2);
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }
    function toast(msg, type) {
        if (typeof window.showToast === 'function') window.showToast(msg, type || 'info');
        else alert(msg);
    }

    // ---------- Dönem ----------
    function currentPeriod() {
        if (state.mode === 'aralik' && state.start && state.end && state.start <= state.end) {
            return { start: state.start, end: state.end, label: fmtDate(state.start) + ' – ' + fmtDate(state.end), key: state.start + '_' + state.end };
        }
        var b = bounds(state.ay);
        return { start: b.start, end: b.end, label: monthLabel(state.ay), key: state.ay };
    }
    function previousPeriod(p) {
        if (state.mode !== 'aralik') {
            var b = bounds(shiftMonth(state.ay, -1));
            return { start: b.start, end: b.end, label: monthLabel(shiftMonth(state.ay, -1)) };
        }
        var n = dayCount(p.start, p.end);
        var end = isoAdd(p.start, -1);
        var start = isoAdd(end, -(n - 1));
        return { start: start, end: end, label: fmtDate(start) + ' – ' + fmtDate(end) };
    }

    function pages(makeQuery) {
        var rows = [];
        function next(from) {
            return makeQuery().range(from, from + 999).then(function (res) {
                if (res.error) throw res.error;
                var data = res.data || [];
                rows.push.apply(rows, data);
                return data.length < 1000 ? rows : next(from + 1000);
            });
        }
        return next(0);
    }

    function readPeriodInputs() {
        var ayEl = document.getElementById('fr-ay');
        if (ayEl && !ayEl.value) ayEl.value = currentMonth();
        state.ay = (ayEl && ayEl.value) || currentMonth();
        var s = document.getElementById('fr-start'), e = document.getElementById('fr-end');
        if (s && e) {
            if (!s.value) s.value = bounds(state.ay).start;
            if (!e.value) e.value = bounds(state.ay).end;
            state.start = s.value; state.end = e.value;
        }
    }

    function load() {
        var host = document.getElementById('fr-body');
        if (!host) return Promise.resolve();
        if (!window.supabaseClient) { host.innerHTML = '<div class="fr-state is-error">Bağlantı hazır değil.</div>'; return Promise.resolve(); }
        readPeriodInputs();
        var p = currentPeriod();
        var pp = previousPeriod(p);
        var request = ++state.request;
        host.innerHTML = '<div class="fr-state"><span class="loading-state-spinner"></span>Yakıt kayıtları hazırlanıyor…</div>';
        var db = window.supabaseClient;
        return Promise.all([
            pages(function () { return db.from('araclar').select('id, plaka, mulkiyet_durumu, sirket, sofor_id, firma_adi, arac_sinifi').order('id'); }),
            pages(function () { return db.from('soforler').select('id, ad_soyad').order('id'); }),
            pages(function () { return db.from('yakit_takip').select('id, arac_id, tarih, litre, birim_fiyat, toplam_tutar').gte('tarih', p.start).lte('tarih', p.end).order('tarih').order('id'); }),
            // Önceki dönem yalnızca kıyas için; gelmezse rapor yine açılır.
            pages(function () { return db.from('yakit_takip').select('id, arac_id, litre, toplam_tutar').gte('tarih', pp.start).lte('tarih', pp.end).order('id'); }).catch(function () { return null; })
        ]).then(function (res) {
            if (request !== state.request) return;
            var drivers = {};
            res[1].forEach(function (d) { drivers[String(d.id)] = d.ad_soyad; });
            state.vehicles = res[0].map(function (v) {
                var m = upper(v.mulkiyet_durumu);
                var mul = m === 'TAŞERON' ? 'TAŞERON' : (m === 'ÖZMAL' ? 'ÖZMAL' : 'DİĞER');
                var driver = drivers[String(v.sofor_id)] || '';
                var owner = mul === 'TAŞERON'
                    ? (String(v.firma_adi || '').trim() || 'Firma girilmemiş')
                    : (driver || 'Şoför atanmamış');
                return { id: String(v.id), plaka: v.plaka || '?', mulkiyet: mul, sirket: String(v.sirket || '').trim(), sinif: String(v.arac_sinifi || '').trim(), owner: owner, hasOwner: mul === 'TAŞERON' ? !!String(v.firma_adi || '').trim() : !!driver };
            });
            state.fuel = res[2];
            state.prev = res[3] ? aggregate(res[3]) : null;
            state.period = p;
            state.prevPeriod = pp;
            state.loaded = true;
            analyze();
            fillCompanySelect();
            build();
            rerender();
        }).catch(function (err) {
            if (request !== state.request) return;
            host.innerHTML = '<div class="fr-state is-error">Yakıt raporu yüklenemedi: ' + esc(err && err.message || err) + '</div>';
        });
    }

    function aggregate(rows) {
        var m = {};
        rows.forEach(function (r) {
            var k = String(r.arac_id);
            var a = m[k] || (m[k] = { count: 0, liters: 0, cost: 0 });
            a.count++; a.liters += Number(r.litre) || 0; a.cost += Number(r.toplam_tutar) || 0;
        });
        return m;
    }

    function fillCompanySelect() {
        var sel = document.getElementById('fr-sirket');
        if (!sel) return;
        var names = {};
        state.vehicles.forEach(function (v) { if (v.sirket) names[v.sirket] = 1; });
        var cur = state.sirket;
        sel.innerHTML = '<option value="">Tüm şirketler</option>' + Object.keys(names).sort(function (a, b) { return a.localeCompare(b, 'tr'); })
            .map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }).join('');
        sel.value = names[cur] ? cur : '';
        state.sirket = sel.value;
    }

    // ---------- Kontrol ----------
    // Her araç için toplamları, önceki dönemi ve kontrol uyarılarını hesaplar.
    function analyze() {
        var prices = [];
        state.fuel.forEach(function (r) { var b = Number(r.birim_fiyat); if (b > 0) prices.push(b); });
        state.medPrice = median(prices);
        var byVehicle = {};
        state.fuel.forEach(function (r) {
            var k = String(r.arac_id);
            (byVehicle[k] || (byVehicle[k] = [])).push(r);
        });
        state.all = state.vehicles.map(function (v) {
            var records = (byVehicle[v.id] || []).slice().sort(function (a, b) { return String(a.tarih).localeCompare(String(b.tarih)) || (Number(a.id) || 0) - (Number(b.id) || 0); });
            var t = { count: records.length, liters: 0, cost: 0 };
            records.forEach(function (r) { t.liters += Number(r.litre) || 0; t.cost += Number(r.toplam_tutar) || 0; });
            var prev = state.prev ? (state.prev[v.id] || { count: 0, liters: 0, cost: 0 }) : null;
            var item = {
                v: v, pk: plateKey(v.plaka), ownerKey: v.mulkiyet + '|' + upper(v.owner), records: records, totals: t,
                avg: t.liters > 0 ? t.cost / t.liters : 0, prev: prev,
                delta: prev && prev.cost > 0 ? (t.cost - prev.cost) / prev.cost : null,
                warns: [], recWarns: {}, warnCount: 0
            };
            checkItem(item);
            return item;
        });
    }

    function checkItem(item) {
        var med = state.medPrice;
        var perDay = {};
        item.records.forEach(function (r) { var d = String(r.tarih).slice(0, 10); perDay[d] = (perDay[d] || 0) + 1; });
        var litres = item.records.map(function (r) { return Number(r.litre) || 0; }).filter(function (x) { return x > 0; });
        var vMed = median(litres);
        item.records.forEach(function (r) {
            var w = [];
            var l = Number(r.litre) || 0, b = Number(r.birim_fiyat) || 0, t = Number(r.toplam_tutar) || 0;
            if (l <= 0 || t <= 0) w.push('Litre veya tutar eksik');
            else if (b > 0 && Math.abs(l * b - t) > Math.max(2, t * 0.01)) w.push('Tutar, litre × fiyat ile tutmuyor');
            if (med > 0 && b > 0 && Math.abs(b - med) / med > 0.08) w.push('Birim fiyat dönem ortalamasından ' + pct(Math.abs(b - med) / med) + ' ' + (b > med ? 'yüksek' : 'düşük'));
            var d = String(r.tarih).slice(0, 10);
            if (perDay[d] > 1) w.push('Aynı gün ' + perDay[d] + ' alım');
            if (litres.length >= 3 && vMed > 0 && l > vMed * 2) w.push('Aracın olağan alımının 2 katından fazla');
            if (w.length) item.recWarns[String(r.id)] = w;
        });
        if (item.v.mulkiyet === 'ÖZMAL' && !item.v.hasOwner) item.warns.push('Şoför atanmamış');
        if (item.delta != null && item.delta > 0.5 && item.prev.cost >= 500) item.warns.push('Önceki döneme göre ' + pct(item.delta, true) + ' artış');
        item.warnCount = item.warns.length + Object.keys(item.recWarns).length;
    }

    function warnSummary(item) {
        var parts = item.warns.slice();
        var counts = {};
        Object.keys(item.recWarns).forEach(function (id) {
            item.recWarns[id].forEach(function (w) {
                var k = w.replace(/ %[\d.,]+ /, ' ').replace(/Aynı gün \d+ alım/, 'Aynı gün birden fazla alım');
                counts[k] = (counts[k] || 0) + 1;
            });
        });
        Object.keys(counts).forEach(function (k) { parts.push(counts[k] + ' fişte: ' + k.charAt(0).toLocaleLowerCase('tr-TR') + k.slice(1)); });
        return parts;
    }

    // ---------- Liste kurulumu ----------
    function build() {
        var q = upper(state.q).replace(/\s+/g, '');
        state.items = state.all.filter(function (it) {
            var v = it.v;
            if (state.mulkiyet !== 'TÜMÜ' && v.mulkiyet !== state.mulkiyet) return false;
            if (state.sirket && v.sirket !== state.sirket) return false;
            if (state.onlyFueled && !it.records.length) return false;
            if (state.onlyWarn && !it.warnCount) return false;
            if (q && (it.pk + upper(v.owner).replace(/\s+/g, '')).indexOf(q) === -1) return false;
            return true;
        });

        // Arabacı görünümü: kayıtlı sırayla
        var owners = {};
        state.items.forEach(function (it) {
            var o = owners[it.ownerKey] || (owners[it.ownerKey] = { key: it.ownerKey, name: it.v.owner, mulkiyet: it.v.mulkiyet, vehicles: [] });
            o.vehicles.push(it);
        });
        var list = Object.values(owners);
        var rank = {};
        prefs.ownerOrder.forEach(function (k, i) { rank[k] = i; });
        list.sort(function (a, b) {
            var ra = rank[a.key] != null ? rank[a.key] : 1e6, rb = rank[b.key] != null ? rank[b.key] : 1e6;
            return ra - rb || a.name.localeCompare(b.name, 'tr');
        });
        list.forEach(function (o) {
            var vr = {};
            (prefs.vehicleOrder[o.key] || []).forEach(function (p, i) { vr[p] = i; });
            o.vehicles.sort(function (a, b) {
                var ra = vr[a.pk] != null ? vr[a.pk] : 1e6, rb = vr[b.pk] != null ? vr[b.pk] : 1e6;
                return ra - rb || String(a.v.plaka).localeCompare(String(b.v.plaka), 'tr', { numeric: true });
            });
        });
        state.owners = list;
    }

    function sortValue(it, key) {
        switch (key) {
            case 'plaka': return it.v.plaka;
            case 'owner': return it.v.owner;
            case 'sirket': return it.v.sirket;
            case 'count': return it.totals.count;
            case 'liters': return it.totals.liters;
            case 'avg': return it.avg;
            case 'delta': return it.delta == null ? -Infinity : it.delta;
            case 'warn': return it.warnCount;
            default: return it.totals.cost;
        }
    }
    function sortItems(list, typeFirst) {
        var key = state.sort.key, dir = state.sort.dir;
        return list.slice().sort(function (a, b) {
            if (typeFirst) { var t = TYPE_ORDER[a.v.mulkiyet] - TYPE_ORDER[b.v.mulkiyet]; if (t) return t; }
            var va = sortValue(a, key), vb = sortValue(b, key);
            var c = typeof va === 'string' ? va.localeCompare(vb, 'tr', { numeric: true }) : va - vb;
            return c * dir || String(a.v.plaka).localeCompare(String(b.v.plaka), 'tr', { numeric: true });
        });
    }

    function ownerOn(o) { return !prefs.offOwners[o.key]; }
    function vehicleOn(item) { return !prefs.offVehicles[item.pk]; }
    function isSelected(item) { return vehicleOn(item) && !prefs.offOwners[item.ownerKey]; }
    function selectedVehicles(o) { return ownerOn(o) ? o.vehicles.filter(vehicleOn) : []; }
    function sumItems(list) {
        var t = { vehicles: 0, count: 0, liters: 0, cost: 0, prevCost: 0, prevLiters: 0, hasPrev: false, warn: 0 };
        list.forEach(function (it) {
            t.vehicles++; t.count += it.totals.count; t.liters += it.totals.liters; t.cost += it.totals.cost; t.warn += it.warnCount;
            if (it.prev) { t.hasPrev = true; t.prevCost += it.prev.cost; t.prevLiters += it.prev.liters; }
        });
        t.avg = t.liters > 0 ? t.cost / t.liters : 0;
        t.delta = t.hasPrev && t.prevCost > 0 ? (t.cost - t.prevCost) / t.prevCost : null;
        return t;
    }
    function ownerTotals(o, onlySelected) { return sumItems(onlySelected ? selectedVehicles(o) : o.vehicles); }

    function persistOrder() {
        // Görünmeyen (filtre dışı) arabacıların eski sırası korunur; görünenler başa yazılır.
        var visible = state.owners.map(function (o) { return o.key; });
        var seen = {};
        visible.forEach(function (k) { seen[k] = 1; });
        prefs.ownerOrder = visible.concat(prefs.ownerOrder.filter(function (k) { return !seen[k]; }));
        state.owners.forEach(function (o) {
            var vis = o.vehicles.map(function (it) { return it.pk; });
            var s = {};
            vis.forEach(function (p) { s[p] = 1; });
            prefs.vehicleOrder[o.key] = vis.concat((prefs.vehicleOrder[o.key] || []).filter(function (p) { return !s[p]; }));
        });
        savePrefs();
    }

    function ownerBadge(m) {
        return '<span class="fr-owner-type ' + (m === 'ÖZMAL' ? 'is-ozmal' : m === 'TAŞERON' ? 'is-taseron' : 'is-other') + '">' + TYPE_LABEL[m] + '</span>';
    }

    // ---------- Ekran ----------
    function render() {
        var host = document.getElementById('fr-body');
        if (!host || !state.loaded) return;
        var sel = sumItems(state.items.filter(isSelected));
        var total = sumItems(state.items);
        var warnAll = state.all.filter(function (it) {
            return (state.mulkiyet === 'TÜMÜ' || it.v.mulkiyet === state.mulkiyet) && (!state.sirket || it.v.sirket === state.sirket) && it.warnCount;
        }).length;

        var html = '<div class="fr-period-line"><span><i data-lucide="calendar-range"></i>' + esc(state.period.label) + '</span>' +
            (state.prev ? '<small>Kıyas: ' + esc(state.prevPeriod.label) + '</small>' : '') +
            (state.medPrice ? '<small>Dönem ortalama birim fiyat: ' + tl(state.medPrice, true) + '/L</small>' : '') + '</div>';

        html += '<div class="fr-stats">' +
            '<div data-tone="blue"><span>Araç</span><strong>' + sel.vehicles + '<small> / ' + total.vehicles + '</small></strong><small>çıktıya girecek</small></div>' +
            '<div data-tone="violet"><span>Yakıt fişi</span><strong>' + sel.count + '</strong></div>' +
            '<div data-tone="amber"><span>Litre</span><strong>' + lt(sel.liters) + '</strong><small>Ort. ' + tl(sel.avg, true) + '/L</small></div>' +
            '<div data-tone="green"><span>Tutar</span><strong>' + tl(sel.cost) + '</strong>' +
            (sel.delta != null ? '<small class="' + (sel.delta > 0 ? 'is-up' : 'is-down') + '">Önceki döneme göre ' + pct(sel.delta, true) + '</small>' : '<small>&nbsp;</small>') + '</div>' +
            '<button type="button" data-tone="red" class="fr-stat-warn' + (state.onlyWarn ? ' is-active' : '') + '" data-fr-onlywarn aria-pressed="' + state.onlyWarn + '"><span>Kontrol</span><strong>' + warnAll + '<small> araç</small></strong><small>' + (state.onlyWarn ? 'Tümünü göster' : (warnAll ? 'Sadece uyarılıları göster' : 'Uyarı yok')) + '</small></button>' +
            '</div>';

        html += '<div class="fr-layout"><section class="fr-list-panel">' +
            '<div class="fr-list-head">' +
            '<div class="fr-seg fr-view-seg" role="group" aria-label="Görünüm">' +
            '<button type="button" data-fr-view="plaka" class="' + (out.view === 'plaka' ? 'is-active' : '') + '" aria-pressed="' + (out.view === 'plaka') + '">Plaka listesi</button>' +
            '<button type="button" data-fr-view="arabaci" class="' + (out.view === 'arabaci' ? 'is-active' : '') + '" aria-pressed="' + (out.view === 'arabaci') + '">Arabacıya göre</button>' +
            '</div>' +
            '<div class="fr-list-actions">' +
            '<button type="button" data-fr-all="1">Tümünü seç</button><button type="button" data-fr-all="0">Hiçbiri</button>' +
            (out.view === 'plaka'
                ? '<button type="button" data-fr-vexpand>' + (Object.keys(state.openV).length ? 'Fişleri kapat' : 'Tüm fişleri aç') + '</button>'
                : '<button type="button" data-fr-expand>' + (Object.keys(state.open).length ? 'Hepsini kapat' : 'Hepsini aç') + '</button>') +
            '</div></div>';

        if (!state.items.length) {
            html += '<div class="fr-state">' + (state.onlyWarn ? 'Uyarılı araç yok.' : state.fuel.length ? 'Filtreye uyan kayıt yok.' : esc(state.period.label) + ' için yakıt kaydı yok.') + '</div>';
        } else {
            html += out.view === 'plaka' ? renderPlates(total) : renderOwners();
        }
        html += '</section>' + outputPanel(sel) + '</div>';
        host.innerHTML = html;
    }

    function sortHead(key, label, cls) {
        var on = state.sort.key === key;
        return '<button type="button" class="fr-sorth' + (cls ? ' ' + cls : '') + (on ? ' is-sorted' : '') + '" data-fr-sortkey="' + key + '" aria-label="' + esc(label) + ' sütununa göre sırala">' +
            esc(label) + '<i aria-hidden="true">' + (on ? (state.sort.dir > 0 ? '▲' : '▼') : '') + '</i></button>';
    }

    function renderPlates(total) {
        var html = '<div class="fr-ptable" role="table" aria-label="Plaka bazlı yakıt listesi">' +
            '<div class="fr-prow fr-phead" role="row"><span></span>' +
            sortHead('plaka', 'Plaka / Şoför') + sortHead('sirket', 'Şirket') + sortHead('count', 'Fiş', 'n') + sortHead('liters', 'Litre', 'n') +
            sortHead('avg', '₺/L', 'n') + sortHead('cost', 'Tutar', 'n') + sortHead('delta', 'Önceki dönem', 'n') + sortHead('warn', 'Kontrol', 'c') + '<span></span></div>';
        var groups = {};
        sortItems(state.items, true).forEach(function (it) { (groups[it.v.mulkiyet] || (groups[it.v.mulkiyet] = [])).push(it); });
        ['ÖZMAL', 'TAŞERON', 'DİĞER'].forEach(function (type) {
            var list = groups[type];
            if (!list) return;
            var sel = list.filter(isSelected);
            var gt = sumItems(list);
            var allOn = sel.length === list.length, someOn = sel.length > 0;
            html += '<div class="fr-pgroup" data-type="' + type + '" role="row">' +
                '<label class="fr-check"><input type="checkbox" data-fr-group-check="' + type + '"' + (allOn ? ' checked' : '') + (someOn && !allOn ? ' data-indeterminate="1"' : '') + ' aria-label="' + TYPE_LABEL[type] + ' araçlarının hepsi"></label>' +
                '<span class="fr-pg-label"><strong>' + TYPE_LABEL[type] + '</strong><small>' + (sel.length !== list.length ? sel.length + ' / ' : '') + list.length + ' araç</small></span>' +
                '<span class="fr-pg-num">' + gt.count + '</span>' +
                '<span class="fr-pg-num">' + lt(gt.liters) + '</span><span class="fr-pg-num">' + (gt.avg ? num2(gt.avg) : '') + '</span><span class="fr-pg-num is-cost">' + tl(gt.cost) + '</span>' +
                '<span class="fr-pg-share">' + (total.cost > 0 ? 'Pay ' + pct(gt.cost / total.cost) : '') + (gt.delta != null ? '<b class="' + (gt.delta > 0.001 ? 'is-up' : gt.delta < -0.001 ? 'is-down' : '') + '">' + pct(gt.delta, true) + '</b>' : '') + '</span>' +
                '<span class="fr-pwarn">' + (gt.warn ? '<b>' + gt.warn + '</b>' : '') + '</span><span></span></div>';
            list.forEach(function (it) { html += plateRow(it); });
        });
        return html + '</div>';
    }

    function plateRow(it) {
        var on = isSelected(it);
        var open = !!state.openV[it.pk];
        var v = it.v;
        var delta = '';
        if (it.prev) {
            delta = '<span class="fr-pdelta"><small>' + (it.prev.cost ? tl(it.prev.cost) : '—') + '</small>' +
                (it.delta != null ? '<b class="' + (it.delta > 0.001 ? 'is-up' : it.delta < -0.001 ? 'is-down' : '') + '">' + pct(it.delta, true) + '</b>' : (it.totals.cost ? '<b class="is-new">yeni</b>' : '')) + '</span>';
        } else delta = '<span class="fr-pdelta"><small>—</small></span>';
        var html = '<div class="fr-prow' + (on ? '' : ' is-off') + (open ? ' is-open' : '') + '" data-fr-item="' + esc(it.pk) + '" role="row">' +
            '<label class="fr-check"><input type="checkbox" data-fr-item-check' + (on ? ' checked' : '') + ' aria-label="' + esc(v.plaka) + ' çıktıya dahil"></label>' +
            '<button type="button" class="fr-pid" data-fr-vtoggle aria-expanded="' + open + '"><span class="fr-plate-chip">' + esc(v.plaka) + '</span>' +
            '<small class="' + (v.hasOwner ? '' : 'is-missing') + '">' + esc(v.owner) + '</small></button>' +
            '<span class="fr-pco">' + esc(v.sirket || '—') + (v.sinif ? '<small>' + esc(v.sinif) + '</small>' : '') + '</span>' +
            '<span class="fr-pn" data-label="Fiş">' + it.totals.count + '</span>' +
            '<span class="fr-pn" data-label="Litre">' + lt(it.totals.liters) + '</span>' +
            '<span class="fr-pn" data-label="₺/L">' + (it.avg ? num2(it.avg) : '—') + '</span>' +
            '<span class="fr-pn is-cost" data-label="Tutar">' + tl(it.totals.cost) + '</span>' +
            delta +
            '<span class="fr-pwarn">' + (it.warnCount ? '<b title="' + esc(warnSummary(it).join('\n')) + '">' + it.warnCount + '</b>' : '<i class="is-ok" title="Uyarı yok">✓</i>') + '</span>' +
            '<button type="button" class="fr-pcaret" data-fr-vtoggle aria-label="' + esc(v.plaka) + ' fişlerini ' + (open ? 'kapat' : 'aç') + '"><span class="fr-caret" aria-hidden="true"></span></button>' +
            '</div>';
        if (open) html += receiptsBlock(it);
        return html;
    }

    function receiptsBlock(it) {
        var html = '<div class="fr-precs">';
        if (it.warns.length) html += '<div class="fr-pnotes">' + it.warns.map(function (w) { return '<span>⚠ ' + esc(w) + '</span>'; }).join('') + '</div>';
        if (!it.records.length) return html + '<div class="fr-state">Bu dönemde yakıt kaydı yok.</div></div>';
        html += '<table class="fr-history"><thead><tr><th>#</th><th class="l">Tarih</th><th>Litre</th><th>Birim fiyat</th><th>Tutar</th><th class="l">Kontrol</th></tr></thead><tbody>' +
            it.records.map(function (r, i) {
                var w = it.recWarns[String(r.id)];
                return '<tr' + (w ? ' class="is-warn"' : '') + '><td>' + (i + 1) + '</td><td class="l">' + fmtDate(r.tarih) + '</td><td>' + num2(r.litre) + '</td><td>' + num2(r.birim_fiyat) + '</td><td>' + num2(r.toplam_tutar) + '</td>' +
                    '<td class="l">' + (w ? w.map(esc).join('<br>') : '<span class="fr-ok">Uygun</span>') + '</td></tr>';
            }).join('') +
            '</tbody><tfoot><tr><td></td><td class="l">' + it.totals.count + ' fiş</td><td>' + num2(it.totals.liters) + '</td><td>' + (it.avg ? num2(it.avg) : '—') + '</td><td>' + num2(it.totals.cost) + '</td><td></td></tr></tfoot></table>';
        return html + '</div>';
    }

    function renderOwners() {
        var html = '<div class="fr-sorts fr-owner-sorts"><span>Hızlı sırala</span>' +
            '<button type="button" data-fr-sort="az">A → Z</button>' +
            '<button type="button" data-fr-sort="type">Özmal önce</button>' +
            '<button type="button" data-fr-sort="cost">Tutar ↓</button>' +
            '<button type="button" data-fr-sort="liters">Litre ↓</button>' +
            '<button type="button" data-fr-sort="selected">Seçilenler üste</button>' +
            '<small>Tutup sürükle ya da oklarla sırala; "Arabacı" gruplu çıktı bu sırayla alınır.</small></div>';
        html += '<ol class="fr-owners">';
        state.owners.forEach(function (o, idx) {
            var on = ownerOn(o);
            var t = ownerTotals(o, true);
            var all = ownerTotals(o, false);
            var open = !!state.open[o.key];
            var partial = on && t.vehicles && t.vehicles < o.vehicles.length;
            var plates = o.vehicles.map(function (it) { return it.v.plaka; });
            html += '<li class="fr-owner' + (on ? '' : ' is-off') + (open ? ' is-open' : '') + '" data-fr-owner="' + esc(o.key) + '" draggable="true">' +
                '<div class="fr-owner-row">' +
                '<span class="fr-grip" title="Sürükle" aria-hidden="true"></span>' +
                '<span class="fr-no">' + (idx + 1) + '</span>' +
                '<label class="fr-check"><input type="checkbox" data-fr-owner-check ' + (on ? 'checked' : '') + ' aria-label="' + esc(o.name) + ' rapora dahil"></label>' +
                '<button type="button" class="fr-owner-name" data-fr-toggle aria-expanded="' + open + '"><span class="fr-caret" aria-hidden="true"></span><strong>' + esc(o.name) + '</strong>' + ownerBadge(o.mulkiyet) +
                '<small>' + (partial ? t.vehicles + ' / ' : '') + o.vehicles.length + ' araç</small>' +
                '<span class="fr-owner-plates">' + plates.slice(0, 4).map(function (p) { return '<em>' + esc(p) + '</em>'; }).join('') + (plates.length > 4 ? '<em>+' + (plates.length - 4) + '</em>' : '') + '</span></button>' +
                '<span class="fr-num"><small>Litre</small>' + lt(on ? t.liters : all.liters) + '</span>' +
                '<span class="fr-num is-cost"><small>Tutar</small>' + tl(on ? t.cost : all.cost) + '</span>' +
                '<span class="fr-move"><button type="button" data-fr-move="-1" title="Yukarı" aria-label="Yukarı taşı">▲</button><button type="button" data-fr-move="1" title="Aşağı" aria-label="Aşağı taşı">▼</button><button type="button" data-fr-move="top" title="En başa al" aria-label="En başa al">⤒</button></span>' +
                '</div>';
            if (open) {
                html += '<ol class="fr-vehicles">';
                o.vehicles.forEach(function (it, vi) {
                    var von = vehicleOn(it);
                    html += '<li class="fr-vehicle' + (von ? '' : ' is-off') + '" data-fr-vehicle="' + esc(it.pk) + '" draggable="true">' +
                        '<span class="fr-grip" aria-hidden="true"></span><span class="fr-no">' + (vi + 1) + '</span>' +
                        '<label class="fr-check"><input type="checkbox" data-fr-vehicle-check ' + (von ? 'checked' : '') + ' aria-label="' + esc(it.v.plaka) + ' rapora dahil"></label>' +
                        '<span class="fr-plate-chip">' + esc(it.v.plaka) + '</span>' +
                        '<span class="fr-company">' + esc(it.v.sirket || '—') + '</span>' +
                        '<span class="fr-num"><small>Fiş</small>' + it.totals.count + '</span>' +
                        '<span class="fr-num"><small>Litre</small>' + lt(it.totals.liters) + '</span>' +
                        '<span class="fr-num is-cost"><small>Tutar</small>' + tl(it.totals.cost) + '</span>' +
                        '<span class="fr-move"><button type="button" data-fr-vmove="-1" aria-label="Yukarı taşı">▲</button><button type="button" data-fr-vmove="1" aria-label="Aşağı taşı">▼</button></span>' +
                        '</li>';
                });
                html += '</ol>';
            }
            html += '</li>';
        });
        return html + '</ol>';
    }

    function chip(name, value, label, type) {
        var on = type === 'checkbox' ? !!out.cols[value] : out[name] === value;
        return '<label class="fr-chip' + (on ? ' is-active' : '') + '"><input type="' + (type || 'radio') + '" ' +
            (type === 'checkbox' ? 'data-fr-col="' + value + '"' : 'name="fr-' + name + '" value="' + value + '" data-fr-set="' + name + '"') +
            (on ? ' checked' : '') + '><span>' + esc(label) + '</span></label>';
    }
    function optionBox(key, label) {
        return '<label class="fr-option"><input type="checkbox" data-fr-opt="' + key + '"' + (out[key] ? ' checked' : '') + '> ' + esc(label) + '</label>';
    }

    function outputPanel(sel) {
        var colsDisabled = out.detail === 'fis';
        return '<aside class="fr-output" aria-label="Çıktı ayarları">' +
            '<h3>Çıktı ayarları</h3>' +
            '<div class="fr-set"><span>Gruplama</span><div class="fr-chips">' +
            chip('group', 'tur', 'Özmal / Taşeron') + chip('group', 'arabaci', 'Arabacı') + chip('group', 'sirket', 'Şirket') + chip('group', 'yok', 'Gruplama yok') +
            '</div></div>' +
            '<div class="fr-set"><span>Detay</span><div class="fr-chips">' +
            chip('detail', 'grup', 'Sadece toplamlar') + chip('detail', 'ozet', 'Araç araç') + chip('detail', 'fis', 'Fiş fiş') +
            '</div></div>' +
            '<div class="fr-set"><span>Sütunlar' + (colsDisabled ? ' <em>(fiş fiş çıktıda: şoför, şirket ve kontrol notu)</em>' : '') + '</span><div class="fr-chips">' +
            COLS.map(function (c) { return chip('cols', c[0], c[1], 'checkbox'); }).join('') +
            '</div></div>' +
            '<div class="fr-set"><span>Seçenekler</span><div class="fr-options">' +
            optionBox('ozmalFirst', 'Özmal araçlar önce') + optionBox('subtotals', 'Grup ara toplamları') + optionBox('pageBreak', 'Her grup yeni sayfada') +
            optionBox('landscape', 'Yatay sayfa') + optionBox('signature', 'İmza alanı (Hazırlayan / Kontrol / Onay)') +
            '</div></div>' +
            '<label class="fr-set"><span>Rapor notu</span><textarea data-fr-note rows="2" placeholder="Çıktının başında görünür (isteğe bağlı)">' + esc(out.note) + '</textarea></label>' +
            '<p class="fr-note"><b>' + sel.vehicles + ' araç · ' + sel.count + ' fiş · ' + tl(sel.cost) + '</b> çıktıya girecek. Araç sırası listedeki sıralamayı izler.</p>' +
            '<button type="button" class="btn-primary fr-print" data-fr-preview><i data-lucide="eye"></i><span>Önizle ve yazdır</span></button>' +
            '<button type="button" class="btn-secondary fr-excel" data-fr-excel><i data-lucide="sheet"></i><span>Excel indir</span></button>' +
            '<div class="fr-resets"><button type="button" class="fr-reset" data-fr-reset>Sıralama ve seçimi sıfırla</button><button type="button" class="fr-reset" data-fr-print-reset>Çıktı ayarlarını sıfırla</button></div>' +
            '</aside>';
    }

    function rerender() {
        render();
        var host = document.getElementById('fr-body');
        if (host) host.querySelectorAll('[data-indeterminate]').forEach(function (el) { el.indeterminate = true; });
        if (window.lucide) window.lucide.createIcons();
    }

    function moveOwner(key, delta) {
        var i = state.owners.findIndex(function (o) { return o.key === key; });
        if (i < 0) return;
        var j = delta === 'top' ? 0 : Math.max(0, Math.min(state.owners.length - 1, i + delta));
        if (i === j) return;
        var item = state.owners.splice(i, 1)[0];
        state.owners.splice(j, 0, item);
        persistOrder();
        rerender();
    }
    function moveVehicle(ownerKey, pk, delta) {
        var o = state.owners.find(function (x) { return x.key === ownerKey; });
        if (!o) return;
        var i = o.vehicles.findIndex(function (it) { return it.pk === pk; });
        var j = Math.max(0, Math.min(o.vehicles.length - 1, i + delta));
        if (i < 0 || i === j) return;
        var item = o.vehicles.splice(i, 1)[0];
        o.vehicles.splice(j, 0, item);
        persistOrder();
        rerender();
    }
    function quickSort(kind) {
        state.owners.sort(function (a, b) {
            if (kind === 'az') return a.name.localeCompare(b.name, 'tr');
            if (kind === 'type') return TYPE_ORDER[a.mulkiyet] - TYPE_ORDER[b.mulkiyet] || a.name.localeCompare(b.name, 'tr');
            if (kind === 'selected') return (ownerOn(b) ? 1 : 0) - (ownerOn(a) ? 1 : 0);
            var ta = ownerTotals(a, false), tb = ownerTotals(b, false);
            return kind === 'liters' ? tb.liters - ta.liters : tb.cost - ta.cost;
        });
        persistOrder();
        rerender();
    }

    // ---------- Çıktı verisi ----------
    // Seçili araçları çıktı ayarındaki gruplamaya göre sıralı gruplar hâlinde verir.
    function outputGroups() {
        var groups = [];
        if (out.group === 'arabaci') {
            var owners = state.owners.slice();
            if (out.ozmalFirst) owners = owners.map(function (o, i) { return { o: o, i: i }; }).sort(function (a, b) { return TYPE_ORDER[a.o.mulkiyet] - TYPE_ORDER[b.o.mulkiyet] || a.i - b.i; }).map(function (x) { return x.o; });
            owners.forEach(function (o) {
                var vs = selectedVehicles(o);
                if (vs.length) groups.push({ title: o.name, sub: TYPE_LABEL[o.mulkiyet], items: vs });
            });
            return groups;
        }
        var sel = sortItems(state.items.filter(isSelected), out.ozmalFirst || out.group === 'tur');
        if (out.group === 'yok') return sel.length ? [{ title: '', sub: '', items: sel }] : [];
        var map = {}, order = [];
        sel.forEach(function (it) {
            var k = out.group === 'tur' ? it.v.mulkiyet : (it.v.sirket || '—');
            if (!map[k]) { map[k] = []; order.push(k); }
            map[k].push(it);
        });
        if (out.group === 'tur') order.sort(function (a, b) { return TYPE_ORDER[a] - TYPE_ORDER[b]; });
        else order.sort(function (a, b) { return a === '—' ? 1 : b === '—' ? -1 : a.localeCompare(b, 'tr'); });
        order.forEach(function (k) {
            groups.push({ title: out.group === 'tur' ? TYPE_LABEL[k] : (k === '—' ? 'Şirket girilmemiş' : k), sub: out.group === 'tur' ? '' : 'Şirket', items: map[k] });
        });
        return groups;
    }

    function activeCols() {
        return COLS.filter(function (c) {
            if (!out.cols[c[0]]) return false;
            if (c[0] === 'owner' && out.group === 'arabaci') return false;
            if (c[0] === 'sirket' && out.group === 'sirket') return false;
            if ((c[0] === 'prev' || c[0] === 'delta') && !state.prev) return false;
            return true;
        }).map(function (c) { return c[0]; });
    }

    var NUM_COLS = { count: 1, liters: 1, avg: 1, cost: 1, prev: 1, delta: 1, share: 1 };
    function cellText(key, it, grandCost) {
        switch (key) {
            case 'owner': return it.v.owner;
            case 'sirket': return it.v.sirket || '—';
            case 'sinif': return it.v.sinif || '—';
            case 'count': return String(it.totals.count);
            case 'liters': return num2(it.totals.liters);
            case 'avg': return it.avg ? num2(it.avg) : '—';
            case 'cost': return num2(it.totals.cost);
            case 'prev': return it.prev ? num2(it.prev.cost) : '—';
            case 'delta': return it.delta != null ? pct(it.delta, true) : '—';
            case 'share': return grandCost > 0 ? pct(it.totals.cost / grandCost) : '—';
            case 'warn': return warnSummary(it).join('; ');
            default: return '';
        }
    }
    function sumText(key, t, grandCost) {
        switch (key) {
            case 'count': return String(t.count);
            case 'liters': return num2(t.liters);
            case 'avg': return t.avg ? num2(t.avg) : '—';
            case 'cost': return num2(t.cost);
            case 'prev': return t.hasPrev ? num2(t.prevCost) : '—';
            case 'delta': return t.delta != null ? pct(t.delta, true) : '—';
            case 'share': return grandCost > 0 ? pct(t.cost / grandCost) : '—';
            default: return '';
        }
    }
    function colLabel(key) {
        var c = COLS.filter(function (x) { return x[0] === key; })[0];
        return { liters: 'Litre', avg: 'Ort. ₺/L', cost: 'Tutar (TL)', prev: 'Önceki dön. (TL)', delta: 'Değişim', share: 'Pay', count: 'Fiş', warn: 'Kontrol notu' }[key] || (c ? c[1] : key);
    }
    function filterText() {
        var parts = [];
        if (state.mulkiyet !== 'TÜMÜ') parts.push(TYPE_LABEL[state.mulkiyet]);
        if (state.sirket) parts.push(state.sirket);
        if (state.q.trim()) parts.push('Arama: ' + state.q.trim());
        if (state.onlyWarn) parts.push('Sadece uyarılı araçlar');
        return parts.join(' · ');
    }

    // ---------- Yazdırma ----------
    function buildPrintHtml() {
        var groups = outputGroups();
        if (!groups.length) return null;
        var b = window.CompanyBranding;
        var allItems = [];
        groups.forEach(function (g) { allItems.push.apply(allItems, g.items); });
        var grand = sumItems(allItems);
        var cols = activeCols();
        var grouped = out.group !== 'yok';
        var body = '';

        if (out.detail === 'grup') {
            var gcols = cols.filter(function (k) { return NUM_COLS[k]; });
            body = '<table><thead><tr><th class="c">#</th><th class="l">' + (grouped ? ({ tur: 'Tür', arabaci: 'Arabacı', sirket: 'Şirket' }[out.group]) : 'Kapsam') + '</th><th>Araç</th>' +
                gcols.map(function (k) { return '<th>' + esc(colLabel(k)) + '</th>'; }).join('') + '</tr></thead><tbody>' +
                groups.map(function (g, i) {
                    var t = sumItems(g.items);
                    return '<tr><td class="c">' + (i + 1) + '</td><td class="l b">' + esc(g.title || 'Tüm araçlar') + (g.sub && out.group === 'arabaci' ? ' <small>' + esc(g.sub) + '</small>' : '') + '</td><td>' + t.vehicles + '</td>' +
                        gcols.map(function (k) { return '<td' + (k === 'cost' ? ' class="b"' : '') + '>' + sumText(k, t, grand.cost) + '</td>'; }).join('') + '</tr>';
                }).join('') + '</tbody><tfoot><tr><td></td><td class="l">Genel toplam</td><td>' + grand.vehicles + '</td>' +
                gcols.map(function (k) { return '<td>' + sumText(k, grand, grand.cost) + '</td>'; }).join('') + '</tr></tfoot></table>';
        } else {
            body = groups.map(function (g, gi) {
                var t = sumItems(g.items);
                var head = grouped ? '<div class="grp-head"><h2>' + esc(g.title) + (g.sub && out.group === 'arabaci' ? ' <small>' + esc(g.sub) + '</small>' : '') +
                    ' <small>· ' + t.vehicles + ' araç · ' + t.count + ' fiş · ' + num2(t.liters) + ' L</small></h2><b>' + num2(t.cost) + ' TL</b></div>' : '';
                var table = out.detail === 'fis' ? fisTable(g, t) : summaryTable(g, t, cols, grand.cost);
                return '<section class="grp' + (out.pageBreak && gi > 0 ? ' brk' : '') + '">' + head + table + '</section>';
            }).join('');
        }

        var title = 'Yakıt Raporu';
        var ft = filterText();
        var sign = out.signature ? '<div class="sign">' + ['Hazırlayan', 'Kontrol eden', 'Onaylayan'].map(function (s) { return '<div><span>' + s + '</span><i></i><small>Ad Soyad / İmza</small></div>'; }).join('') + '</div>' : '';
        var stats = '<div class="totals"><span>Araç<strong>' + grand.vehicles + '</strong></span><span>Yakıt fişi<strong>' + grand.count + '</strong></span><span>Toplam litre<strong>' + num2(grand.liters) + '</strong></span><span>Ort. birim fiyat<strong>' + (grand.avg ? num2(grand.avg) + ' TL' : '—') + '</strong></span><span>Toplam tutar<strong>' + num2(grand.cost) + ' TL</strong>' +
            (grand.delta != null ? '<em>Önceki dönem: ' + num2(grand.prevCost) + ' TL (' + pct(grand.delta, true) + ')</em>' : '') + '</span></div>';
        var size = out.landscape ? 'A4 landscape' : 'A4 portrait';
        var css = (b ? b.getPrintStyles() : '') +
            '@page{size:' + size + ';margin:11mm}' +
            'body{margin:0;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#0f172a;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
            '@media screen{body{background:#e2e8f0;padding:24px 12px}.sheet{max-width:' + (out.landscape ? '297mm' : '210mm') + ';margin:0 auto;padding:12mm;background:#fff;box-shadow:0 10px 30px rgba(15,23,42,.18);box-sizing:border-box}}' +
            '.meta{display:flex;flex-wrap:wrap;gap:4px 14px;margin:-6px 0 10px;font-size:9px;color:#475569}.meta b{color:#0f172a}' +
            '.note{margin:0 0 12px;padding:7px 10px;border-left:3px solid #ea580c;background:#fff7ed;font-size:10px;white-space:pre-wrap}' +
            '.totals{display:flex;gap:8px;margin:0 0 14px}.totals span{flex:1;padding:7px 10px;border:1px solid #e2e8f0;border-radius:6px;font-size:8.5px;color:#64748b;text-transform:uppercase;letter-spacing:.04em;font-weight:700}.totals strong{display:block;margin-top:2px;font-size:13px;color:#0f172a;letter-spacing:0;text-transform:none}.totals em{display:block;margin-top:2px;font-style:normal;font-size:8px;font-weight:600;text-transform:none;letter-spacing:0}' +
            '.grp{margin:0 0 14px}.grp.brk{break-before:page;page-break-before:always}' +
            '.grp-head{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin-bottom:4px;padding-bottom:3px;border-bottom:1.5px solid #0f172a;break-after:avoid;page-break-after:avoid}' +
            '.grp-head h2{margin:0;font-size:11.5px;font-weight:800}.grp-head h2 small{margin-left:2px;font-size:8.5px;font-weight:600;color:#64748b}.grp-head b{font-size:11px;white-space:nowrap}' +
            'table{width:100%;border-collapse:collapse;font-size:9px;font-variant-numeric:tabular-nums}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}' +
            'th,td{padding:3.5px 6px;border:.5px solid #cbd5e1;text-align:right;white-space:nowrap}' +
            'th{background:#f1f5f9;color:#475569;font-size:7.5px;font-weight:800;text-transform:uppercase;letter-spacing:.04em}' +
            '.l{text-align:left}.c{text-align:center;width:22px}.b{font-weight:700}.w{white-space:normal;text-align:left;color:#b45309;font-size:8px;min-width:110px}td small{color:#64748b;font-weight:600}' +
            '.plate{font-weight:800;letter-spacing:.02em}.own{display:block;font-size:7.5px;font-weight:600;color:#64748b}' +
            'tr.sub td{background:#f8fafc;color:#475569;font-weight:700}tr.first td{border-top:1px solid #94a3b8}tr.wr td{background:#fffbeb}' +
            'tfoot td{background:#f1f5f9;font-weight:800}' +
            '.grand{display:flex;justify-content:flex-end;gap:18px;margin-top:8px;padding-top:6px;border-top:1.5px solid #0f172a;font-size:12px;font-weight:800;break-inside:avoid}' +
            '.sign{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:28px;break-inside:avoid;page-break-inside:avoid}.sign div{display:grid;gap:4px;font-size:9px;color:#475569}.sign span{font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:.05em;font-size:8.5px}.sign i{display:block;height:34px;border-bottom:1px solid #94a3b8}.sign small{font-size:8px}';
        return '<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8"><title>' +
            esc(b ? b.getBrowserTitle(title + ' - ' + state.period.label) : title) + '</title>' + (b ? b.getFaviconLink() : '') +
            '<style>' + css + '</style></head><body><div class="sheet">' +
            (b ? b.getPrintHeader({ title: title, subtitle: 'Dönem: ' + state.period.label }) : '<h1>' + title + '</h1>') +
            '<div class="meta"><span>Dönem: <b>' + esc(state.period.label) + '</b></span>' + (ft ? '<span>Filtre: <b>' + esc(ft) + '</b></span>' : '') +
            (state.medPrice ? '<span>Dönem ort. birim fiyat: <b>' + num2(state.medPrice) + ' TL/L</b></span>' : '') +
            '<span>Düzenlenme: <b>' + new Date().toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + '</b></span></div>' +
            (out.note.trim() ? '<div class="note">' + esc(out.note.trim()) + '</div>' : '') +
            stats + body +
            (out.detail !== 'grup' && groups.length > 1 ? '<div class="grand"><span>Genel toplam · ' + grand.vehicles + ' araç · ' + num2(grand.liters) + ' L</span><span>' + num2(grand.cost) + ' TL</span></div>' : '') +
            sign + (b ? b.getPrintFooter() : '') + '</div></body></html>';
    }

    function summaryTable(g, t, cols, grandCost) {
        return '<table><thead><tr><th class="c">#</th><th class="l">Plaka</th>' +
            cols.map(function (k) { return '<th' + (NUM_COLS[k] ? '' : ' class="l"') + '>' + esc(colLabel(k)) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            g.items.map(function (it, i) {
                return '<tr' + (out.cols.warn && it.warnCount ? ' class="wr"' : '') + '><td class="c">' + (i + 1) + '</td><td class="l plate">' + esc(it.v.plaka) + '</td>' +
                    cols.map(function (k) {
                        var cls = k === 'warn' ? 'w' : NUM_COLS[k] ? (k === 'cost' ? 'b' : '') : 'l';
                        return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(cellText(k, it, grandCost)) + '</td>';
                    }).join('') + '</tr>';
            }).join('') + '</tbody>' +
            (out.subtotals ? '<tfoot><tr><td></td><td class="l">' + (g.title ? esc(g.title) + ' toplamı' : 'Toplam') + '</td>' +
                cols.map(function (k) { return '<td>' + (NUM_COLS[k] ? sumText(k, t, grandCost) : '') + '</td>'; }).join('') + '</tr></tfoot>' : '') +
            '</table>';
    }

    function fisTable(g, t) {
        var showOwner = out.cols.owner && out.group !== 'arabaci';
        var showCo = out.cols.sirket && out.group !== 'sirket';
        var showWarn = !!out.cols.warn;
        var lead = 1 + (showOwner ? 1 : 0) + (showCo ? 1 : 0) + 1; // plaka + şoför + şirket + tarih
        return '<table><thead><tr><th class="l">Plaka</th>' + (showOwner ? '<th class="l">Şoför / Firma</th>' : '') + (showCo ? '<th class="l">Şirket</th>' : '') +
            '<th class="l">Tarih</th><th>Litre</th><th>Birim (TL)</th><th>Tutar (TL)</th>' + (showWarn ? '<th class="l">Kontrol notu</th>' : '') + '</tr></thead><tbody>' +
            g.items.map(function (it) {
                var first = '<td class="l plate">' + esc(it.v.plaka) + '</td>' + (showOwner ? '<td class="l">' + esc(it.v.owner) + '</td>' : '') + (showCo ? '<td class="l">' + esc(it.v.sirket || '—') + '</td>' : '');
                var blank = '<td class="l"></td>' + (showOwner ? '<td></td>' : '') + (showCo ? '<td></td>' : '');
                if (!it.records.length) return '<tr class="first">' + first + '<td class="l">Yakıt kaydı yok</td><td>0,00</td><td>—</td><td>0,00</td>' + (showWarn ? '<td class="w">' + esc(it.warns.join('; ')) + '</td>' : '') + '</tr>';
                return it.records.map(function (r, ri) {
                    var w = (it.recWarns[String(r.id)] || []).slice();
                    if (ri === 0) w = it.warns.concat(w);
                    return '<tr class="' + (ri === 0 ? 'first' : '') + (showWarn && w.length ? ' wr' : '') + '">' + (ri === 0 ? first : blank) +
                        '<td class="l">' + fmtDate(r.tarih) + '</td><td>' + num2(r.litre) + '</td><td>' + num2(r.birim_fiyat) + '</td><td>' + num2(r.toplam_tutar) + '</td>' +
                        (showWarn ? '<td class="w">' + esc(w.join('; ')) + '</td>' : '') + '</tr>';
                }).join('') + (it.records.length > 1 ? '<tr class="sub"><td class="l" colspan="' + lead + '">' + esc(it.v.plaka) + ' toplamı · ' + it.totals.count + ' fiş</td><td>' + num2(it.totals.liters) + '</td><td>' + (it.avg ? num2(it.avg) : '') + '</td><td>' + num2(it.totals.cost) + '</td>' + (showWarn ? '<td></td>' : '') + '</tr>' : '');
            }).join('') + '</tbody>' +
            (out.subtotals ? '<tfoot><tr><td class="l" colspan="' + lead + '">' + (g.title ? esc(g.title) + ' toplamı' : 'Toplam') + ' · ' + t.count + ' fiş</td><td>' + num2(t.liters) + '</td><td>' + (t.avg ? num2(t.avg) : '') + '</td><td>' + num2(t.cost) + '</td>' + (showWarn ? '<td></td>' : '') + '</tr></tfoot>' : '') +
            '</table>';
    }

    // Doğrudan yazdırma (yeni pencere)
    function printReport() {
        var html = buildPrintHtml();
        if (!html) { toast('Yazdırmak için en az bir araç seç', 'warning'); return; }
        var w = window.open('', '_blank');
        if (!w) { toast('Yazdırma penceresi açılamadı (açılır pencere engeli)', 'error'); return; }
        w.document.write(html);
        w.document.close();
        w.focus();
        setTimeout(function () { w.print(); }, 300);
    }

    // Önizleme: sayfa düzeni ekranda görülür, buradan yazdırılır.
    function openPreview() {
        var html = buildPrintHtml();
        if (!html) { toast('Önizleme için en az bir araç seç', 'warning'); return; }
        closePreview();
        var groups = outputGroups();
        var n = 0;
        groups.forEach(function (g) { n += g.items.length; });
        var wrap = document.createElement('div');
        wrap.className = 'fr-preview';
        wrap.setAttribute('role', 'dialog');
        wrap.setAttribute('aria-modal', 'true');
        wrap.setAttribute('aria-label', 'Yakıt raporu önizleme');
        wrap.innerHTML = '<div class="fr-preview-bar"><div><strong>Önizleme</strong><small>' + esc(state.period.label) + ' · ' + n + ' araç · ' +
            ({ grup: 'Sadece toplamlar', ozet: 'Araç araç', fis: 'Fiş fiş' }[out.detail]) + ' · ' + (out.landscape ? 'Yatay' : 'Dikey') + '</small></div>' +
            '<div class="fr-preview-actions"><button type="button" class="btn-secondary" data-fr-pv-window><i data-lucide="external-link"></i><span>Yeni sekmede aç</span></button>' +
            '<button type="button" class="btn-primary" data-fr-pv-print><i data-lucide="printer"></i><span>Yazdır</span></button>' +
            '<button type="button" class="fr-icon-btn" data-fr-pv-close aria-label="Önizlemeyi kapat"><i data-lucide="x"></i></button></div></div>' +
            '<iframe class="fr-preview-frame" title="Yazdırma önizlemesi"></iframe>';
        document.body.appendChild(wrap);
        document.documentElement.classList.add('fr-preview-lock');
        var frame = wrap.querySelector('iframe');
        frame.srcdoc = html;
        wrap.addEventListener('click', function (e) {
            if (e.target.closest('[data-fr-pv-close]')) closePreview();
            else if (e.target.closest('[data-fr-pv-window]')) printReport();
            else if (e.target.closest('[data-fr-pv-print]')) {
                try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (err) { printReport(); }
            }
        });
        if (window.lucide) window.lucide.createIcons();
        var btn = wrap.querySelector('[data-fr-pv-print]');
        if (btn) btn.focus();
    }
    function closePreview() {
        var el = document.querySelector('.fr-preview');
        if (el) el.remove();
        document.documentElement.classList.remove('fr-preview-lock');
    }

    function exportExcel() {
        var groups = outputGroups();
        if (!groups.length) { toast('Excel için en az bir araç seç', 'warning'); return; }
        var ensure = window.ensureXLSX ? window.ensureXLSX() : Promise.resolve(window.XLSX);
        ensure.then(function (XLSX) {
            XLSX = XLSX || window.XLSX;
            if (!XLSX) { toast('Excel kütüphanesi yüklenemedi', 'error'); return; }
            var all = [];
            groups.forEach(function (g) { all.push.apply(all, g.items); });
            var grandCost = sumItems(all).cost;
            var groupLabel = { tur: 'Tür', arabaci: 'Arabacı', sirket: 'Şirket', yok: '' }[out.group];
            var rows = [];
            if (out.detail === 'grup') {
                groups.forEach(function (g) {
                    var t = sumItems(g.items);
                    var row = {};
                    row[groupLabel || 'Kapsam'] = g.title || 'Tüm araçlar';
                    row['Araç'] = t.vehicles; row['Fiş'] = t.count; row['Litre'] = round2(t.liters); row['Ort. birim fiyat'] = round2(t.avg); row['Tutar'] = round2(t.cost);
                    if (state.prev) { row['Önceki dönem'] = round2(t.prevCost); row['Değişim %'] = t.delta != null ? round2(t.delta * 100) : ''; }
                    rows.push(row);
                });
            } else {
                groups.forEach(function (g) {
                    g.items.forEach(function (it) {
                        var base = {};
                        if (groupLabel) base[groupLabel] = g.title;
                        base['Plaka'] = it.v.plaka; base['Tür'] = TYPE_LABEL[it.v.mulkiyet]; base['Şoför / Firma'] = it.v.owner; base['Şirket'] = it.v.sirket; base['Araç sınıfı'] = it.v.sinif;
                        if (out.detail === 'fis') {
                            if (!it.records.length) rows.push(Object.assign({}, base, { 'Tarih': '', 'Litre': 0, 'Birim fiyat': 0, 'Tutar': 0, 'Kontrol notu': it.warns.join('; ') }));
                            it.records.forEach(function (r, ri) {
                                var w = (it.recWarns[String(r.id)] || []).slice();
                                if (ri === 0) w = it.warns.concat(w);
                                rows.push(Object.assign({}, base, { 'Tarih': fmtDate(r.tarih), 'Litre': Number(r.litre) || 0, 'Birim fiyat': Number(r.birim_fiyat) || 0, 'Tutar': Number(r.toplam_tutar) || 0, 'Kontrol notu': w.join('; ') }));
                            });
                        } else {
                            var row = Object.assign({}, base, { 'Fiş': it.totals.count, 'Litre': round2(it.totals.liters), 'Ort. birim fiyat': round2(it.avg), 'Tutar': round2(it.totals.cost) });
                            if (state.prev) { row['Önceki dönem'] = it.prev ? round2(it.prev.cost) : 0; row['Değişim %'] = it.delta != null ? round2(it.delta * 100) : ''; }
                            row['Pay %'] = grandCost > 0 ? round2(it.totals.cost / grandCost * 100) : 0;
                            row['Kontrol notu'] = warnSummary(it).join('; ');
                            rows.push(row);
                        }
                    });
                });
            }
            var sheet = XLSX.utils.aoa_to_sheet([['Yakıt Raporu · ' + state.period.label + (filterText() ? ' · ' + filterText() : '')]]);
            XLSX.utils.sheet_add_json(sheet, rows, { origin: 'A3' });
            var book = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(book, sheet, 'Yakıt');
            XLSX.writeFile(book, 'Yakit_Raporu_' + state.period.key + '.xlsx');
        });
    }
    function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

    // ---------- Olaylar ----------
    function setMode(mode) {
        state.mode = mode === 'aralik' ? 'aralik' : 'ay';
        var root = document.getElementById('fuel-panel-report');
        if (!root) return;
        root.querySelectorAll('[data-fr-mode]').forEach(function (b) {
            var on = b.getAttribute('data-fr-mode') === state.mode;
            b.classList.toggle('is-active', on);
            b.setAttribute('aria-pressed', on);
        });
        var month = root.querySelector('.fr-month'), range = root.querySelector('.fr-range');
        if (month) month.hidden = state.mode !== 'ay';
        if (range) range.hidden = state.mode !== 'aralik';
    }

    var drag = null;
    function bind() {
        var root = document.getElementById('fuel-panel-report');
        if (!root || root.dataset.frBound) return;
        root.dataset.frBound = '1';
        var ayEl = document.getElementById('fr-ay');
        if (ayEl && !ayEl.value) ayEl.value = currentMonth();
        if (ayEl) ayEl.addEventListener('change', load);
        ['fr-start', 'fr-end'].forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.addEventListener('change', function () {
                var s = document.getElementById('fr-start'), e = document.getElementById('fr-end');
                if (s && e && s.value && e.value && s.value <= e.value) load();
            });
        });
        var sirket = document.getElementById('fr-sirket');
        if (sirket) sirket.addEventListener('change', function () { state.sirket = sirket.value; build(); rerender(); });
        var search = document.getElementById('fr-search');
        if (search) search.addEventListener('input', function () { state.q = search.value; build(); rerender(); });
        var only = document.getElementById('fr-only-fueled');
        if (only) only.addEventListener('change', function () { state.onlyFueled = only.checked; build(); rerender(); });

        root.addEventListener('input', function (e) {
            if (e.target.matches('[data-fr-note]')) { out.note = e.target.value.slice(0, 500); savePrint(); }
        });

        root.addEventListener('change', function (e) {
            var t = e.target;
            var ownerEl = t.closest('[data-fr-owner]');
            if (t.matches('[data-fr-owner-check]') && ownerEl) {
                var k = ownerEl.getAttribute('data-fr-owner');
                if (t.checked) delete prefs.offOwners[k]; else prefs.offOwners[k] = 1;
                savePrefs(); rerender();
            } else if (t.matches('[data-fr-vehicle-check]')) {
                var pk = t.closest('[data-fr-vehicle]').getAttribute('data-fr-vehicle');
                if (t.checked) delete prefs.offVehicles[pk]; else prefs.offVehicles[pk] = 1;
                if (t.checked && ownerEl) delete prefs.offOwners[ownerEl.getAttribute('data-fr-owner')];
                savePrefs(); rerender();
            } else if (t.matches('[data-fr-item-check]')) {
                var ipk = t.closest('[data-fr-item]').getAttribute('data-fr-item');
                var item = state.items.find(function (x) { return x.pk === ipk; });
                if (t.checked) { delete prefs.offVehicles[ipk]; if (item) delete prefs.offOwners[item.ownerKey]; }
                else prefs.offVehicles[ipk] = 1;
                savePrefs(); rerender();
            } else if (t.matches('[data-fr-group-check]')) {
                var type = t.getAttribute('data-fr-group-check');
                state.items.forEach(function (it) {
                    if (it.v.mulkiyet !== type) return;
                    if (t.checked) { delete prefs.offVehicles[it.pk]; delete prefs.offOwners[it.ownerKey]; }
                    else prefs.offVehicles[it.pk] = 1;
                });
                savePrefs(); rerender();
            } else if (t.matches('[data-fr-set]')) {
                out[t.getAttribute('data-fr-set')] = t.value; savePrint(); rerender();
            } else if (t.matches('[data-fr-col]')) {
                out.cols[t.getAttribute('data-fr-col')] = t.checked ? 1 : 0; savePrint(); rerender();
            } else if (t.matches('[data-fr-opt]')) {
                out[t.getAttribute('data-fr-opt')] = t.checked; savePrint(); rerender();
            }
        });

        root.addEventListener('click', function (e) {
            var t = e.target;
            var seg = t.closest('[data-fr-owner-filter]');
            if (seg) {
                state.mulkiyet = seg.getAttribute('data-fr-owner-filter');
                root.querySelectorAll('[data-fr-owner-filter]').forEach(function (b) {
                    b.classList.toggle('is-active', b === seg);
                    b.setAttribute('aria-pressed', b === seg);
                });
                build(); rerender(); return;
            }
            var mode = t.closest('[data-fr-mode]');
            if (mode) { setMode(mode.getAttribute('data-fr-mode')); load(); return; }
            var shift = t.closest('[data-fr-shift]');
            if (shift) {
                var ay = document.getElementById('fr-ay');
                if (ay) { ay.value = shiftMonth(ay.value || currentMonth(), Number(shift.getAttribute('data-fr-shift'))); load(); }
                return;
            }
            if (t.closest('[data-fr-refresh]')) { load(); return; }
            if (t.closest('[data-fr-preview]')) { openPreview(); return; }
            if (t.closest('[data-fr-print]')) { printReport(); return; }
            if (t.closest('[data-fr-excel]')) { exportExcel(); return; }
            if (t.closest('[data-fr-onlywarn]')) { state.onlyWarn = !state.onlyWarn; build(); rerender(); return; }
            var view = t.closest('[data-fr-view]');
            if (view) { out.view = view.getAttribute('data-fr-view'); savePrint(); rerender(); return; }
            var sk = t.closest('[data-fr-sortkey]');
            if (sk) {
                var key = sk.getAttribute('data-fr-sortkey');
                if (state.sort.key === key) state.sort.dir = -state.sort.dir;
                else state.sort = { key: key, dir: (key === 'plaka' || key === 'owner' || key === 'sirket') ? 1 : -1 };
                rerender(); return;
            }
            if (t.closest('[data-fr-reset]')) {
                if (!confirm('Kayıtlı sıralama ve seçimler sıfırlansın mı?')) return;
                prefs = { ownerOrder: [], vehicleOrder: {}, offOwners: {}, offVehicles: {} };
                savePrefs(); build(); rerender(); return;
            }
            if (t.closest('[data-fr-print-reset]')) {
                var keepView = out.view;
                out = JSON.parse(JSON.stringify(DEFAULT_PRINT));
                out.view = keepView;
                savePrint(); rerender(); return;
            }
            var all = t.closest('[data-fr-all]');
            if (all) {
                var on = all.getAttribute('data-fr-all') === '1';
                state.items.forEach(function (it) {
                    if (on) { delete prefs.offVehicles[it.pk]; delete prefs.offOwners[it.ownerKey]; }
                    else prefs.offVehicles[it.pk] = 1;
                });
                savePrefs(); rerender(); return;
            }
            if (t.closest('[data-fr-expand]')) {
                if (Object.keys(state.open).length) state.open = {};
                else state.owners.forEach(function (o) { state.open[o.key] = true; });
                rerender(); return;
            }
            if (t.closest('[data-fr-vexpand]')) {
                if (Object.keys(state.openV).length) state.openV = {};
                else state.items.forEach(function (it) { state.openV[it.pk] = true; });
                rerender(); return;
            }
            var vt = t.closest('[data-fr-vtoggle]');
            if (vt) {
                var row = vt.closest('[data-fr-item]');
                var p = row && row.getAttribute('data-fr-item');
                if (p) { if (state.openV[p]) delete state.openV[p]; else state.openV[p] = true; rerender(); }
                return;
            }
            var sort = t.closest('[data-fr-sort]');
            if (sort) { quickSort(sort.getAttribute('data-fr-sort')); return; }
            var ownerEl = t.closest('[data-fr-owner]');
            var mv = t.closest('[data-fr-move]');
            if (mv && ownerEl) {
                var d = mv.getAttribute('data-fr-move');
                moveOwner(ownerEl.getAttribute('data-fr-owner'), d === 'top' ? 'top' : Number(d));
                return;
            }
            var vmv = t.closest('[data-fr-vmove]');
            if (vmv && ownerEl) {
                moveVehicle(ownerEl.getAttribute('data-fr-owner'), vmv.closest('[data-fr-vehicle]').getAttribute('data-fr-vehicle'), Number(vmv.getAttribute('data-fr-vmove')));
                return;
            }
            if (t.closest('[data-fr-toggle]') && ownerEl) {
                var okey = ownerEl.getAttribute('data-fr-owner');
                if (state.open[okey]) delete state.open[okey]; else state.open[okey] = true;
                rerender();
            }
        });

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && document.querySelector('.fr-preview')) { e.preventDefault(); closePreview(); }
        });

        // Sürükle-bırak: arabacılar kendi arasında, araçlar kendi arabacısı içinde.
        root.addEventListener('dragstart', function (e) {
            var v = e.target.closest && e.target.closest('[data-fr-vehicle]');
            var o = e.target.closest && e.target.closest('[data-fr-owner]');
            if (v && o) drag = { type: 'vehicle', owner: o.getAttribute('data-fr-owner'), pk: v.getAttribute('data-fr-vehicle'), el: v };
            else if (o) drag = { type: 'owner', key: o.getAttribute('data-fr-owner'), el: o };
            else return;
            e.stopPropagation();
            drag.el.classList.add('is-dragging');
            try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'fr'); } catch (err) { /* noop */ }
        });
        root.addEventListener('dragend', function () {
            if (drag && drag.el) drag.el.classList.remove('is-dragging');
            root.querySelectorAll('.is-drop-before,.is-drop-after').forEach(function (n) { n.classList.remove('is-drop-before', 'is-drop-after'); });
            drag = null;
        });
        function target(e) {
            if (!drag) return null;
            var el = drag.type === 'vehicle' ? e.target.closest('[data-fr-vehicle]') : e.target.closest('.fr-owners > [data-fr-owner]');
            if (!el || el === drag.el) return null;
            if (drag.type === 'vehicle' && el.closest('[data-fr-owner]').getAttribute('data-fr-owner') !== drag.owner) return null;
            var r = el.getBoundingClientRect();
            return { el: el, after: e.clientY > r.top + r.height / 2 };
        }
        root.addEventListener('dragover', function (e) {
            var tg = target(e);
            if (!tg) return;
            e.preventDefault();
            root.querySelectorAll('.is-drop-before,.is-drop-after').forEach(function (n) { n.classList.remove('is-drop-before', 'is-drop-after'); });
            tg.el.classList.add(tg.after ? 'is-drop-after' : 'is-drop-before');
        });
        root.addEventListener('drop', function (e) {
            var tg = target(e);
            if (!tg) return;
            e.preventDefault();
            if (drag.type === 'owner') {
                var from = state.owners.findIndex(function (o) { return o.key === drag.key; });
                var item = state.owners.splice(from, 1)[0];
                var to = state.owners.findIndex(function (o) { return o.key === tg.el.getAttribute('data-fr-owner'); }) + (tg.after ? 1 : 0);
                state.owners.splice(to, 0, item);
            } else {
                var o = state.owners.find(function (x) { return x.key === drag.owner; });
                var fi = o.vehicles.findIndex(function (it) { return it.pk === drag.pk; });
                var it = o.vehicles.splice(fi, 1)[0];
                var ti = o.vehicles.findIndex(function (x) { return x.pk === tg.el.getAttribute('data-fr-vehicle'); }) + (tg.after ? 1 : 0);
                o.vehicles.splice(ti, 0, it);
            }
            drag = null;
            persistOrder();
            rerender();
        });
    }

    function open(opts) {
        bind();
        opts = opts || {};
        var ayEl = document.getElementById('fr-ay');
        if (opts.ay && ayEl) { ayEl.value = opts.ay; setMode('ay'); }
        if (opts.mulkiyet) {
            var m = opts.mulkiyet === 'ÖZMAL' || opts.mulkiyet === 'TAŞERON' ? opts.mulkiyet : 'TÜMÜ';
            var btn = document.querySelector('[data-fr-owner-filter="' + m + '"]');
            if (btn) btn.click();
        }
        if (state.loaded && state.mode === 'ay' && ayEl && ayEl.value === state.ay && !opts.reload) { rerender(); return Promise.resolve(); }
        return load();
    }

    // Yakıt & KM menüsüne dönüldüğünde açık sekmenin verisini tazele.
    function init() {
        var nav = document.querySelector('#main-nav-buttons button[data-target="module-yakit-km"]');
        if (!nav) return;
        nav.addEventListener('click', function () {
            setTimeout(function () {
                var mod = document.getElementById('module-yakit-km');
                var tab = mod && mod.getAttribute('data-fuel-active');
                if (tab === 'records' && typeof window.fetchYakitlar === 'function') window.fetchYakitlar();
                if (tab === 'report') open({ reload: true });
            }, 0);
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.FuelReport = {
        open: open, reload: load, print: printReport, preview: openPreview, closePreview: closePreview,
        _buildPrintHtml: buildPrintHtml, _state: state, _settings: function () { return out; },
        _test: { analyze: analyze, build: build, outputGroups: outputGroups, sortItems: sortItems, warnSummary: warnSummary, previousPeriod: previousPeriod }
    };
})();
