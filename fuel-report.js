/*
 * Baris.Flow — Yakıt Raporu (Yakıt & KM > Yakıt Raporu)
 * Arabacıları (araç sahibi / şoför) ve araçlarını seçip istediğin sırayla dizip
 * yazdırma ve Excel çıktısı. Yalnızca okur: araclar, soforler, yakit_takip.
 * Sıralama ve seçim bu cihazda hatırlanır.
 */
(function () {
    'use strict';

    var STORE_KEY = 'bf_fuel_report_order_v1';
    var state = {
        ay: '', mulkiyet: 'TÜMÜ', sirket: '', q: '', onlyFueled: true,
        format: 'ozet', pageBreak: false,
        vehicles: [], fuel: [], owners: [], open: {}, loaded: false, request: 0
    };
    var prefs = readPrefs();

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
    function bounds(ay) {
        var p = ay.split('-');
        var last = new Date(Number(p[0]), Number(p[1]), 0).getDate();
        return { start: ay + '-01', end: ay + '-' + String(last).padStart(2, '0') };
    }
    function toast(msg, type) {
        if (typeof window.showToast === 'function') window.showToast(msg, type || 'info');
        else alert(msg);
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

    function load() {
        var host = document.getElementById('fr-body');
        if (!host) return Promise.resolve();
        if (!window.supabaseClient) { host.innerHTML = '<div class="fr-state is-error">Bağlantı hazır değil.</div>'; return Promise.resolve(); }
        var ayEl = document.getElementById('fr-ay');
        if (ayEl && !ayEl.value) ayEl.value = currentMonth();
        state.ay = (ayEl && ayEl.value) || currentMonth();
        var b = bounds(state.ay);
        var request = ++state.request;
        host.innerHTML = '<div class="fr-state"><span class="loading-state-spinner"></span>Yakıt kayıtları hazırlanıyor…</div>';
        var db = window.supabaseClient;
        return Promise.all([
            pages(function () { return db.from('araclar').select('id, plaka, mulkiyet_durumu, sirket, sofor_id, firma_adi').order('id'); }),
            pages(function () { return db.from('soforler').select('id, ad_soyad').order('id'); }),
            pages(function () { return db.from('yakit_takip').select('id, arac_id, tarih, litre, birim_fiyat, toplam_tutar').gte('tarih', b.start).lte('tarih', b.end).order('tarih').order('id'); })
        ]).then(function (res) {
            if (request !== state.request) return;
            var drivers = {};
            res[1].forEach(function (d) { drivers[String(d.id)] = d.ad_soyad; });
            state.vehicles = res[0].map(function (v) {
                var mul = upper(v.mulkiyet_durumu) === 'TAŞERON' ? 'TAŞERON' : (upper(v.mulkiyet_durumu) === 'ÖZMAL' ? 'ÖZMAL' : 'DİĞER');
                var owner = mul === 'TAŞERON'
                    ? (String(v.firma_adi || '').trim() || 'Firma girilmemiş')
                    : (drivers[String(v.sofor_id)] || 'Şoför atanmamış');
                return { id: String(v.id), plaka: v.plaka || '?', mulkiyet: mul, sirket: String(v.sirket || '').trim(), owner: owner };
            });
            state.fuel = res[2];
            state.loaded = true;
            fillCompanySelect();
            build();
            render();
        }).catch(function (err) {
            if (request !== state.request) return;
            host.innerHTML = '<div class="fr-state is-error">Yakıt raporu yüklenemedi: ' + esc(err && err.message || err) + '</div>';
        });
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

    // Arabacı → araç → fiş ağacını kurar, kayıtlı sıralamayı uygular.
    function build() {
        var byVehicle = {};
        state.fuel.forEach(function (r) {
            var k = String(r.arac_id);
            (byVehicle[k] || (byVehicle[k] = [])).push(r);
        });
        var q = upper(state.q).replace(/\s+/g, '');
        var owners = {};
        state.vehicles.forEach(function (v) {
            if (state.mulkiyet !== 'TÜMÜ' && v.mulkiyet !== state.mulkiyet) return;
            if (state.sirket && v.sirket !== state.sirket) return;
            var records = byVehicle[v.id] || [];
            if (state.onlyFueled && !records.length) return;
            if (q && (plateKey(v.plaka) + upper(v.owner).replace(/\s+/g, '')).indexOf(q) === -1) return;
            var key = v.mulkiyet + '|' + upper(v.owner);
            var o = owners[key] || (owners[key] = { key: key, name: v.owner, mulkiyet: v.mulkiyet, vehicles: [] });
            var t = { count: records.length, liters: 0, cost: 0 };
            records.forEach(function (r) { t.liters += Number(r.litre) || 0; t.cost += Number(r.toplam_tutar) || 0; });
            o.vehicles.push({ v: v, records: records, totals: t, pk: plateKey(v.plaka) });
        });
        var list = Object.values(owners);
        var rank = {};
        prefs.ownerOrder.forEach(function (k, i) { rank[k] = i; });
        list.sort(function (a, b) {
            var ra = rank[a.key] != null ? rank[a.key] : 1e6, rb = rank[b.key] != null ? rank[b.key] : 1e6;
            return ra - rb || a.name.localeCompare(b.name, 'tr');
        });
        list.forEach(function (o) {
            var order = prefs.vehicleOrder[o.key] || [];
            var vr = {};
            order.forEach(function (p, i) { vr[p] = i; });
            o.vehicles.sort(function (a, b) {
                var ra = vr[a.pk] != null ? vr[a.pk] : 1e6, rb = vr[b.pk] != null ? vr[b.pk] : 1e6;
                return ra - rb || String(a.v.plaka).localeCompare(String(b.v.plaka), 'tr', { numeric: true });
            });
        });
        state.owners = list;
    }

    function ownerOn(o) { return !prefs.offOwners[o.key]; }
    function vehicleOn(item) { return !prefs.offVehicles[item.pk]; }
    function selectedVehicles(o) { return ownerOn(o) ? o.vehicles.filter(vehicleOn) : []; }
    function ownerTotals(o, onlySelected) {
        var t = { count: 0, liters: 0, cost: 0, vehicles: 0 };
        (onlySelected ? selectedVehicles(o) : o.vehicles).forEach(function (it) {
            t.count += it.totals.count; t.liters += it.totals.liters; t.cost += it.totals.cost; t.vehicles++;
        });
        return t;
    }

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
        return '<span class="fr-owner-type ' + (m === 'ÖZMAL' ? 'is-ozmal' : m === 'TAŞERON' ? 'is-taseron' : 'is-other') + '">' + (m === 'ÖZMAL' ? 'Özmal' : m === 'TAŞERON' ? 'Taşeron' : 'Diğer') + '</span>';
    }

    function render() {
        var host = document.getElementById('fr-body');
        if (!host || !state.loaded) return;
        var sel = { owners: 0, vehicles: 0, count: 0, liters: 0, cost: 0 };
        state.owners.forEach(function (o) {
            var t = ownerTotals(o, true);
            if (t.vehicles) sel.owners++;
            sel.vehicles += t.vehicles; sel.count += t.count; sel.liters += t.liters; sel.cost += t.cost;
        });

        var html = '<div class="fr-stats">' +
            '<div data-tone="violet"><span>Arabacı</span><strong>' + sel.owners + '<small> / ' + state.owners.length + '</small></strong></div>' +
            '<div data-tone="blue"><span>Araç</span><strong>' + sel.vehicles + '</strong></div>' +
            '<div data-tone="amber"><span>Litre</span><strong>' + lt(sel.liters) + '</strong><small>' + sel.count + ' fiş</small></div>' +
            '<div data-tone="green"><span>Tutar</span><strong>' + tl(sel.cost) + '</strong></div>' +
            '</div>';

        html += '<div class="fr-layout"><section class="fr-list-panel">' +
            '<div class="fr-list-head"><div><h3>Rapor sırası</h3><p>Tik ile seç, tutup sürükle ya da oklarla sırala. Çıktı bu sırayla alınır.</p></div>' +
            '<div class="fr-list-actions">' +
            '<button type="button" data-fr-all="1">Tümünü seç</button><button type="button" data-fr-all="0">Hiçbiri</button>' +
            '<button type="button" data-fr-expand>' + (Object.keys(state.open).length ? 'Hepsini kapat' : 'Hepsini aç') + '</button>' +
            '</div></div>';

        if (!state.owners.length) {
            html += '<div class="fr-state">' + (state.fuel.length ? 'Filtreye uyan kayıt yok.' : esc(monthLabel(state.ay)) + ' için yakıt kaydı yok.') + '</div>';
        } else {
            html += '<ol class="fr-owners">';
            state.owners.forEach(function (o, idx) {
                var on = ownerOn(o);
                var t = ownerTotals(o, true);
                var all = ownerTotals(o, false);
                var open = !!state.open[o.key];
                var partial = on && t.vehicles && t.vehicles < o.vehicles.length;
                html += '<li class="fr-owner' + (on ? '' : ' is-off') + (open ? ' is-open' : '') + '" data-fr-owner="' + esc(o.key) + '" draggable="true">' +
                    '<div class="fr-owner-row">' +
                    '<span class="fr-grip" title="Sürükle" aria-hidden="true"></span>' +
                    '<span class="fr-no">' + (idx + 1) + '</span>' +
                    '<label class="fr-check"><input type="checkbox" data-fr-owner-check ' + (on ? 'checked' : '') + ' aria-label="' + esc(o.name) + ' rapora dahil"></label>' +
                    '<button type="button" class="fr-owner-name" data-fr-toggle aria-expanded="' + open + '"><span class="fr-caret" aria-hidden="true"></span><strong>' + esc(o.name) + '</strong>' + ownerBadge(o.mulkiyet) +
                    '<small>' + (partial ? t.vehicles + ' / ' : '') + o.vehicles.length + ' araç</small></button>' +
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
                            '<span class="fr-plate">' + esc(it.v.plaka) + '</span>' +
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
            html += '</ol>';
        }
        html += '</section>' + outputPanel() + '</div>';
        host.innerHTML = html;
    }

    function outputPanel() {
        function opt(v, label, desc) {
            return '<label class="fr-format' + (state.format === v ? ' is-active' : '') + '"><input type="radio" name="fr-format" value="' + v + '"' + (state.format === v ? ' checked' : '') + '><span><b>' + label + '</b><small>' + desc + '</small></span></label>';
        }
        return '<aside class="fr-output">' +
            '<h3>Çıktı</h3>' +
            '<div class="fr-formats">' +
            opt('ozet', 'Araç toplamları', 'Her arabacının altında araç araç fiş, litre, tutar') +
            opt('detay', 'Fiş fiş detay', 'Her yakıt alımı tarihiyle tek tek') +
            opt('arabaci', 'Sadece arabacı toplamı', 'Tek tablo: arabacı başına toplam') +
            '</div>' +
            '<label class="fr-option"><input type="checkbox" data-fr-pagebreak ' + (state.pageBreak ? 'checked' : '') + '> Her arabacı yeni sayfada</label>' +
            '<div class="fr-sorts"><span>Hızlı sırala</span>' +
            '<button type="button" data-fr-sort="az">A → Z</button>' +
            '<button type="button" data-fr-sort="cost">Tutar ↓</button>' +
            '<button type="button" data-fr-sort="liters">Litre ↓</button>' +
            '<button type="button" data-fr-sort="selected">Seçilenler üste</button>' +
            '</div>' +
            '<button type="button" class="btn-primary fr-print" data-fr-print><i data-lucide="printer"></i><span>Yazdır</span></button>' +
            '<button type="button" class="btn-secondary fr-excel" data-fr-excel><i data-lucide="sheet"></i><span>Excel indir</span></button>' +
            '<button type="button" class="fr-reset" data-fr-reset>Sıralamayı ve seçimi sıfırla</button>' +
            '<p class="fr-note">Sıralama ve seçimin bu cihazda hatırlanır; her ay aynı düzenle çıktı alırsın.</p>' +
            '</aside>';
    }

    function rerender() {
        render();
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
            if (kind === 'selected') return (ownerOn(b) ? 1 : 0) - (ownerOn(a) ? 1 : 0);
            var ta = ownerTotals(a, false), tb = ownerTotals(b, false);
            return kind === 'liters' ? tb.liters - ta.liters : tb.cost - ta.cost;
        });
        persistOrder();
        rerender();
    }

    // ---------- Çıktı ----------
    function outputOwners() {
        return state.owners.map(function (o) {
            var vs = selectedVehicles(o);
            if (!vs.length) return null;
            var t = { count: 0, liters: 0, cost: 0 };
            vs.forEach(function (it) { t.count += it.totals.count; t.liters += it.totals.liters; t.cost += it.totals.cost; });
            return { o: o, vehicles: vs, totals: t };
        }).filter(Boolean);
    }
    function filterText() {
        var parts = [];
        if (state.mulkiyet !== 'TÜMÜ') parts.push(state.mulkiyet === 'ÖZMAL' ? 'Özmal' : 'Taşeron');
        if (state.sirket) parts.push(state.sirket);
        if (state.q.trim()) parts.push('Arama: ' + state.q.trim());
        return parts.join(' · ');
    }

    function printReport() {
        var list = outputOwners();
        if (!list.length) { toast('Yazdırmak için en az bir arabacı seç', 'warning'); return; }
        var b = window.CompanyBranding;
        var grand = { count: 0, liters: 0, cost: 0, vehicles: 0 };
        list.forEach(function (g) { grand.count += g.totals.count; grand.liters += g.totals.liters; grand.cost += g.totals.cost; grand.vehicles += g.vehicles.length; });
        var body = '';
        if (state.format === 'arabaci') {
            body = '<table><thead><tr><th class="c">Sıra</th><th class="l">Arabacı</th><th class="l">Tür</th><th>Araç</th><th>Fiş</th><th>Litre</th><th>Tutar (TL)</th></tr></thead><tbody>' +
                list.map(function (g, i) {
                    return '<tr><td class="c">' + (i + 1) + '</td><td class="l b">' + esc(g.o.name) + '</td><td class="l">' + (g.o.mulkiyet === 'ÖZMAL' ? 'Özmal' : g.o.mulkiyet === 'TAŞERON' ? 'Taşeron' : 'Diğer') + '</td><td>' + g.vehicles.length + '</td><td>' + g.totals.count + '</td><td>' + num2(g.totals.liters) + '</td><td class="b">' + num2(g.totals.cost) + '</td></tr>';
                }).join('') + '</tbody><tfoot><tr><td class="l" colspan="3">Genel toplam</td><td>' + grand.vehicles + '</td><td>' + grand.count + '</td><td>' + num2(grand.liters) + '</td><td>' + num2(grand.cost) + '</td></tr></tfoot></table>';
        } else {
            body = list.map(function (g, i) {
                var head = '<div class="grp-head"><h2><span>' + (i + 1) + '.</span> ' + esc(g.o.name) + ' <small>' + (g.o.mulkiyet === 'ÖZMAL' ? 'Özmal' : g.o.mulkiyet === 'TAŞERON' ? 'Taşeron' : 'Diğer') + ' · ' + g.vehicles.length + ' araç</small></h2><b>' + num2(g.totals.cost) + ' TL</b></div>';
                var table;
                if (state.format === 'detay') {
                    table = '<table><thead><tr><th class="l">Plaka</th><th class="l">Tarih</th><th class="l">Şirket</th><th>Litre</th><th>Birim (TL)</th><th>Tutar (TL)</th></tr></thead><tbody>' +
                        g.vehicles.map(function (it) {
                            if (!it.records.length) return '<tr><td class="l b">' + esc(it.v.plaka) + '</td><td class="l" colspan="2">Yakıt kaydı yok</td><td>0,00</td><td>—</td><td>0,00</td></tr>';
                            return it.records.map(function (r, ri) {
                                return '<tr' + (ri === 0 ? ' class="first"' : '') + '><td class="l b">' + (ri === 0 ? esc(it.v.plaka) : '') + '</td><td class="l">' + fmtDate(r.tarih) + '</td><td class="l">' + esc(it.v.sirket || '—') + '</td><td>' + num2(r.litre) + '</td><td>' + num2(r.birim_fiyat) + '</td><td>' + num2(r.toplam_tutar) + '</td></tr>';
                            }).join('') + (it.records.length > 1 ? '<tr class="sub"><td class="l" colspan="3">' + esc(it.v.plaka) + ' toplamı · ' + it.totals.count + ' fiş</td><td>' + num2(it.totals.liters) + '</td><td></td><td>' + num2(it.totals.cost) + '</td></tr>' : '');
                        }).join('') + '</tbody>';
                    table += '<tfoot><tr><td class="l" colspan="3">' + esc(g.o.name) + ' toplamı</td><td>' + num2(g.totals.liters) + '</td><td></td><td>' + num2(g.totals.cost) + '</td></tr></tfoot></table>';
                } else {
                    table = '<table><thead><tr><th class="c">#</th><th class="l">Plaka</th><th class="l">Şirket</th><th>Fiş</th><th>Litre</th><th>Tutar (TL)</th></tr></thead><tbody>' +
                        g.vehicles.map(function (it, vi) {
                            return '<tr><td class="c">' + (vi + 1) + '</td><td class="l b">' + esc(it.v.plaka) + '</td><td class="l">' + esc(it.v.sirket || '—') + '</td><td>' + it.totals.count + '</td><td>' + num2(it.totals.liters) + '</td><td>' + num2(it.totals.cost) + '</td></tr>';
                        }).join('') + '</tbody><tfoot><tr><td class="l" colspan="3">' + esc(g.o.name) + ' toplamı</td><td>' + g.totals.count + '</td><td>' + num2(g.totals.liters) + '</td><td>' + num2(g.totals.cost) + '</td></tr></tfoot></table>';
                }
                return '<section class="grp' + (state.pageBreak && i > 0 ? ' brk' : '') + '">' + head + table + '</section>';
            }).join('');
        }
        var w = window.open('', '_blank');
        if (!w) { toast('Yazdırma penceresi açılamadı (açılır pencere engeli)', 'error'); return; }
        var title = 'Yakıt Raporu';
        var ft = filterText();
        w.document.write('<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8"><title>' +
            esc(b ? b.getBrowserTitle(title + ' - ' + monthLabel(state.ay)) : title) + '</title>' + (b ? b.getFaviconLink() : '') +
            '<style>' + (b ? b.getPrintStyles() : '') +
            '@page{size:A4 portrait;margin:11mm}' +
            'body{margin:0;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#0f172a;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
            '.totals{display:flex;gap:8px;margin:0 0 14px}.totals span{flex:1;padding:7px 10px;border:1px solid #e2e8f0;border-radius:6px;font-size:8.5px;color:#64748b;text-transform:uppercase;letter-spacing:.04em;font-weight:700}.totals strong{display:block;margin-top:2px;font-size:13px;color:#0f172a;letter-spacing:0;text-transform:none}' +
            '.filters{margin:-8px 0 12px;font-size:9px;color:#475569}' +
            '.grp{margin:0 0 14px;break-inside:avoid;page-break-inside:avoid}.grp.brk{break-before:page;page-break-before:always}' +
            '.grp-head{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin-bottom:4px;padding-bottom:3px;border-bottom:1.5px solid #0f172a}' +
            '.grp-head h2{margin:0;font-size:11.5px;font-weight:800}.grp-head h2 span{color:#94a3b8}.grp-head h2 small{margin-left:4px;font-size:8.5px;font-weight:600;color:#64748b}.grp-head b{font-size:11px}' +
            'table{width:100%;border-collapse:collapse;font-size:9px;font-variant-numeric:tabular-nums}' +
            'th,td{padding:3.5px 6px;border:.5px solid #cbd5e1;text-align:right;white-space:nowrap}' +
            'th{background:#f1f5f9;color:#475569;font-size:7.5px;font-weight:800;text-transform:uppercase;letter-spacing:.04em}' +
            '.l{text-align:left}.c{text-align:center;width:22px}.b{font-weight:700}' +
            'tr.sub td{background:#f8fafc;color:#475569;font-weight:700}tr.first td{border-top:1px solid #94a3b8}' +
            'tfoot td{background:#f1f5f9;font-weight:800}' +
            '.grand{display:flex;justify-content:flex-end;gap:18px;margin-top:8px;padding-top:6px;border-top:1.5px solid #0f172a;font-size:12px;font-weight:800}' +
            '</style></head><body>' +
            (b ? b.getPrintHeader({ title: title, subtitle: 'Dönem: ' + monthLabel(state.ay) }) : '<h1>' + title + '</h1>') +
            (ft ? '<div class="filters">Filtre: ' + esc(ft) + '</div>' : '') +
            '<div class="totals"><span>Arabacı<strong>' + list.length + '</strong></span><span>Araç<strong>' + grand.vehicles + '</strong></span><span>Yakıt fişi<strong>' + grand.count + '</strong></span><span>Toplam litre<strong>' + num2(grand.liters) + '</strong></span><span>Toplam tutar<strong>' + num2(grand.cost) + ' TL</strong></span></div>' +
            body +
            (state.format === 'arabaci' ? '' : '<div class="grand"><span>Genel toplam</span><span>' + num2(grand.cost) + ' TL</span></div>') +
            (b ? b.getPrintFooter() : '') + '</body></html>');
        w.document.close();
        w.focus();
        setTimeout(function () { w.print(); }, 300);
    }

    function exportExcel() {
        var list = outputOwners();
        if (!list.length) { toast('Excel için en az bir arabacı seç', 'warning'); return; }
        var ensure = window.ensureXLSX ? window.ensureXLSX() : Promise.resolve(window.XLSX);
        ensure.then(function (XLSX) {
            XLSX = XLSX || window.XLSX;
            if (!XLSX) { toast('Excel kütüphanesi yüklenemedi', 'error'); return; }
            var rows = [];
            list.forEach(function (g, i) {
                g.vehicles.forEach(function (it) {
                    if (state.format === 'detay') {
                        it.records.forEach(function (r) {
                            rows.push({ 'Sıra': i + 1, 'Arabacı': g.o.name, 'Tür': g.o.mulkiyet, 'Plaka': it.v.plaka, 'Şirket': it.v.sirket, 'Tarih': fmtDate(r.tarih), 'Litre': Number(r.litre) || 0, 'Birim fiyat': Number(r.birim_fiyat) || 0, 'Tutar': Number(r.toplam_tutar) || 0 });
                        });
                    } else {
                        rows.push({ 'Sıra': i + 1, 'Arabacı': g.o.name, 'Tür': g.o.mulkiyet, 'Plaka': it.v.plaka, 'Şirket': it.v.sirket, 'Fiş': it.totals.count, 'Litre': Math.round(it.totals.liters * 100) / 100, 'Tutar': Math.round(it.totals.cost * 100) / 100 });
                    }
                });
            });
            var sheet = XLSX.utils.aoa_to_sheet([['Yakıt Raporu · ' + monthLabel(state.ay) + (filterText() ? ' · ' + filterText() : '')]]);
            XLSX.utils.sheet_add_json(sheet, rows, { origin: 'A3' });
            var book = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(book, sheet, 'Yakıt');
            XLSX.writeFile(book, 'Yakit_Raporu_' + state.ay + '.xlsx');
        });
    }

    // ---------- Olaylar ----------
    var drag = null;
    function bind() {
        var root = document.getElementById('fuel-panel-report');
        if (!root || root.dataset.frBound) return;
        root.dataset.frBound = '1';
        var ayEl = document.getElementById('fr-ay');
        if (ayEl && !ayEl.value) ayEl.value = currentMonth();
        if (ayEl) ayEl.addEventListener('change', load);
        var sirket = document.getElementById('fr-sirket');
        if (sirket) sirket.addEventListener('change', function () { state.sirket = sirket.value; build(); rerender(); });
        var search = document.getElementById('fr-search');
        if (search) search.addEventListener('input', function () { state.q = search.value; build(); rerender(); });
        var only = document.getElementById('fr-only-fueled');
        if (only) only.addEventListener('change', function () { state.onlyFueled = only.checked; build(); rerender(); });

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
            } else if (t.name === 'fr-format') {
                state.format = t.value; rerender();
            } else if (t.matches('[data-fr-pagebreak]')) {
                state.pageBreak = t.checked;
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
            if (t.closest('[data-fr-refresh]')) { load(); return; }
            if (t.closest('[data-fr-print]')) { printReport(); return; }
            if (t.closest('[data-fr-excel]')) { exportExcel(); return; }
            if (t.closest('[data-fr-reset]')) {
                if (!confirm('Kayıtlı sıralama ve seçimler sıfırlansın mı?')) return;
                prefs = { ownerOrder: [], vehicleOrder: {}, offOwners: {}, offVehicles: {} };
                savePrefs(); build(); rerender(); return;
            }
            var all = t.closest('[data-fr-all]');
            if (all) {
                var on = all.getAttribute('data-fr-all') === '1';
                state.owners.forEach(function (o) {
                    if (on) delete prefs.offOwners[o.key]; else prefs.offOwners[o.key] = 1;
                    if (on) o.vehicles.forEach(function (it) { delete prefs.offVehicles[it.pk]; });
                });
                savePrefs(); rerender(); return;
            }
            if (t.closest('[data-fr-expand]')) {
                if (Object.keys(state.open).length) state.open = {};
                else state.owners.forEach(function (o) { state.open[o.key] = true; });
                rerender(); return;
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
                var key = ownerEl.getAttribute('data-fr-owner');
                if (state.open[key]) delete state.open[key]; else state.open[key] = true;
                rerender();
            }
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
        if (opts.ay && ayEl) ayEl.value = opts.ay;
        if (opts.mulkiyet) {
            var m = opts.mulkiyet === 'ÖZMAL' || opts.mulkiyet === 'TAŞERON' ? opts.mulkiyet : 'TÜMÜ';
            var btn = document.querySelector('[data-fr-owner-filter="' + m + '"]');
            if (btn) btn.click();
        }
        if (state.loaded && ayEl && ayEl.value === state.ay && !opts.reload) { rerender(); return Promise.resolve(); }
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

    window.FuelReport = { open: open, reload: load, print: printReport };
})();
