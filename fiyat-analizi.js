/*
 * Baris.Flow — Fiyat Analizi
 * Fabrika fabrika özmal / taşeron araç fiyatlarını ve yapılan işi karşılaştırır.
 * Hesap Hakediş ekranıyla aynıdır (window.computeHakedisSummary); yalnızca okur.
 */
(function () {
    'use strict';

    var TTL = 3 * 60 * 1000;
    var cache = {};
    var state = { ay: '', fabrika: '', mulkiyet: 'TÜMÜ', q: '', groups: [], open: {}, loading: false };
    var TYPES = [
        { key: 'vardiya', label: 'Vardiya' },
        { key: 'tek', label: 'Tek' },
        { key: 'cikis_8', label: '08 Çıkış' },
        { key: 'giris_2030', label: '20:30 Giriş' },
        { key: 'mesai', label: 'Mesai' }
    ];

    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function tl(n) {
        return '₺' + Math.round(Number(n) || 0).toLocaleString('tr-TR');
    }
    function num(n) { return (Number(n) || 0).toLocaleString('tr-TR'); }
    function monthLabel(ay) {
        var p = String(ay || '').split('-');
        var d = new Date(Number(p[0]), Number(p[1]) - 1, 1);
        var s = d.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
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
    function median(list) {
        var a = list.filter(function (x) { return x > 0; }).sort(function (x, y) { return x - y; });
        if (!a.length) return 0;
        var m = Math.floor(a.length / 2);
        return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
    }
    function avg(list) {
        var a = list.filter(function (x) { return x > 0; });
        return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : 0;
    }
    function fabrikaAdi(md) {
        // musteri_ad sonunda bölge rozeti (HTML) taşır; yalnızca adı al.
        return String(md.musteri_ad || '?').replace(/<[\s\S]*$/, '').trim() || '?';
    }
    function isOzmal(m) { return String(m || '').toLocaleUpperCase('tr-TR') === 'ÖZMAL'; }

    function loadMonth(ay) {
        var hit = cache[ay];
        if (hit && Date.now() - hit.at < TTL) return hit.promise;
        if (typeof window.computeHakedisSummary !== 'function') return Promise.reject(new Error('Hakediş hesabı yüklenemedi.'));
        var promise = window.computeHakedisSummary(ay, 'TÜMÜ').then(function (res) { return toRows(res); });
        cache[ay] = { at: Date.now(), promise: promise };
        promise.catch(function () { delete cache[ay]; });
        return promise;
    }

    // Hakediş özetini fabrika × araç satırlarına çevirir.
    function toRows(res) {
        var rows = [];
        Object.values((res && res.summary) || {}).forEach(function (s) {
            Object.values(s.musteriDetay || {}).forEach(function (md) {
                var r = {
                    key: s.arac_id + '|' + md.musteri_id + '|' + (md.bolge || ''),
                    arac_id: s.arac_id,
                    plaka: s.plaka,
                    mulkiyet: isOzmal(s.mulkiyet_durumu) ? 'ÖZMAL' : (String(s.mulkiyet_durumu || '').toLocaleUpperCase('tr-TR') === 'TAŞERON' ? 'TAŞERON' : 'DİĞER'),
                    sahip: s.sahip_bilgisi || '',
                    musteri_id: md.musteri_id,
                    fabrika: fabrikaAdi(md),
                    bolge: md.bolge || '',
                    tutar: 0
                };
                TYPES.forEach(function (t) {
                    var adet = md['override_' + t.key];
                    if (adet == null) adet = md[t.key] || 0;
                    var fiyat = Number(md[t.key + '_fiyat']) || 0;
                    r[t.key] = { adet: Number(adet) || 0, fiyat: fiyat };
                    r.tutar += (Number(adet) || 0) * fiyat;
                });
                rows.push(r);
            });
        });
        return rows;
    }

    function buildGroups(rows) {
        var map = {};
        rows.forEach(function (r) {
            var gk = r.musteri_id + '|' + r.bolge;
            var g = map[gk] || (map[gk] = { key: gk, fabrika: r.fabrika, bolge: r.bolge, rows: [] });
            g.rows.push(r);
        });
        var groups = Object.values(map);
        groups.forEach(function (g) {
            g.types = TYPES.filter(function (t, i) {
                if (i < 2) return true;
                return g.rows.some(function (r) { return r[t.key].fiyat > 0 || r[t.key].adet > 0; });
            });
            // Karşılaştırma ana fiyatı: vardiya, yoksa tek.
            g.ref = g.rows.some(function (r) { return r.vardiya.fiyat > 0; }) ? 'vardiya' : 'tek';
            var prices = g.rows.map(function (r) { return r[g.ref].fiyat; });
            g.median = median(prices);
            g.min = Math.min.apply(null, prices.filter(function (x) { return x > 0; }).concat([Infinity]));
            g.max = Math.max.apply(null, prices.concat([0]));
            if (!isFinite(g.min)) g.min = 0;
            g.ozmalAvg = avg(g.rows.filter(function (r) { return r.mulkiyet === 'ÖZMAL'; }).map(function (r) { return r[g.ref].fiyat; }));
            g.taseronAvg = avg(g.rows.filter(function (r) { return r.mulkiyet === 'TAŞERON'; }).map(function (r) { return r[g.ref].fiyat; }));
            g.rows.forEach(function (r) {
                var p = r[g.ref].fiyat;
                r.fark = (p > 0 && g.median > 0) ? (p - g.median) / g.median * 100 : null;
            });
            g.rows.sort(function (a, b) { return (b[g.ref].fiyat - a[g.ref].fiyat) || String(a.plaka).localeCompare(String(b.plaka), 'tr'); });
            g.tutar = g.rows.reduce(function (s, r) { return s + r.tutar; }, 0);
        });
        groups.sort(function (a, b) { return a.fabrika.localeCompare(b.fabrika, 'tr') || a.bolge.localeCompare(b.bolge, 'tr'); });
        return groups;
    }

    function filtered() {
        var q = state.q.trim().toLocaleUpperCase('tr-TR');
        return state.groups
            .filter(function (g) { return !state.fabrika || g.key === state.fabrika; })
            .map(function (g) {
                var rows = g.rows.filter(function (r) {
                    if (state.mulkiyet !== 'TÜMÜ' && r.mulkiyet !== state.mulkiyet) return false;
                    if (q && (r.plaka + ' ' + r.sahip + ' ' + g.fabrika).toLocaleUpperCase('tr-TR').indexOf(q) === -1) return false;
                    return true;
                });
                return Object.assign({}, g, { rows: rows });
            })
            .filter(function (g) { return g.rows.length; });
    }

    function farkBadge(f) {
        if (f == null) return '<span class="fa-diff is-none">—</span>';
        if (Math.abs(f) < 0.5) return '<span class="fa-diff is-even">Ortalama</span>';
        var up = f > 0;
        return '<span class="fa-diff ' + (up ? 'is-up' : 'is-down') + '">' + (up ? '▲ ' : '▼ ') + '%' + Math.abs(f).toFixed(0) + (up ? ' fazla' : ' az') + '</span>';
    }
    function ownerBadge(m) {
        return '<span class="fa-owner ' + (m === 'ÖZMAL' ? 'is-ozmal' : m === 'TAŞERON' ? 'is-taseron' : 'is-other') + '">' + (m === 'ÖZMAL' ? 'Özmal' : m === 'TAŞERON' ? 'Taşeron' : 'Diğer') + '</span>';
    }
    function priceCell(c) {
        if (!c.fiyat && !c.adet) return '<td class="is-num fa-empty">—</td>';
        return '<td class="is-num"><strong>' + (c.fiyat ? tl(c.fiyat) : '—') + '</strong><small>' + num(c.adet) + ' adet</small></td>';
    }

    function render() {
        var body = document.getElementById('fa-body');
        if (!body) return;
        var groups = filtered();
        var allRows = [];
        groups.forEach(function (g) { allRows = allRows.concat(g.rows); });
        var tot = { tutar: 0, vardiya: 0, tek: 0, oz: 0, ta: 0 };
        var plates = {};
        allRows.forEach(function (r) {
            tot.tutar += r.tutar; tot.vardiya += r.vardiya.adet; tot.tek += r.tek.adet;
            if (plates[r.arac_id]) return;
            plates[r.arac_id] = 1;
            if (r.mulkiyet === 'ÖZMAL') tot.oz++; else if (r.mulkiyet === 'TAŞERON') tot.ta++;
        });

        if (!state.groups.length) {
            body.innerHTML = '<div class="fa-state">' + esc(monthLabel(state.ay)) + ' için puantaj yok.' +
                ' <button type="button" class="btn-secondary" data-fa-prev>Önceki aya bak</button></div>';
            return;
        }

        var html = '<div class="fa-stats">' +
            '<div data-tone="blue"><span>Fabrika</span><strong>' + groups.length + '</strong></div>' +
            '<div data-tone="violet"><span>Araç</span><strong>' + Object.keys(plates).length + '</strong><small>' + tot.oz + ' özmal · ' + tot.ta + ' taşeron</small></div>' +
            '<div data-tone="amber"><span>Vardiya / Tek</span><strong>' + num(tot.vardiya) + ' / ' + num(tot.tek) + '</strong></div>' +
            '<div data-tone="green"><span>Toplam tutar</span><strong>' + tl(tot.tutar) + '</strong></div>' +
            '</div>';

        if (!groups.length) {
            html += '<div class="fa-state">Filtreye uyan kayıt yok.</div>';
            body.innerHTML = html;
            return;
        }

        groups.forEach(function (g) {
            var refLabel = g.ref === 'vardiya' ? 'vardiya' : 'tek';
            html += '<section class="fa-panel">' +
                '<div class="fa-panel-head"><div><h3>' + esc(g.fabrika) + (g.bolge ? ' <span class="fa-region">' + esc(g.bolge) + '</span>' : '') + '</h3>' +
                '<p>' + g.rows.length + ' araç · ' + tl(g.tutar) + '</p></div>' +
                '<div class="fa-compare">' +
                '<div><span>Ortalama ' + refLabel + '</span><strong>' + tl(g.median) + '</strong></div>' +
                '<div class="is-ozmal"><span>Özmal ort.</span><strong>' + (g.ozmalAvg ? tl(g.ozmalAvg) : '—') + '</strong></div>' +
                '<div class="is-taseron"><span>Taşeron ort.</span><strong>' + (g.taseronAvg ? tl(g.taseronAvg) : '—') + '</strong></div>' +
                '<div><span>En düşük – en yüksek</span><strong>' + tl(g.min) + ' – ' + tl(g.max) + '</strong></div>' +
                '</div></div>' +
                '<div class="fa-table-wrap"><table class="fa-table"><thead><tr><th>Plaka</th><th>Sahip / şoför</th>' +
                g.types.map(function (t) { return '<th class="is-num">' + esc(t.label) + '</th>'; }).join('') +
                '<th class="is-num">Ortalamaya göre</th><th class="is-num">Tutar</th></tr></thead><tbody>';
            g.rows.forEach(function (r) {
                var open = !!state.open[r.key];
                html += '<tr class="fa-row' + (open ? ' is-open' : '') + '" data-fa-row="' + esc(r.key) + '" tabindex="0" aria-expanded="' + open + '">' +
                    '<td><span class="fa-caret" aria-hidden="true"></span><strong class="fa-plate">' + esc(r.plaka) + '</strong> ' + ownerBadge(r.mulkiyet) + '</td>' +
                    '<td class="fa-owner-name">' + esc(r.sahip) + '</td>' +
                    g.types.map(function (t) { return priceCell(r[t.key]); }).join('') +
                    '<td class="is-num">' + farkBadge(r.fark) + '</td>' +
                    '<td class="is-num"><strong>' + tl(r.tutar) + '</strong></td></tr>';
                if (open) {
                    html += '<tr class="fa-detail"><td colspan="' + (g.types.length + 4) + '"><div data-fa-history="' + esc(r.key) + '"><div class="fa-state"><span class="loading-state-spinner"></span>Aylar yükleniyor…</div></div></td></tr>';
                }
            });
            html += '</tbody></table></div></section>';
        });
        body.innerHTML = html;
        groups.forEach(function (g) {
            g.rows.forEach(function (r) { if (state.open[r.key]) loadHistory(r, g); });
        });
    }

    // Satıra tıklanınca: o aracın o fabrikadaki son 6 ayı.
    function loadHistory(row, group) {
        var months = [];
        for (var i = 5; i >= 0; i--) months.push(shiftMonth(state.ay, -i));
        var run = Promise.resolve([]);
        months.forEach(function (ay) {
            run = run.then(function (acc) {
                return loadMonth(ay).then(function (rows) {
                    acc.push({ ay: ay, row: rows.filter(function (x) { return x.key === row.key; })[0] || null });
                    return acc;
                });
            });
        });
        run.then(function (list) {
            var host = document.querySelector('[data-fa-history="' + cssEscape(row.key) + '"]');
            if (!host) return;
            var types = group.types;
            var total = 0;
            var rowsHtml = list.slice().reverse().map(function (item, idx, arr) {
                var r = item.row;
                var older = arr[idx + 1] && arr[idx + 1].row;
                if (!r) return '<tr class="is-empty"><td>' + esc(monthLabel(item.ay)) + '</td><td colspan="' + (types.length + 1) + '">Bu fabrikada iş yok</td></tr>';
                total += r.tutar;
                return '<tr><td><strong>' + esc(monthLabel(item.ay)) + '</strong></td>' +
                    types.map(function (t) {
                        var c = r[t.key];
                        var changed = older && older[t.key].fiyat !== c.fiyat && c.fiyat > 0 && older[t.key].fiyat > 0;
                        if (!c.fiyat && !c.adet) return '<td class="is-num fa-empty">—</td>';
                        return '<td class="is-num' + (changed ? ' is-changed' : '') + '"' + (changed ? ' title="Önceki aydan farklı fiyat"' : '') + '><strong>' + (c.fiyat ? tl(c.fiyat) : '—') + '</strong><small>' + num(c.adet) + ' adet</small></td>';
                    }).join('') +
                    '<td class="is-num"><strong>' + tl(r.tutar) + '</strong></td></tr>';
            }).join('');
            host.innerHTML = '<div class="fa-history-head"><b>' + esc(row.plaka) + '</b> · ' + esc(group.fabrika) + ' · son 6 ay</div>' +
                '<table class="fa-table fa-history"><thead><tr><th>Ay</th>' +
                types.map(function (t) { return '<th class="is-num">' + esc(t.label) + '</th>'; }).join('') +
                '<th class="is-num">Tutar</th></tr></thead><tbody>' + rowsHtml + '</tbody>' +
                '<tfoot><tr><td>Toplam</td><td colspan="' + types.length + '"></td><td class="is-num">' + tl(total) + '</td></tr></tfoot></table>';
        }).catch(function (err) {
            var host = document.querySelector('[data-fa-history="' + cssEscape(row.key) + '"]');
            if (host) host.innerHTML = '<div class="fa-state is-error">' + esc(err && err.message || 'Aylar yüklenemedi') + '</div>';
        });
    }
    function cssEscape(s) {
        return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&');
    }

    function fillFactorySelect() {
        var sel = document.getElementById('fa-fabrika');
        if (!sel) return;
        var cur = state.fabrika;
        sel.innerHTML = '<option value="">Tüm fabrikalar</option>' + state.groups.map(function (g) {
            return '<option value="' + esc(g.key) + '">' + esc(g.fabrika + (g.bolge ? ' · ' + g.bolge : '')) + '</option>';
        }).join('');
        if (state.groups.some(function (g) { return g.key === cur; })) sel.value = cur; else { sel.value = ''; state.fabrika = ''; }
    }

    function load() {
        var body = document.getElementById('fa-body');
        if (!body) return Promise.resolve();
        var ayEl = document.getElementById('fa-ay');
        if (ayEl && !ayEl.value) ayEl.value = currentMonth();
        state.ay = (ayEl && ayEl.value) || currentMonth();
        state.open = {};
        body.innerHTML = '<div class="fa-state"><span class="loading-state-spinner"></span>Fiyatlar hesaplanıyor…</div>';
        var ay = state.ay;
        return loadMonth(ay).then(function (rows) {
            if (ay !== state.ay) return;
            state.groups = buildGroups(rows);
            fillFactorySelect();
            render();
        }).catch(function (err) {
            body.innerHTML = '<div class="fa-state is-error">' + esc(err && err.message || 'Veriler yüklenemedi') + '</div>';
        });
    }

    function printReport() {
        var groups = filtered();
        if (!groups.length) { if (window.showToast) window.showToast('Yazdırılacak kayıt yok', 'warning'); return; }
        var branding = window.CompanyBranding;
        var filters = [];
        if (state.fabrika) filters.push(groups[0].fabrika + (groups[0].bolge ? ' · ' + groups[0].bolge : ''));
        if (state.mulkiyet !== 'TÜMÜ') filters.push(state.mulkiyet === 'ÖZMAL' ? 'Yalnızca özmal' : 'Yalnızca taşeron');
        if (state.q.trim()) filters.push('Arama: ' + state.q.trim());
        var grand = 0;
        var sections = groups.map(function (g) {
            var sub = g.rows.reduce(function (s, r) { return s + r.tutar; }, 0);
            grand += sub;
            return '<section class="grp"><div class="grp-head"><h2>' + esc(g.fabrika) + (g.bolge ? ' <small>' + esc(g.bolge) + '</small>' : '') + '</h2>' +
                '<div class="grp-meta">Ortalama ' + (g.ref === 'vardiya' ? 'vardiya' : 'tek') + ': <b>' + tl(g.median) + '</b> · Özmal ort.: <b>' + (g.ozmalAvg ? tl(g.ozmalAvg) : '—') + '</b> · Taşeron ort.: <b>' + (g.taseronAvg ? tl(g.taseronAvg) : '—') + '</b></div></div>' +
                '<table><thead><tr><th class="l">Plaka</th><th class="l">Mülkiyet</th><th class="l">Sahip / şoför</th>' +
                g.types.map(function (t) { return '<th>' + esc(t.label) + ' fiyat</th><th>Adet</th>'; }).join('') +
                '<th>Ort. göre</th><th>Tutar</th></tr></thead><tbody>' +
                g.rows.map(function (r) {
                    return '<tr><td class="l b">' + esc(r.plaka) + '</td><td class="l">' + (r.mulkiyet === 'ÖZMAL' ? 'Özmal' : r.mulkiyet === 'TAŞERON' ? 'Taşeron' : 'Diğer') + '</td><td class="l">' + esc(r.sahip) + '</td>' +
                        g.types.map(function (t) { var c = r[t.key]; return '<td>' + (c.fiyat ? tl(c.fiyat) : '—') + '</td><td>' + (c.adet ? num(c.adet) : '—') + '</td>'; }).join('') +
                        '<td class="' + (r.fark > 0.5 ? 'up' : r.fark < -0.5 ? 'down' : '') + '">' + (r.fark == null ? '—' : Math.abs(r.fark) < 0.5 ? 'Ort.' : (r.fark > 0 ? '+' : '−') + '%' + Math.abs(r.fark).toFixed(0)) + '</td>' +
                        '<td class="b">' + tl(r.tutar) + '</td></tr>';
                }).join('') +
                '</tbody><tfoot><tr><td class="l" colspan="' + (3 + g.types.length * 2 + 1) + '">Ara toplam · ' + g.rows.length + ' araç</td><td class="b">' + tl(sub) + '</td></tr></tfoot></table></section>';
        }).join('');

        var w = window.open('', '_blank');
        if (!w) { if (window.showToast) window.showToast('Yazdırma penceresi açılamadı (açılır pencere engeli)', 'error'); return; }
        var title = 'Fabrika Fiyat Karşılaştırma Raporu';
        w.document.write('<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8"><title>' +
            esc(branding ? branding.getBrowserTitle(title + ' - ' + monthLabel(state.ay)) : title) + '</title>' +
            (branding ? branding.getFaviconLink() : '') + '<style>' + (branding ? branding.getPrintStyles() : '') +
            '@page{size:A4 landscape;margin:9mm}' +
            'body{margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#0f172a;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
            '.grp{margin:0 0 16px;page-break-inside:avoid;break-inside:avoid}' +
            '.grp-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:0 0 5px;padding-bottom:3px;border-bottom:1.5px solid #0f172a}' +
            '.grp-head h2{margin:0;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.03em}.grp-head h2 small{font-size:9px;color:#64748b;font-weight:700;margin-left:4px}' +
            '.grp-meta{font-size:8.5px;color:#475569}' +
            'table{width:100%;border-collapse:collapse;font-size:8.5px;font-variant-numeric:tabular-nums}' +
            'th,td{border:.5px solid #cbd5e1;padding:3px 5px;text-align:right;white-space:nowrap}' +
            'th{background:#f1f5f9;color:#475569;font-size:7.5px;font-weight:800;text-transform:uppercase;letter-spacing:.03em}' +
            '.l{text-align:left}.b{font-weight:800}td.up{color:#b45309;font-weight:700}td.down{color:#1d4ed8;font-weight:700}' +
            'tbody tr:nth-child(even) td{background:#f8fafc}tfoot td{background:#f1f5f9;font-weight:800}' +
            '.filters{margin:-8px 0 12px;font-size:9px;color:#475569}' +
            '.grand{display:flex;justify-content:flex-end;gap:18px;margin-top:6px;padding-top:6px;border-top:1.5px solid #0f172a;font-size:11px;font-weight:800}' +
            '.note{margin-top:8px;font-size:7.5px;color:#64748b}' +
            '</style></head><body>' +
            (branding ? branding.getPrintHeader({ title: title, subtitle: 'Dönem: ' + monthLabel(state.ay) }) : '<h1>' + title + '</h1>') +
            (filters.length ? '<div class="filters">Filtre: ' + esc(filters.join(' · ')) + '</div>' : '') +
            sections +
            '<div class="grand"><span>Genel toplam</span><span>' + tl(grand) + '</span></div>' +
            '<div class="note">Fiyatlar ve adetler Hakediş ekranındaki tanımlardan alınmıştır (KDV ve tevkifat hariç). "Ort. göre": araç fiyatının o fabrikadaki ortanca fiyata göre farkı.</div>' +
            (branding ? branding.getPrintFooter() : '') +
            '</body></html>');
        w.document.close();
        w.focus();
        setTimeout(function () { w.print(); }, 300);
    }

    function bind() {
        var mod = document.getElementById('module-fiyat-analizi');
        if (!mod || mod.dataset.faBound) return;
        mod.dataset.faBound = '1';
        var ayEl = document.getElementById('fa-ay');
        if (ayEl && !ayEl.value) ayEl.value = currentMonth();
        if (ayEl) ayEl.addEventListener('change', load);
        var fab = document.getElementById('fa-fabrika');
        if (fab) fab.addEventListener('change', function () { state.fabrika = fab.value; render(); });
        var q = document.getElementById('fa-search');
        if (q) q.addEventListener('input', function () { state.q = q.value; render(); });
        mod.addEventListener('click', function (e) {
            var seg = e.target.closest('[data-fa-owner]');
            if (seg) {
                state.mulkiyet = seg.getAttribute('data-fa-owner');
                mod.querySelectorAll('[data-fa-owner]').forEach(function (b) {
                    var on = b === seg;
                    b.classList.toggle('is-active', on);
                    b.setAttribute('aria-pressed', on);
                });
                render();
                return;
            }
            if (e.target.closest('[data-fa-print]')) { printReport(); return; }
            if (e.target.closest('[data-fa-refresh]')) { cache = {}; load(); return; }
            if (e.target.closest('[data-fa-prev]')) { if (ayEl) { ayEl.value = shiftMonth(state.ay, -1); load(); } return; }
            var row = e.target.closest('tr[data-fa-row]');
            if (row) {
                var k = row.getAttribute('data-fa-row');
                if (state.open[k]) delete state.open[k]; else state.open[k] = true;
                render();
            }
        });
        mod.addEventListener('keydown', function (e) {
            var row = e.target.closest && e.target.closest('tr[data-fa-row]');
            if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); row.click(); }
        });
    }

    function open() {
        bind();
        return load();
    }

    function init() {
        bind();
        var nav = document.querySelector('#main-nav-buttons button[data-target="module-fiyat-analizi"]');
        if (nav) nav.addEventListener('click', function () { setTimeout(open, 0); });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.FiyatAnalizi = { open: open, print: printReport, clearCache: function () { cache = {}; } };
})();
