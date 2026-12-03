// Baris.Flow — Taşeron kazanç görünümü
// Taşeron araçların ay ay hak ettiği (brüt hizmet), aldığı mazot ve net
// kazancı. Hesap Hakediş ekranıyla aynıdır: window.computeHakedisSummary.
// Yalnızca okur; hiçbir kayıt değiştirmez.
(function () {
    'use strict';

    var TTL = 3 * 60 * 1000;
    var cache = new Map(); // 'YYYY-MM' -> { at, promise }
    var MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    var PERIODS = [
        { id: '1', label: 'Bu ay' },
        { id: '3', label: 'Son 3 ay' },
        { id: '6', label: 'Son 6 ay' },
        { id: '12', label: 'Son 12 ay' },
        { id: 'year', label: 'Bu yıl' }
    ];
    var view = { period: '6', query: '', open: {}, request: 0, data: null };

    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>'"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c];
        });
    }
    function money(v) {
        return '₺' + Number(v || 0).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    }
    function monthLabel(ay, short) {
        var p = ay.split('-');
        var name = MONTHS[Number(p[1]) - 1] || p[1];
        return (short ? name.slice(0, 3) : name) + ' ' + p[0];
    }
    function currentMonth() {
        var d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    }
    function monthList(period) {
        var now = currentMonth().split('-').map(Number);
        var count = period === 'year' ? now[1] : Number(period) || 6;
        var out = [];
        for (var i = count - 1; i >= 0; i--) {
            var d = new Date(now[0], now[1] - 1 - i, 1);
            out.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
        }
        return out;
    }

    function loadMonth(ay) {
        var hit = cache.get(ay);
        if (hit && Date.now() - hit.at < TTL) return hit.promise;
        var promise = window.computeHakedisSummary(ay, 'TAŞERON').catch(function (error) {
            cache.delete(ay);
            throw error;
        });
        cache.set(ay, { at: Date.now(), promise: promise });
        return promise;
    }

    // Aynı anda en fazla 3 ay sorgulanır.
    async function loadMonths(months) {
        var results = new Array(months.length);
        var next = 0;
        async function worker() {
            while (next < months.length) {
                var i = next++;
                results[i] = await loadMonth(months[i]);
            }
        }
        await Promise.all([worker(), worker(), worker()]);
        return results;
    }

    // { months, vehicles: { aracId: { plaka, firma, byMonth: { ay: {brut, yakit, sefer} } } } }
    async function collect(period, onlyAracId) {
        if (typeof window.computeHakedisSummary !== 'function') throw new Error('Hakediş hesabı yüklenemedi.');
        var months = monthList(period);
        var results = await loadMonths(months);
        var vehicles = {};
        results.forEach(function (res, i) {
            var ay = months[i];
            Object.values(res.summary || {}).forEach(function (row) {
                if (onlyAracId && String(row.arac_id) !== String(onlyAracId)) return;
                if (String(row.mulkiyet_durumu || '').toUpperCase() !== 'TAŞERON') return;
                var arac = (res.aracMap || {})[row.arac_id] || {};
                var v = vehicles[row.arac_id] || (vehicles[row.arac_id] = {
                    id: row.arac_id, plaka: row.plaka, firma: String(arac.firma_adi || '').trim(), byMonth: {}
                });
                v.byMonth[ay] = {
                    brut: Number(row.brut) || 0,
                    yakit: Number(row.yakit) || 0,
                    sefer: (Number(row.vardiya) || 0) + (Number(row.tek) || 0) + (Number(row.mesai) || 0)
                };
            });
        });
        return { months: months, vehicles: vehicles };
    }

    function sumMonths(byMonthList, months) {
        return months.map(function (ay) {
            var t = { ay: ay, brut: 0, yakit: 0, sefer: 0 };
            byMonthList.forEach(function (byMonth) {
                var m = byMonth[ay];
                if (!m) return;
                t.brut += m.brut; t.yakit += m.yakit; t.sefer += m.sefer;
            });
            t.net = t.brut - t.yakit;
            return t;
        });
    }
    function total(rows) {
        return rows.reduce(function (acc, r) {
            acc.brut += r.brut; acc.yakit += r.yakit; acc.sefer += r.sefer; acc.net += r.net;
            return acc;
        }, { brut: 0, yakit: 0, sefer: 0, net: 0 });
    }

    function statCards(t, extra) {
        return '<div class="tk-stats">' +
            '<div data-tone="blue"><span>Hak ettiği</span><strong>' + money(t.brut) + '</strong></div>' +
            '<div data-tone="amber"><span>Aldığı mazot</span><strong>' + money(t.yakit) + '</strong></div>' +
            '<div data-tone="' + (t.net < 0 ? 'red' : 'green') + '"><span>Net kazanç</span><strong>' + money(t.net) + '</strong></div>' +
            (extra || '') +
            '</div>';
    }

    function monthTable(rows) {
        var max = rows.reduce(function (m, r) { return Math.max(m, r.brut, r.yakit); }, 0);
        var body = rows.slice().reverse().map(function (r) {
            var empty = !r.brut && !r.yakit;
            var bar = function (v, tone) {
                return '<span class="tk-bar is-' + tone + '"><span style="width:' + (max > 0 ? Math.max(v > 0 ? 3 : 0, Math.round(v / max * 100)) : 0) + '%"></span></span>';
            };
            return '<tr' + (empty ? ' class="is-empty"' : '') + '>' +
                '<td><strong>' + esc(monthLabel(r.ay)) + '</strong>' + (r.sefer ? '<small>' + r.sefer + ' sefer</small>' : '') + '</td>' +
                '<td class="is-num">' + (empty ? '—' : money(r.brut) + bar(r.brut, 'brut')) + '</td>' +
                '<td class="is-num">' + (empty ? '—' : money(r.yakit) + bar(r.yakit, 'yakit')) + '</td>' +
                '<td class="is-num tk-net' + (r.net < 0 ? ' is-negative' : '') + '">' + (empty ? '—' : money(r.net)) + '</td>' +
                '</tr>';
        }).join('');
        var t = total(rows);
        return '<div class="tk-table-wrap"><table class="tk-table"><thead><tr><th>Ay</th><th class="is-num">Hak ettiği</th><th class="is-num">Mazot</th><th class="is-num">Net</th></tr></thead>' +
            '<tbody>' + body + '</tbody>' +
            '<tfoot><tr><td>Toplam</td><td class="is-num">' + money(t.brut) + '</td><td class="is-num">' + money(t.yakit) + '</td><td class="is-num tk-net' + (t.net < 0 ? ' is-negative' : '') + '">' + money(t.net) + '</td></tr></tfoot></table></div>';
    }

    function periodSelect(selected, attr) {
        return '<select ' + attr + ' aria-label="Dönem">' + PERIODS.map(function (p) {
            return '<option value="' + p.id + '"' + (p.id === selected ? ' selected' : '') + '>' + p.label + '</option>';
        }).join('') + '</select>';
    }

    function loading(text) {
        return '<div class="tk-state"><span class="loading-state-spinner" aria-hidden="true"></span>' + esc(text || 'Hakedişler hesaplanıyor…') + '</div>';
    }
    function failed(error) {
        return '<div class="tk-state is-error">Hakedişler yüklenemedi: ' + esc(error && error.message || error) + '</div>';
    }

    // ── Araç kartı: Hakediş sekmesi ─────────────────────────────────
    async function renderVehicle(el, aracId, period) {
        if (!el) return;
        period = period || '6';
        el.innerHTML = '<div class="tk-head"><div><h4>Hakediş</h4><p>Hak ettiği, aldığı mazot ve net kazanç</p></div>' + periodSelect(period, 'data-tk-vehicle-period') + '</div><div data-tk-body>' + loading() + '</div>';
        var select = el.querySelector('[data-tk-vehicle-period]');
        select.addEventListener('change', function () { renderVehicle(el, aracId, select.value); });
        var body = el.querySelector('[data-tk-body]');
        try {
            var data = await collect(period, aracId);
            if (!el.isConnected || select.value !== period) return;
            var v = data.vehicles[aracId];
            var rows = sumMonths(v ? [v.byMonth] : [], data.months);
            var t = total(rows);
            body.innerHTML = statCards(t) + (t.brut || t.yakit ? monthTable(rows) : '<div class="tk-state">Bu dönemde hakediş veya mazot kaydı yok.</div>');
        } catch (error) {
            console.error('[TaseronKazanc]', error);
            body.innerHTML = failed(error);
        }
    }

    // ── Cariler > Taşeronlar sekmesi ────────────────────────────────
    function groupsOf(data) {
        var groups = {};
        Object.values(data.vehicles).forEach(function (v) {
            var key = v.firma || v.plaka;
            var g = groups[key] || (groups[key] = { key: key, firma: v.firma, vehicles: [] });
            g.vehicles.push(v);
        });
        return Object.values(groups).map(function (g) {
            g.rows = sumMonths(g.vehicles.map(function (v) { return v.byMonth; }), data.months);
            g.total = total(g.rows);
            g.vehicles.sort(function (a, b) { return String(a.plaka).localeCompare(String(b.plaka), 'tr'); });
            return g;
        }).filter(function (g) { return g.total.brut || g.total.yakit; })
            .sort(function (a, b) { return b.total.net - a.total.net; });
    }

    function renderTab() {
        var host = document.getElementById('tk-cari-body');
        if (!host || !view.data) return;
        var data = view.data;
        var all = groupsOf(data);
        var q = view.query.toLocaleLowerCase('tr-TR');
        var groups = q ? all.filter(function (g) {
            return (g.key + ' ' + g.vehicles.map(function (v) { return v.plaka; }).join(' ')).toLocaleLowerCase('tr-TR').indexOf(q) !== -1;
        }) : all;
        var allRows = sumMonths(groups.reduce(function (list, g) { return list.concat(g.vehicles.map(function (v) { return v.byMonth; })); }, []), data.months);
        var t = total(allRows);
        var vehicleCount = groups.reduce(function (n, g) { return n + g.vehicles.length; }, 0);
        var maxNet = groups.reduce(function (m, g) { return Math.max(m, Math.abs(g.total.net)); }, 0);

        var rows = groups.map(function (g) {
            var isOpen = !!view.open[g.key];
            var chips = g.vehicles.map(function (v) {
                return '<span role="button" tabindex="0" class="tk-plate" data-tk-arac="' + esc(v.id) + '" title="Araç kartını aç">' + esc(v.plaka) + '</span>';
            }).join('');
            var width = maxNet > 0 ? Math.max(3, Math.round(Math.abs(g.total.net) / maxNet * 100)) : 0;
            return '<tr class="tk-group' + (isOpen ? ' is-open' : '') + '" data-tk-group="' + esc(g.key) + '">' +
                '<td><span class="tk-caret" aria-hidden="true"></span><strong>' + esc(g.firma || g.key) + '</strong><div class="tk-plates">' + chips + '</div></td>' +
                '<td class="is-num">' + g.total.sefer + '</td>' +
                '<td class="is-num">' + money(g.total.brut) + '</td>' +
                '<td class="is-num">' + money(g.total.yakit) + '</td>' +
                '<td class="is-num tk-net' + (g.total.net < 0 ? ' is-negative' : '') + '">' + money(g.total.net) +
                '<span class="tk-bar is-net' + (g.total.net < 0 ? ' is-negative' : '') + '"><span style="width:' + width + '%"></span></span></td>' +
                '</tr>' +
                (isOpen ? '<tr class="tk-detail"><td colspan="5">' + monthTable(g.rows) + '</td></tr>' : '');
        }).join('');

        host.innerHTML = statCards(t, '<div data-tone="violet"><span>Araç</span><strong>' + vehicleCount + '</strong></div>') +
            '<section class="tk-panel"><div class="tk-panel-head"><h3>Firmalar</h3><span>' + groups.length + ' firma · satıra tıklayınca ay ay açılır</span></div>' +
            (groups.length ? '<div class="tk-table-wrap"><table class="tk-table tk-firms"><thead><tr><th>Firma / araçlar</th><th class="is-num">Sefer</th><th class="is-num">Hak ettiği</th><th class="is-num">Mazot</th><th class="is-num">Net kazanç</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
                : '<div class="tk-state">Bu dönemde taşeron hakedişi yok.</div>') +
            '</section>' +
            '<section class="tk-panel"><div class="tk-panel-head"><h3>Ay ay toplam</h3><span>Tüm taşeronlar</span></div>' + monthTable(allRows) + '</section>';
    }

    async function loadTab() {
        var host = document.getElementById('tk-cari-body');
        if (!host) return;
        var request = ++view.request;
        host.innerHTML = loading('Taşeron hakedişleri hesaplanıyor…');
        try {
            var data = await collect(view.period);
            if (request !== view.request) return;
            view.data = data;
            renderTab();
        } catch (error) {
            if (request !== view.request) return;
            console.error('[TaseronKazanc]', error);
            host.innerHTML = failed(error);
        }
    }

    function open() {
        var period = document.getElementById('tk-period');
        if (period) period.value = view.period;
        loadTab();
    }

    document.addEventListener('change', function (event) {
        if (event.target.id === 'tk-period') { view.period = event.target.value; view.open = {}; loadTab(); }
    });
    document.addEventListener('input', function (event) {
        if (event.target.id === 'tk-search') { view.query = event.target.value.trim(); renderTab(); }
    });
    document.addEventListener('click', function (event) {
        var plate = event.target.closest('#tk-cari-body [data-tk-arac]');
        if (plate) {
            event.stopPropagation();
            if (typeof window.openAracDetay === 'function') window.openAracDetay(plate.getAttribute('data-tk-arac'));
            return;
        }
        var row = event.target.closest('#tk-cari-body tr[data-tk-group]');
        if (row) {
            var key = row.getAttribute('data-tk-group');
            view.open[key] = !view.open[key];
            renderTab();
        }
        if (event.target.closest('[data-tk-refresh]')) { cache.clear(); loadTab(); }
    });

    window.TaseronKazanc = { open: open, renderVehicle: renderVehicle, clearCache: function () { cache.clear(); } };
})();
