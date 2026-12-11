// Hakediş > Dağıtım Analizi
// Puantajdan (yalnızca okuma) ay/fabrika/plaka bazında tek-vardiya dağıtımını çıkarır.
// Fiyat, ekleme-çıkarma ve plaka gizleme ayarları ayrı tabloda (dagitim_analizi_ayarlari)
// tutulur; hakediş hesaplarını ve puantajı ASLA değiştirmez.
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.DagitimAnalizi = api.public;
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const int = v => { const n = parseInt(String(v == null ? '' : v).trim(), 10); return Number.isFinite(n) ? n : 0; };
    const num = v => { if (v === null || v === undefined || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
    const keyOf = (donem, musteriId, aracId, bolge) => [donem, musteriId, aracId, bolge || 'Manisa'].join('|');

    function monthsBetween(from, to) {
        const out = [];
        if (!/^\d{4}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}$/.test(to || '')) return out;
        let [y, m] = from.split('-').map(Number);
        const [ty, tm] = to.split('-').map(Number);
        while ((y < ty || (y === ty && m <= tm)) && out.length < 36) {
            out.push(`${y}-${String(m).padStart(2, '0')}`);
            m++; if (m > 12) { m = 1; y++; }
        }
        return out;
    }

    // puantaj: [{arac_id, musteri_id, tarih, tek, vardiya, bolge}]
    // settings: Map(key -> ayar satırı)  vehicles/customers: id -> kayıt
    function aggregate({ puantaj, settings, vehicles, customers, prices }) {
        const rows = new Map();
        const ensure = (donem, musteriId, aracId, bolge) => {
            const key = keyOf(donem, musteriId, aracId, bolge);
            if (!rows.has(key)) {
                const v = vehicles[aracId] || {};
                rows.set(key, {
                    key, donem, musteri_id: musteriId, arac_id: aracId, bolge: bolge || 'Manisa',
                    fabrika: (customers[musteriId] && customers[musteriId].ad) || '?',
                    plaka: v.plaka || 'Bilinmiyor', mulkiyet: String(v.mulkiyet_durumu || 'Diğer').toUpperCase(),
                    sahip: v.firma_adi || '', tek: 0, vardiya: 0, kayitli: false
                });
            }
            return rows.get(key);
        };
        (puantaj || []).forEach(p => {
            if (!vehicles[p.arac_id]) return;
            const t = int(p.tek), v = int(p.vardiya);
            if (t <= 0 && v <= 0) return;
            const isDikkan = /D[İI]KKAN/i.test((customers[p.musteri_id] && customers[p.musteri_id].ad) || '');
            const r = ensure(String(p.tarih).slice(0, 7), p.musteri_id, p.arac_id, isDikkan ? 'İzmir' : (p.bolge || 'Manisa'));
            r.tek += t; r.vardiya += v;
        });
        // Elle eklenen satırlar (puantajı olmayanlar dahil)
        settings.forEach(s => {
            if (!vehicles[s.arac_id]) return;
            ensure(s.donem, s.musteri_id, s.arac_id, s.bolge);
        });
        return Array.from(rows.values()).map(r => {
            const s = settings.get(r.key) || {};
            r.puantaj_tek = r.tek; r.puantaj_vardiya = r.vardiya;
            r.tek_ek = int(s.tek_ek); r.vardiya_ek = int(s.vardiya_ek);
            r.tek_top = Math.max(0, r.tek + r.tek_ek); r.vardiya_top = Math.max(0, r.vardiya + r.vardiya_ek);
            const ref = (prices && prices.get && prices.get(r.key)) || {};
            r.tek_fiyat = num(s.tek_fiyat) !== null ? num(s.tek_fiyat) : (ref.tek_fiyat != null ? ref.tek_fiyat : null);
            r.vardiya_fiyat = num(s.vardiya_fiyat) !== null ? num(s.vardiya_fiyat) : (ref.vardiya_fiyat != null ? ref.vardiya_fiyat : null);
            r.fiyat_ozel = num(s.tek_fiyat) !== null || num(s.vardiya_fiyat) !== null;
            r.tutar = r.tek_top * (r.tek_fiyat || 0) + r.vardiya_top * (r.vardiya_fiyat || 0);
            r.gizli = !!s.gizli; r.not = s.not_metni || '';
            r.kayitli = !!settings.get(r.key);
            r.puantaj_yok = r.puantaj_tek === 0 && r.puantaj_vardiya === 0;
            return r;
        }).sort((a, b) => a.donem.localeCompare(b.donem) || a.fabrika.localeCompare(b.fabrika, 'tr') || a.plaka.localeCompare(b.plaka, 'tr'));
    }

    // groupKeys: satırdan grup anahtarı çıkaran fonksiyonlar dizisi değil, tek fonksiyon
    function summarize(rows, keyFn, labelFn) {
        const map = new Map();
        rows.forEach(r => {
            const k = keyFn(r);
            if (!map.has(k)) map.set(k, { key: k, label: labelFn(r), arac: new Set(), tek: 0, vardiya: 0, tutar: 0 });
            const g = map.get(k);
            g.arac.add(r.arac_id); g.tek += r.tek_top; g.vardiya += r.vardiya_top; g.tutar += r.tutar;
        });
        return Array.from(map.values()).map(g => ({ ...g, arac: g.arac.size }));
    }

    const pub = { aggregate, summarize, monthsBetween, keyOf, int, num };
    const ui = root && root.document ? buildUi(pub, root) : null;
    return { public: Object.assign(pub, ui || {}), ...pub };

    function buildUi(core, win) {
        const doc = win.document;
        const $ = id => doc.getElementById(id);
        const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const fmt = n => Number(n || 0).toLocaleString('tr-TR');
        const money = n => '₺' + Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const monthLabel = d => { const [y, m] = d.split('-'); return ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'][+m - 1] + ' ' + y; };
        const st = { rows: [], settings: new Map(), vehicles: {}, customers: {}, hakedisPrices: new Map(), token: 0 };
        const sb = () => win.supabaseClient;

        async function load() {
            if (!sb() || win.supabaseUrl === 'YOUR_SUPABASE_URL') return;
            const myToken = ++st.token;
            const body = $('dagitim-tbody');
            if (body) body.innerHTML = '<tr><td colspan="12" class="py-10 text-center text-gray-500 italic">Hesaplanıyor…</td></tr>';
            const from = $('dagitim-from').value || new Date().toISOString().slice(0, 7);
            const to = $('dagitim-to').value || from;
            const months = core.monthsBetween(from, to);
            if (!months.length) { if (body) body.innerHTML = '<tr><td colspan="12" class="py-10 text-center text-gray-500">Geçerli bir dönem aralığı seçin.</td></tr>'; return; }
            const last = months[months.length - 1].split('-').map(Number);
            const start = `${months[0]}-01`;
            const end = `${months[months.length - 1]}-${String(new Date(last[0], last[1], 0).getDate()).padStart(2, '0')}`;
            try {
                const [pz, ar, mu, ay, tn] = await Promise.all([
                    sb().from('musteri_servis_puantaj').select('arac_id, musteri_id, tarih, tek, vardiya, bolge').gte('tarih', start).lte('tarih', end),
                    sb().from('araclar').select('id, plaka, mulkiyet_durumu, firma_adi'),
                    sb().from('musteriler').select('id, ad'),
                    sb().from('dagitim_analizi_ayarlari').select('*').gte('donem', months[0]).lte('donem', months[months.length - 1]),
                    $('dagitim-hakedis-fiyat') && $('dagitim-hakedis-fiyat').checked
                        ? sb().from('musteri_arac_tanimlari').select('musteri_id, arac_id, bolge, donem, vardiya_fiyat, tek_fiyat').or(`donem.lte.${months[months.length - 1]},donem.is.null`)
                        : Promise.resolve({ data: [] })
                ]);
                if (myToken !== st.token) return;
                [pz, ar, mu].forEach(r => { if (r.error) throw r.error; });
                if (ay.error) { notify('Ayar tablosu okunamadı (migration uygulandı mı?): ' + ay.error.message, true); }
                st.vehicles = {}; (ar.data || []).forEach(a => st.vehicles[a.id] = a);
                st.customers = {}; (mu.data || []).forEach(m => st.customers[m.id] = m);
                st.settings = new Map(); (ay.data || []).forEach(s => st.settings.set(core.keyOf(s.donem, s.musteri_id, s.arac_id, s.bolge), s));
                st.hakedisPrices = new Map();
                const defs = tn.data || [];
                if (defs.length && win.HakedisCalculations) {
                    // Önce satırları çıkar, sonra her satır için hakediş fiyatını (salt okunur) bul
                    const tmp = core.aggregate({ puantaj: pz.data, settings: st.settings, vehicles: st.vehicles, customers: st.customers });
                    tmp.forEach(r => {
                        const d = win.HakedisCalculations.selectPriceDefinition(defs, { musteriId: r.musteri_id, aracId: r.arac_id, bolge: r.bolge, donem: r.donem });
                        if (d) st.hakedisPrices.set(r.key, { tek_fiyat: parseFloat(d.tek_fiyat) || 0, vardiya_fiyat: parseFloat(d.vardiya_fiyat) || 0 });
                    });
                }
                st.rows = core.aggregate({ puantaj: pz.data, settings: st.settings, vehicles: st.vehicles, customers: st.customers, prices: st.hakedisPrices });
                fillFilters();
                render();
            } catch (e) {
                console.error('Dağıtım analizi hatası:', e);
                if (body) body.innerHTML = `<tr><td colspan="12" class="py-10 text-center text-red-400">Veri alınamadı: ${esc(e.message || e)}</td></tr>`;
            }
        }

        function notify(msg, isErr) { if (win.showToast) win.showToast(msg, isErr ? 'error' : 'success'); else if (isErr) console.warn(msg); }

        function fillFilters() {
            const sel = $('dagitim-fabrika'); if (!sel) return;
            const cur = sel.value;
            const names = Array.from(new Set(st.rows.map(r => r.fabrika))).sort((a, b) => a.localeCompare(b, 'tr'));
            sel.innerHTML = '<option value="">Tüm fabrikalar</option>' + names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
            sel.value = names.includes(cur) ? cur : '';
            const dl = $('dagitim-plaka-list');
            if (dl) dl.innerHTML = Object.values(st.vehicles).map(v => `<option value="${esc(v.plaka)}">${esc(String(v.mulkiyet_durumu || ''))}</option>`).join('');
            const fl = $('dagitim-add-fabrika');
            if (fl) fl.innerHTML = Object.values(st.customers).sort((a, b) => String(a.ad).localeCompare(String(b.ad), 'tr')).map(m => `<option value="${esc(m.id)}">${esc(m.ad)}</option>`).join('');
        }

        function visibleRows() {
            const owner = ($('dagitim-owner') || {}).value || '';
            const fab = ($('dagitim-fabrika') || {}).value || '';
            const q = (($('dagitim-search') || {}).value || '').toLocaleUpperCase('tr').replace(/\s+/g, '');
            const showHidden = $('dagitim-show-hidden') && $('dagitim-show-hidden').checked;
            const noPz = ($('dagitim-puantaj') || {}).value || '';
            return st.rows.filter(r =>
                (!owner || r.mulkiyet === owner) && (!fab || r.fabrika === fab) &&
                (!q || r.plaka.toLocaleUpperCase('tr').replace(/\s+/g, '').includes(q)) &&
                (showHidden || !r.gizli) &&
                (!noPz || (noPz === 'yok' ? r.puantaj_yok : !r.puantaj_yok)));
        }

        function numInput(field, r, value, step) {
            return `<input type="number" step="${step}" data-dg="${field}" data-key="${esc(r.key)}" value="${value == null ? '' : value}" class="dagitim-input" ${field.endsWith('fiyat') ? 'placeholder="—"' : ''}>`;
        }

        function render() {
            const rows = visibleRows();
            const counted = rows.filter(r => !r.gizli);
            const tot = counted.reduce((a, r) => ({ tek: a.tek + r.tek_top, v: a.v + r.vardiya_top, t: a.t + r.tutar }), { tek: 0, v: 0, t: 0 });
            const setT = (id, v) => { const el = $(id); if (el) el.textContent = v; };
            setT('dagitim-kpi-tek', fmt(tot.tek)); setT('dagitim-kpi-vardiya', fmt(tot.v));
            setT('dagitim-kpi-arac', fmt(new Set(counted.map(r => r.arac_id)).size)); setT('dagitim-kpi-tutar', money(tot.t));

            // Fabrika × ay özeti
            const fab = core.summarize(counted, r => r.fabrika + '|' + r.donem, r => ({ fabrika: r.fabrika, donem: r.donem }));
            const fabBody = $('dagitim-ozet-tbody');
            if (fabBody) fabBody.innerHTML = fab.length ? fab.sort((a, b) => a.label.donem.localeCompare(b.label.donem) || a.label.fabrika.localeCompare(b.label.fabrika, 'tr')).map(g =>
                `<tr><td>${esc(monthLabel(g.label.donem))}</td><td><b>${esc(g.label.fabrika)}</b></td><td class="text-right">${fmt(g.arac)}</td><td class="text-right text-blue-300 font-bold">${fmt(g.tek)}</td><td class="text-right text-orange-300 font-bold">${fmt(g.vardiya)}</td><td class="text-right">${g.tutar ? money(g.tutar) : '—'}</td></tr>`).join('')
                : '<tr><td colspan="6" class="py-6 text-center text-gray-500">Kayıt yok</td></tr>';

            const body = $('dagitim-tbody');
            if (!body) return;
            body.innerHTML = rows.length ? rows.map(r => `
                <tr class="${r.gizli ? 'opacity-40' : ''}">
                    <td><input type="checkbox" data-dg-hide="${esc(r.key)}" ${r.gizli ? '' : 'checked'} title="Hesaba dahil / gizle"></td>
                    <td>${esc(monthLabel(r.donem))}</td>
                    <td>${esc(r.fabrika)}${r.bolge === 'İzmir' ? ' <small class="text-blue-400">İzmir</small>' : ''}</td>
                    <td><b>${esc(r.plaka)}</b>${r.puantaj_yok ? ' <small class="text-amber-400" title="Bu ay puantaj yok">puantaj yok</small>' : ''}</td>
                    <td><small>${esc(r.mulkiyet)}${r.sahip ? ' · ' + esc(r.sahip) : ''}</small></td>
                    <td class="text-right">${fmt(r.puantaj_tek)}</td>
                    <td class="text-right">${numInput('tek_ek', r, r.tek_ek || '', 1)}</td>
                    <td class="text-right font-bold text-blue-300">${fmt(r.tek_top)}</td>
                    <td class="text-right">${fmt(r.puantaj_vardiya)}</td>
                    <td class="text-right">${numInput('vardiya_ek', r, r.vardiya_ek || '', 1)}</td>
                    <td class="text-right font-bold text-orange-300">${fmt(r.vardiya_top)}</td>
                    <td class="text-right">${numInput('tek_fiyat', r, r.tek_fiyat, 0.01)}</td>
                    <td class="text-right">${numInput('vardiya_fiyat', r, r.vardiya_fiyat, 0.01)}</td>
                    <td class="text-right">${r.tutar ? money(r.tutar) : '—'}</td>
                    <td>${r.kayitli ? `<button type="button" data-dg-reset="${esc(r.key)}" title="Düzeltmeleri sıfırla" class="dagitim-link">sıfırla</button>` : ''}</td>
                </tr>`).join('') : '<tr><td colspan="15" class="py-10 text-center text-gray-500">Seçilen filtrelerde kayıt yok</td></tr>';
        }

        async function saveSetting(key, patch) {
            const r = st.rows.find(x => x.key === key); if (!r) return;
            const cur = st.settings.get(key) || {};
            const rec = {
                donem: r.donem, musteri_id: r.musteri_id, arac_id: r.arac_id, bolge: r.bolge,
                tek_ek: core.int(cur.tek_ek), vardiya_ek: core.int(cur.vardiya_ek),
                tek_fiyat: cur.tek_fiyat == null ? null : cur.tek_fiyat, vardiya_fiyat: cur.vardiya_fiyat == null ? null : cur.vardiya_fiyat,
                gizli: !!cur.gizli, not_metni: cur.not_metni || null, ...patch, updated_at: new Date().toISOString()
            };
            const { data, error } = await sb().from('dagitim_analizi_ayarlari').upsert([rec], { onConflict: 'donem,musteri_id,arac_id,bolge' }).select().single();
            if (error) { notify('Kaydedilemedi: ' + error.message, true); return; }
            st.settings.set(key, data);
            await load();
        }

        async function resetSetting(key) {
            const s = st.settings.get(key); if (!s) return;
            // Yalnızca bu analiz ayarı silinir; puantaj ve hakediş verisine dokunulmaz.
            const { error } = await sb().from('dagitim_analizi_ayarlari').delete().eq('id', s.id);
            if (error) { notify('Sıfırlanamadı: ' + error.message, true); return; }
            await load();
        }

        function exportCsv() {
            const rows = visibleRows().filter(r => !r.gizli);
            const head = ['Dönem', 'Fabrika', 'Bölge', 'Plaka', 'Mülkiyet', 'Tek', 'Vardiya', 'Tek Fiyat', 'Vardiya Fiyat', 'Tutar'];
            const lines = [head].concat(rows.map(r => [r.donem, r.fabrika, r.bolge, r.plaka, r.mulkiyet, r.tek_top, r.vardiya_top, r.tek_fiyat ?? '', r.vardiya_fiyat ?? '', r.tutar]));
            const csv = '﻿' + lines.map(l => l.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
            const a = doc.createElement('a');
            a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
            a.download = `dagitim-analizi-${$('dagitim-from').value}_${$('dagitim-to').value}.csv`;
            a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }

        async function addManual() {
            const plaka = ($('dagitim-add-plaka').value || '').trim();
            const veh = Object.values(st.vehicles).find(v => String(v.plaka).replace(/\s+/g, '').toLocaleUpperCase('tr') === plaka.replace(/\s+/g, '').toLocaleUpperCase('tr'));
            const musteriId = $('dagitim-add-fabrika').value;
            const donem = $('dagitim-add-donem').value;
            if (!veh || !musteriId || !donem) { notify('Dönem, fabrika ve sistemde kayıtlı bir plaka seçin.', true); return; }
            const bolge = /D[İI]KKAN/i.test((st.customers[musteriId] || {}).ad || '') ? 'İzmir' : 'Manisa';
            const key = core.keyOf(donem, musteriId, veh.id, bolge);
            const cur = st.settings.get(key) || {};
            const rec = {
                donem, musteri_id: musteriId, arac_id: veh.id, bolge,
                tek_ek: core.int(cur.tek_ek) + core.int($('dagitim-add-tek').value),
                vardiya_ek: core.int(cur.vardiya_ek) + core.int($('dagitim-add-vardiya').value),
                tek_fiyat: cur.tek_fiyat ?? null, vardiya_fiyat: cur.vardiya_fiyat ?? null, gizli: false, not_metni: cur.not_metni || null,
                updated_at: new Date().toISOString()
            };
            const { error } = await sb().from('dagitim_analizi_ayarlari').upsert([rec], { onConflict: 'donem,musteri_id,arac_id,bolge' });
            if (error) { notify('Eklenemedi: ' + error.message, true); return; }
            ['dagitim-add-plaka', 'dagitim-add-tek', 'dagitim-add-vardiya'].forEach(id => { $(id).value = ''; });
            await load();
        }

        doc.addEventListener('change', e => {
            const t = e.target; if (!t || !t.closest || !t.closest('#content-dagitim')) return;
            if (t.dataset.dg) {
                const patch = {};
                patch[t.dataset.dg] = t.dataset.dg.endsWith('fiyat') ? core.num(t.value) : core.int(t.value);
                // Girilen "toplam" değil "ek" miktarıdır: puantaja eklenir/çıkarılır (negatif olabilir)
                saveSetting(t.dataset.key, patch);
            } else if (t.dataset.dgHide) {
                saveSetting(t.dataset.dgHide, { gizli: !t.checked });
            } else if (['dagitim-owner', 'dagitim-fabrika', 'dagitim-puantaj', 'dagitim-show-hidden'].includes(t.id)) {
                render();
            } else if (['dagitim-from', 'dagitim-to', 'dagitim-hakedis-fiyat'].includes(t.id)) {
                load();
            }
        });
        doc.addEventListener('input', e => { if (e.target && e.target.id === 'dagitim-search') render(); });
        doc.addEventListener('click', e => {
            const b = e.target && e.target.closest ? e.target.closest('[data-dg-reset],#dagitim-export,#dagitim-add-btn,#dagitim-hide-shown,#dagitim-show-all') : null;
            if (!b) return;
            if (b.dataset.dgReset) resetSetting(b.dataset.dgReset);
            else if (b.id === 'dagitim-export') exportCsv();
            else if (b.id === 'dagitim-add-btn') addManual();
            else if (b.id === 'dagitim-hide-shown') bulkHide(true);
            else if (b.id === 'dagitim-show-all') bulkHide(false);
        });

        async function bulkHide(hide) {
            const rows = visibleRows().filter(r => (r.gizli ? 1 : 0) !== (hide ? 1 : 0));
            if (!rows.length) return;
            if (hide && !win.confirm(`Listedeki ${rows.length} satır hesaptan gizlensin mi? (Sonradan geri açılabilir)`)) return;
            const recs = rows.map(r => { const s = st.settings.get(r.key) || {}; return {
                donem: r.donem, musteri_id: r.musteri_id, arac_id: r.arac_id, bolge: r.bolge,
                tek_ek: core.int(s.tek_ek), vardiya_ek: core.int(s.vardiya_ek), tek_fiyat: s.tek_fiyat ?? null, vardiya_fiyat: s.vardiya_fiyat ?? null,
                gizli: hide, not_metni: s.not_metni || null, updated_at: new Date().toISOString() }; });
            const { error } = await sb().from('dagitim_analizi_ayarlari').upsert(recs, { onConflict: 'donem,musteri_id,arac_id,bolge' });
            if (error) { notify('Kaydedilemedi: ' + error.message, true); return; }
            await load();
        }

        function init() {
            const f = $('dagitim-from'), t = $('dagitim-to');
            if (f && !f.value) { const now = new Date().toISOString().slice(0, 7); f.value = now; if (t) t.value = now; const a = $('dagitim-add-donem'); if (a) a.value = now; }
            return load();
        }
        return { fetchDagitimAnalizi: init };
    }
}));
if (typeof window !== 'undefined') window.fetchDagitimAnalizi = window.DagitimAnalizi && window.DagitimAnalizi.fetchDagitimAnalizi;
