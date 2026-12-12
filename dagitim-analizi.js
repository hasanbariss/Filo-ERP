// Hakediş > Dağıtım Analizi
// Puantajdan (yalnızca okuma) ay/fabrika/plaka bazında tek-vardiya dağıtımını çıkarır.
// Fiyat, ekleme-çıkarma, hesaptan çıkarma ve plaka grupları ayrı tablolarda
// (dagitim_analizi_ayarlari, dagitim_analizi_gruplari) tutulur; hakediş hesaplarını
// ve puantajı ASLA değiştirmez.
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.DagitimAnalizi = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    // ------------------------------------------------------------------
    // Saf hesap fonksiyonları (testlerde de kullanılır)
    // ------------------------------------------------------------------
    const int = v => { const n = parseInt(String(v == null ? '' : v).trim(), 10); return Number.isFinite(n) ? n : 0; };
    const num = v => { if (v === null || v === undefined || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
    const keyOf = (donem, musteriId, aracId, bolge) => [donem, musteriId, aracId, bolge || 'Manisa'].join('|');
    const OWNERS = ['ozmal', 'taseron', 'diger'];
    const OWNER_LABEL = { ozmal: 'Özmal', taseron: 'Taşeron', diger: 'Diğer' };
    const ownerKey = m => (m === 'ÖZMAL' ? 'ozmal' : m === 'TAŞERON' ? 'taseron' : 'diger');
    const trCmp = (a, b) => String(a).localeCompare(String(b), 'tr');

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
    function prevMonth(m) { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; }
    function pctChange(cur, prev) { return prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null; }

    // puantaj: [{arac_id, musteri_id, tarih, tek, vardiya, bolge}]
    // settings: Map(key -> ayar satırı)  vehicles/customers: id -> kayıt  prices: Map(key -> {tek_fiyat, vardiya_fiyat})
    function aggregate({ puantaj, settings, vehicles, customers, prices }) {
        settings = settings || new Map();
        const rows = new Map();
        const ensure = (donem, musteriId, aracId, bolge) => {
            const key = keyOf(donem, musteriId, aracId, bolge);
            if (!rows.has(key)) {
                const v = vehicles[aracId] || {};
                const mulkiyet = String(v.mulkiyet_durumu || 'Diğer').toLocaleUpperCase('tr');
                rows.set(key, {
                    key, donem, musteri_id: musteriId, arac_id: aracId, bolge: bolge || 'Manisa',
                    fabrika: (customers[musteriId] && customers[musteriId].ad) || '?',
                    plaka: v.plaka || 'Bilinmiyor', mulkiyet, owner: ownerKey(mulkiyet),
                    sahip: v.firma_adi || '', tek: 0, vardiya: 0, gun: new Set()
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
            r.tek += t; r.vardiya += v; r.gun.add(String(p.tarih).slice(0, 10));
        });
        // Elle eklenen satırlar (puantajı olmayanlar dahil)
        settings.forEach(s => {
            if (!vehicles[s.arac_id] || !s.donem || !s.musteri_id) return;
            ensure(s.donem, s.musteri_id, s.arac_id, s.bolge);
        });
        return Array.from(rows.values()).map(r => {
            const s = settings.get(r.key) || null;
            const set = s || {};
            r.puantaj_tek = r.tek; r.puantaj_vardiya = r.vardiya; r.gun_sayisi = r.gun.size; delete r.gun;
            r.tek_ek = int(set.tek_ek); r.vardiya_ek = int(set.vardiya_ek);
            r.tek_top = Math.max(0, r.tek + r.tek_ek); r.vardiya_top = Math.max(0, r.vardiya + r.vardiya_ek);
            const ref = (prices && prices.get && prices.get(r.key)) || {};
            const ownTek = num(set.tek_fiyat), ownVar = num(set.vardiya_fiyat);
            r.tek_fiyat = ownTek !== null ? ownTek : (ref.tek_fiyat != null ? ref.tek_fiyat : null);
            r.vardiya_fiyat = ownVar !== null ? ownVar : (ref.vardiya_fiyat != null ? ref.vardiya_fiyat : null);
            r.fiyat_kaynak = ownTek !== null || ownVar !== null ? 'ozel' : (ref.tek_fiyat != null || ref.vardiya_fiyat != null ? 'hakedis' : '');
            r.tek_tutar = r.tek_top * (r.tek_fiyat || 0);
            r.vardiya_tutar = r.vardiya_top * (r.vardiya_fiyat || 0);
            r.tutar = r.tek_tutar + r.vardiya_tutar;
            r.gizli = !!set.gizli; r.not = set.not_metni || '';
            r.kayitli = !!s;
            r.duzeltildi = r.tek_ek !== 0 || r.vardiya_ek !== 0 || ownTek !== null || ownVar !== null || !!set.not_metni;
            r.puantaj_yok = r.puantaj_tek === 0 && r.puantaj_vardiya === 0;
            return r;
        }).sort((a, b) => a.donem.localeCompare(b.donem) || trCmp(a.fabrika, b.fabrika) || trCmp(a.plaka, b.plaka));
    }

    // Bir satır kümesinin toplamları (hesaptan çıkarılanlar sayılmaz)
    function totals(rows, ratio) {
        const t = { tek: 0, vardiya: 0, tutar: 0, tek_tutar: 0, vardiya_tutar: 0, sefer: 0, plaka: new Set(), fabrika: new Set(), satir: 0,
            owner: { ozmal: { tek: 0, vardiya: 0, plaka: new Set() }, taseron: { tek: 0, vardiya: 0, plaka: new Set() }, diger: { tek: 0, vardiya: 0, plaka: new Set() } } };
        rows.forEach(r => {
            if (r.gizli) return;
            t.tek += r.tek_top; t.vardiya += r.vardiya_top; t.tutar += r.tutar;
            t.tek_tutar += r.tek_tutar; t.vardiya_tutar += r.vardiya_tutar;
            t.plaka.add(r.arac_id); t.fabrika.add(r.musteri_id); t.satir++;
            const o = t.owner[r.owner] || t.owner.diger;
            o.tek += r.tek_top; o.vardiya += r.vardiya_top; o.plaka.add(r.arac_id);
        });
        t.sefer = t.tek + t.vardiya * (ratio == null ? 2 : ratio);
        return t;
    }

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

    // Fabrika × mülkiyet kırılımı. mergeMonths=false ise her ay ayrı satır.
    function fabrikaBreakdown(rows, mergeMonths) {
        const map = new Map();
        const cell = () => ({ plaka: new Set(), tek: 0, vardiya: 0, tutar: 0 });
        rows.forEach(r => {
            if (r.gizli) return;
            const k = mergeMonths ? r.musteri_id : r.donem + '|' + r.musteri_id;
            if (!map.has(k)) map.set(k, { key: k, musteri_id: r.musteri_id, fabrika: r.fabrika, donem: mergeMonths ? null : r.donem, own: { ozmal: cell(), taseron: cell(), diger: cell() }, top: cell() });
            const g = map.get(k);
            [g.own[r.owner] || g.own.diger, g.top].forEach(c => { c.plaka.add(r.arac_id); c.tek += r.tek_top; c.vardiya += r.vardiya_top; c.tutar += r.tutar; });
        });
        return Array.from(map.values()).sort((a, b) => String(a.donem || '').localeCompare(String(b.donem || '')) || trCmp(a.fabrika, b.fabrika));
    }

    // Eski basit pivot (fabrika × ay); testlerle uyum için korunur.
    function pivot(rows, months) {
        const map = new Map();
        rows.forEach(r => {
            if (!map.has(r.fabrika)) map.set(r.fabrika, { fabrika: r.fabrika, cells: {}, toplam: { tek: 0, vardiya: 0, tutar: 0 } });
            const f = map.get(r.fabrika);
            const c = f.cells[r.donem] || (f.cells[r.donem] = { tek: 0, vardiya: 0, tutar: 0 });
            c.tek += r.tek_top; c.vardiya += r.vardiya_top; c.tutar += r.tutar;
            f.toplam.tek += r.tek_top; f.toplam.vardiya += r.vardiya_top; f.toplam.tutar += r.tutar;
        });
        return { months, rows: Array.from(map.values()).sort((a, b) => trCmp(a.fabrika, b.fabrika)) };
    }

    // Esnek pivot: dim = fabrika | plaka | mulkiyet | fabrika_plaka | plaka_fabrika
    // Döner: { months, lines:[{label, level, sub, cells:{ay:{tek,vardiya,tutar}}, total}], colTotals, grand }
    function pivotBy(rows, months, dim) {
        const emptyCell = () => ({ tek: 0, vardiya: 0, tutar: 0 });
        const add = (c, r) => { c.tek += r.tek_top; c.vardiya += r.vardiya_top; c.tutar += r.tutar; };
        const node = (label, sub) => ({ label, sub: sub || '', cells: {}, total: emptyCell(), children: new Map(), plaka: new Set() });
        const put = (n, r) => { add(n.cells[r.donem] || (n.cells[r.donem] = emptyCell()), r); add(n.total, r); n.plaka.add(r.arac_id); };
        const first = { fabrika: r => [r.fabrika, ''], plaka: r => [r.plaka, OWNER_LABEL[r.owner]], mulkiyet: r => [OWNER_LABEL[r.owner], ''],
            fabrika_plaka: r => [r.fabrika, ''], plaka_fabrika: r => [r.plaka, OWNER_LABEL[r.owner]] }[dim] || (r => [r.fabrika, '']);
        const second = dim === 'fabrika_plaka' ? r => [r.plaka, OWNER_LABEL[r.owner]] : dim === 'plaka_fabrika' ? r => [r.fabrika, ''] : null;
        const top = new Map();
        const colTotals = {}; const grand = emptyCell();
        rows.forEach(r => {
            if (r.gizli) return;
            const [l1, s1] = first(r);
            if (!top.has(l1)) top.set(l1, node(l1, s1));
            const n = top.get(l1); put(n, r);
            if (second) {
                const [l2, s2] = second(r);
                if (!n.children.has(l2)) n.children.set(l2, node(l2, s2));
                put(n.children.get(l2), r);
            }
            add(colTotals[r.donem] || (colTotals[r.donem] = emptyCell()), r); add(grand, r);
        });
        const lines = [];
        Array.from(top.values()).sort((a, b) => trCmp(a.label, b.label)).forEach(n => {
            lines.push({ label: n.label, sub: n.sub, level: 0, cells: n.cells, total: n.total, plaka: n.plaka.size, hasChildren: !!second });
            if (second) Array.from(n.children.values()).sort((a, b) => trCmp(a.label, b.label))
                .forEach(c => lines.push({ label: c.label, sub: c.sub, level: 1, parent: n.label, cells: c.cells, total: c.total, plaka: c.plaka.size }));
        });
        return { months, lines, colTotals, grand };
    }

    // Detay tablosu gruplaması: by = fabrika | plaka | donem | mulkiyet | none
    function groupRows(rows, by) {
        if (by === 'none') return [{ key: '*', label: 'Tüm satırlar', rows }];
        const keyFn = { fabrika: r => r.musteri_id + '|' + r.bolge, plaka: r => r.arac_id, donem: r => r.donem, mulkiyet: r => r.owner }[by] || (r => r.musteri_id);
        const labelFn = { fabrika: r => r.fabrika + (r.bolge === 'İzmir' ? ' (İzmir)' : ''), plaka: r => r.plaka, donem: r => r.donem, mulkiyet: r => OWNER_LABEL[r.owner] }[by] || (r => r.fabrika);
        const map = new Map();
        rows.forEach(r => {
            const k = keyFn(r);
            if (!map.has(k)) map.set(k, { key: by + ':' + k, label: labelFn(r), rows: [] });
            map.get(k).rows.push(r);
        });
        const out = Array.from(map.values());
        return by === 'donem' ? out.sort((a, b) => a.label.localeCompare(b.label)) : out.sort((a, b) => trCmp(a.label, b.label));
    }

    function sortRows(rows, col, dir, ratio) {
        if (!col) return rows;
        const m = dir === 'desc' ? -1 : 1;
        const val = {
            donem: r => r.donem, plaka: r => r.plaka, fabrika: r => r.fabrika, mulkiyet: r => r.owner,
            tek: r => r.tek_top, vardiya: r => r.vardiya_top, sefer: r => r.tek_top + r.vardiya_top * (ratio == null ? 2 : ratio),
            tutar: r => r.tutar, gun: r => r.gun_sayisi, puantaj_tek: r => r.puantaj_tek, puantaj_vardiya: r => r.puantaj_vardiya
        }[col];
        if (!val) return rows;
        return rows.slice().sort((a, b) => {
            const x = val(a), y = val(b);
            return (typeof x === 'number' ? x - y : trCmp(x, y)) * m || trCmp(a.plaka, b.plaka);
        });
    }

    const core = { aggregate, totals, summarize, fabrikaBreakdown, pivot, pivotBy, groupRows, sortRows, pctChange, prevMonth, monthsBetween, keyOf, int, num, ownerKey, OWNER_LABEL };
    if (root && root.document) Object.assign(core, buildUi(core, root));
    return core;

    // ------------------------------------------------------------------
    // Arayüz
    // ------------------------------------------------------------------
    function buildUi(core, win) {
        const doc = win.document;
        const $ = id => doc.getElementById(id);
        const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const fmt = n => Number(n || 0).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
        const money = n => '₺' + Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
        const monthLabel = d => { const [y, m] = String(d).split('-'); return MONTHS[+m - 1] ? MONTHS[+m - 1] + ' ' + y : d; };
        const monthShort = d => { const [y, m] = String(d).split('-'); return MONTHS[+m - 1] ? MONTHS[+m - 1].slice(0, 3) + ' ' + y.slice(2) : d; };
        const sb = () => win.supabaseClient;
        const LS_OPTS = 'bf:dagitim:opts', LS_PLATES = 'bf:dagitim:plates';
        const readLS = (k, d) => { try { const v = JSON.parse(win.localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
        const writeLS = (k, v) => { try { win.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* yoksay */ } };

        const defaults = { tab: 'ozet', pivotDim: 'fabrika', pivotMetric: 'ikisi', pivotHeat: true, mergeMonths: true, showPrices: false,
            kdv: 20, ratio: 2, showExcluded: false, groupBy: 'fabrika', sortCol: '', sortDir: 'asc', hakedisFiyat: false, onlyEdited: false, puantaj: '' };
        const st = {
            token: 0, built: false,
            raw: { puantaj: [], vehicles: {}, customers: {}, settings: new Map(), groups: [], prices: new Map(), allVehicles: [] },
            months: [], allRows: [], rows: [],
            opts: Object.assign({}, defaults, readLS(LS_OPTS, {})),
            plates: (() => { const p = readLS(LS_PLATES, null); return Array.isArray(p) ? new Set(p) : null; })(),
            selected: new Set(), collapsed: new Set(), order: [], lastIdx: -1, pickerQuery: '', pickerOpen: true
        };
        const saveOpts = () => writeLS(LS_OPTS, st.opts);
        const savePlates = () => writeLS(LS_PLATES, st.plates ? Array.from(st.plates) : null);
        const notify = (msg, isErr) => { if (typeof win.showToast === 'function') win.showToast(msg, isErr ? 'error' : 'success'); else if (isErr) win.alert(msg); };

        // ---------------- İskelet ----------------
        function build() {
            const host = $('content-dagitim');
            if (!host || st.built) return !!host;
            st.built = true;
            const now = new Date().toISOString().slice(0, 7);
            host.innerHTML = `
<div class="dg-head">
  <div><h3>Dağıtım Analizi</h3><p>Fabrikalara ay ay dağıtılan tek / vardiya. Puantajdan okunur; buradaki fiyat, ek ve hariç tutmalar hakedişi etkilemez.</p></div>
  <div class="dg-head-actions">
    <details class="dg-menu"><summary><i data-lucide="download"></i> Dışa aktar</summary><div>
      <button type="button" data-dg-act="xlsx">Excel (özet + pivot + detay)</button>
      <button type="button" data-dg-act="pdf">PDF raporu</button>
      <button type="button" data-dg-act="csv">CSV (detay)</button>
    </div></details>
    <button type="button" class="dg-btn" data-dg-act="reload" title="Yeniden yükle"><i data-lucide="refresh-cw"></i></button>
  </div>
</div>
<div class="dg-filters">
  <div class="dg-period">
    <label>Dönem <input type="month" id="dagitim-from" value="${now}"></label>
    <span>→</span>
    <input type="month" id="dagitim-to" value="${now}" aria-label="Bitiş ayı">
    <div class="dg-presets">
      <button type="button" data-dg-preset="0">Bu ay</button><button type="button" data-dg-preset="1">Geçen ay</button>
      <button type="button" data-dg-preset="3">Son 3 ay</button><button type="button" data-dg-preset="6">Son 6 ay</button><button type="button" data-dg-preset="y">Bu yıl</button>
    </div>
  </div>
  <div class="dg-filter-row">
    <select id="dagitim-fabrika" aria-label="Fabrika"><option value="">Tüm fabrikalar</option></select>
    <div class="dg-seg" id="dagitim-owner-seg" role="group" aria-label="Mülkiyet">
      <button type="button" data-dg-owner="">Tümü</button><button type="button" data-dg-owner="ozmal">Özmal</button><button type="button" data-dg-owner="taseron">Taşeron</button><button type="button" data-dg-owner="diger">Diğer</button>
    </div>
    <select id="dagitim-puantaj" aria-label="Puantaj durumu">
      <option value="">Puantajlı + puantajsız</option><option value="var">Sadece puantajı olan</option><option value="yok">Sadece puantajı olmayan (elle eklenen)</option>
    </select>
    <label class="dg-check"><input type="checkbox" id="dagitim-only-edited"> Sadece düzeltilmiş</label>
    <label class="dg-check"><input type="checkbox" id="dagitim-show-excluded"> Hariç tutulanları göster</label>
    <button type="button" class="dg-link" data-dg-act="clear-filters">Filtreleri temizle</button>
  </div>
  <div class="dg-filter-row dg-calc">
    <label class="dg-check"><input type="checkbox" id="dagitim-show-prices"> Fiyat / tutar hesapla</label>
    <label class="dg-check"><input type="checkbox" id="dagitim-hakedis-fiyat"> Boş fiyatları hakedişten getir (salt okunur)</label>
    <label class="dg-inline">KDV % <input type="number" id="dagitim-kdv" min="0" step="1"></label>
    <label class="dg-inline" title="Toplam sefer hesabında 1 vardiyanın kaç teke denk sayılacağı">1 vardiya = <input type="number" id="dagitim-ratio" min="0" step="0.5"> tek</label>
  </div>
  <div id="dagitim-active-filters" class="dg-chips"></div>
</div>
<div id="dagitim-kpis" class="dg-kpis"></div>
<div class="dg-layout">
  <aside class="dg-picker" id="dagitim-picker">
    <div class="dg-picker-head">
      <strong>Plaka seçimi</strong><span id="dagitim-picker-count"></span>
      <button type="button" class="dg-icon" data-dg-act="toggle-picker" title="Paneli daralt/genişlet"><i data-lucide="panel-left-close"></i></button>
    </div>
    <div class="dg-picker-body">
      <input type="search" id="dagitim-picker-search" placeholder="Plaka, firma veya fabrika ara…">
      <div class="dg-picker-quick">
        <button type="button" data-dg-pick="all">Tümü</button><button type="button" data-dg-pick="none">Hiçbiri</button>
        <button type="button" data-dg-pick="invert">Ters çevir</button><button type="button" data-dg-pick="found" title="Arama sonucundakileri seç, diğerlerini bırak">Sadece bulunanlar</button>
      </div>
      <div class="dg-picker-groups">
        <select id="dagitim-grup" aria-label="Kayıtlı plaka grubu"><option value="">Kayıtlı grup seç…</option></select>
        <div class="dg-picker-quick">
          <button type="button" data-dg-act="group-save">Seçimi kaydet</button>
          <button type="button" data-dg-act="group-update">Grubu güncelle</button>
          <button type="button" data-dg-act="group-del">Sil</button>
        </div>
      </div>
      <div id="dagitim-picker-list" class="dg-picker-list"></div>
    </div>
  </aside>
  <section class="dg-main">
    <div class="dg-tabs" role="tablist">
      <button type="button" data-dg-tab="ozet">Fabrika özeti</button>
      <button type="button" data-dg-tab="pivot">Pivot (ay ay)</button>
      <button type="button" data-dg-tab="detay">Plaka detayı</button>
    </div>
    <div id="dagitim-tab-ozet" class="dg-tab"></div>
    <div id="dagitim-tab-pivot" class="dg-tab"></div>
    <div id="dagitim-tab-detay" class="dg-tab"></div>
  </section>
</div>`;
            host.addEventListener('click', onClick);
            host.addEventListener('change', onChange);
            host.addEventListener('input', onInput);
            host.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.dg-num, .dg-note')) e.target.blur(); });
            syncOptionInputs();
            return true;
        }

        function syncOptionInputs() {
            const o = st.opts;
            const set = (id, prop, v) => { const el = $(id); if (el) el[prop] = v; };
            set('dagitim-show-prices', 'checked', o.showPrices);
            set('dagitim-hakedis-fiyat', 'checked', o.hakedisFiyat);
            set('dagitim-kdv', 'value', o.kdv);
            set('dagitim-ratio', 'value', o.ratio);
            set('dagitim-show-excluded', 'checked', o.showExcluded);
            set('dagitim-only-edited', 'checked', o.onlyEdited);
            set('dagitim-puantaj', 'value', o.puantaj || '');
            doc.querySelectorAll('#content-dagitim [data-dg-owner]').forEach(b => b.classList.toggle('is-active', (b.dataset.dgOwner || '') === (o.owner || '')));
            doc.querySelectorAll('#content-dagitim [data-dg-tab]').forEach(b => b.classList.toggle('is-active', b.dataset.dgTab === o.tab));
            ['ozet', 'pivot', 'detay'].forEach(t => { const el = $('dagitim-tab-' + t); if (el) el.hidden = t !== o.tab; });
            const host = $('content-dagitim'); if (host) host.classList.toggle('dg-prices-on', !!o.showPrices);
            const picker = $('dagitim-picker'); if (picker) picker.classList.toggle('is-collapsed', !st.pickerOpen);
        }

        // ---------------- Veri ----------------
        async function load() {
            if (!build()) return;
            if (!sb() || win.supabaseUrl === 'YOUR_SUPABASE_URL') return;
            const myToken = ++st.token;
            const from = $('dagitim-from').value || new Date().toISOString().slice(0, 7);
            let to = $('dagitim-to').value || from;
            if (to < from) { to = from; $('dagitim-to').value = to; }
            const months = core.monthsBetween(from, to);
            if (!months.length) return;
            setLoading(true);
            const first = core.prevMonth(months[0]);
            const lastParts = months[months.length - 1].split('-').map(Number);
            const start = `${first}-01`;
            const end = `${months[months.length - 1]}-${String(new Date(lastParts[0], lastParts[1], 0).getDate()).padStart(2, '0')}`;
            try {
                const [pz, ar, mu, ay, gr, tn] = await Promise.all([
                    sb().from('musteri_servis_puantaj').select('arac_id, musteri_id, tarih, tek, vardiya, bolge').gte('tarih', start).lte('tarih', end),
                    sb().from('araclar').select('id, plaka, mulkiyet_durumu, firma_adi'),
                    sb().from('musteriler').select('id, ad'),
                    sb().from('dagitim_analizi_ayarlari').select('*').gte('donem', first).lte('donem', months[months.length - 1]),
                    sb().from('dagitim_analizi_gruplari').select('*').order('ad'),
                    st.opts.hakedisFiyat
                        ? sb().from('musteri_arac_tanimlari').select('musteri_id, arac_id, bolge, donem, vardiya_fiyat, tek_fiyat').or(`donem.lte.${months[months.length - 1]},donem.is.null`)
                        : Promise.resolve({ data: [] })
                ]);
                if (myToken !== st.token) return;
                [pz, ar, mu].forEach(r => { if (r.error) throw r.error; });
                if (ay.error) notify('Dağıtım ayarları okunamadı: ' + ay.error.message, true);
                const raw = st.raw;
                raw.puantaj = pz.data || [];
                raw.allVehicles = (ar.data || []).slice().sort((a, b) => trCmp(a.plaka, b.plaka));
                raw.vehicles = {}; raw.allVehicles.forEach(a => { raw.vehicles[a.id] = a; });
                raw.customers = {}; (mu.data || []).forEach(m => { raw.customers[m.id] = m; });
                raw.settings = new Map(); (ay.data || []).forEach(s => raw.settings.set(core.keyOf(s.donem, s.musteri_id, s.arac_id, s.bolge), s));
                raw.groups = gr && !gr.error ? (gr.data || []) : [];
                raw.prices = new Map();
                const defs = (tn && tn.data) || [];
                if (defs.length && win.HakedisCalculations) {
                    core.aggregate({ puantaj: raw.puantaj, settings: raw.settings, vehicles: raw.vehicles, customers: raw.customers }).forEach(r => {
                        const d = win.HakedisCalculations.selectPriceDefinition(defs, { musteriId: r.musteri_id, aracId: r.arac_id, bolge: r.bolge, donem: r.donem });
                        if (d) raw.prices.set(r.key, { tek_fiyat: parseFloat(d.tek_fiyat) || 0, vardiya_fiyat: parseFloat(d.vardiya_fiyat) || 0 });
                    });
                }
                st.months = months;
                recompute();
            } catch (e) {
                console.error('Dağıtım analizi hatası:', e);
                const el = $('dagitim-tab-' + st.opts.tab);
                if (el) el.innerHTML = `<div class="dg-empty is-error">Veri alınamadı: ${esc(e.message || e)}</div>`;
            } finally {
                if (myToken === st.token) setLoading(false);
            }
        }

        function setLoading(on) { const h = $('content-dagitim'); if (h) h.classList.toggle('is-loading', on); }

        function recompute() {
            const raw = st.raw;
            st.allRows = core.aggregate({ puantaj: raw.puantaj, settings: raw.settings, vehicles: raw.vehicles, customers: raw.customers, prices: raw.prices });
            st.rows = st.allRows.filter(r => r.donem >= st.months[0]);
            const keys = new Set(tableRows().map(r => r.key));
            st.selected.forEach(k => { if (!keys.has(k)) st.selected.delete(k); });
            fillSelects();
            render();
        }

        function fillSelects() {
            const raw = st.raw;
            const sel = $('dagitim-fabrika');
            if (sel) {
                const cur = sel.value;
                const fabs = new Map(); st.rows.forEach(r => fabs.set(r.musteri_id, r.fabrika));
                const list = Array.from(fabs.entries()).sort((a, b) => trCmp(a[1], b[1]));
                sel.innerHTML = '<option value="">Tüm fabrikalar (' + list.length + ')</option>' + list.map(([id, ad]) => `<option value="${esc(id)}">${esc(ad)}</option>`).join('');
                sel.value = fabs.has(cur) ? cur : '';
            }
            const gs = $('dagitim-grup');
            if (gs) {
                const gc = gs.value;
                gs.innerHTML = '<option value="">Kayıtlı grup seç…</option>' + raw.groups.map(g => `<option value="${esc(g.id)}">${esc(g.ad)} (${(g.arac_idler || []).length})</option>`).join('');
                gs.value = raw.groups.some(g => String(g.id) === gc) ? gc : '';
            }
        }

        // ---------------- Filtreler ----------------
        // base: dönem içi satırlar (includePrev ile önceki ay da); plaka seçimi hariç tüm filtreler
        function baseRows(includePrev) {
            const o = st.opts;
            const fab = ($('dagitim-fabrika') || {}).value || '';
            return (includePrev ? st.allRows : st.rows).filter(r =>
                (!fab || r.musteri_id === fab) &&
                (!o.owner || r.owner === o.owner) &&
                (!o.puantaj || (o.puantaj === 'yok' ? r.puantaj_yok : !r.puantaj_yok)) &&
                (!o.onlyEdited || r.duzeltildi || r.gizli));
        }
        const plateOk = r => !st.plates || st.plates.has(r.arac_id);
        // Hesaba giren satırlar (hariç tutulanlar totals() içinde düşülür)
        function scopeRows(includePrev) { return baseRows(includePrev).filter(plateOk); }
        // Tabloda görünen satırlar
        function tableRows() { return scopeRows(false).filter(r => st.opts.showExcluded || !r.gizli); }

        // ---------------- Çizim ----------------
        function render() {
            const a = doc.activeElement;
            const focus = a && a.dataset && a.dataset.dgField ? { f: a.dataset.dgField, k: a.dataset.key } : null;
            syncOptionInputs();
            renderChips();
            renderPicker();
            renderKpis();
            if (st.opts.tab === 'ozet') renderOzet();
            else if (st.opts.tab === 'pivot') renderPivot();
            else renderDetay();
            if (win.lucide && win.lucide.createIcons) win.lucide.createIcons();
            if (focus) {
                const el = Array.from(doc.querySelectorAll('#content-dagitim [data-dg-field]')).find(x => x.dataset.dgField === focus.f && x.dataset.key === focus.k);
                if (el) { el.focus(); if (el.select) el.select(); }
            }
        }

        function renderChips() {
            const el = $('dagitim-active-filters'); if (!el) return;
            const o = st.opts; const chips = [];
            const fabSel = $('dagitim-fabrika');
            if (fabSel && fabSel.value) chips.push(['fabrika', 'Fabrika: ' + fabSel.options[fabSel.selectedIndex].text]);
            if (o.owner) chips.push(['owner', 'Mülkiyet: ' + core.OWNER_LABEL[o.owner]]);
            if (o.puantaj) chips.push(['puantaj', o.puantaj === 'yok' ? 'Puantajı olmayanlar' : 'Puantajı olanlar']);
            if (o.onlyEdited) chips.push(['onlyEdited', 'Sadece düzeltilmiş']);
            if (st.plates) chips.push(['plates', `Plaka seçimi: ${pickerPlates().filter(p => st.plates.has(p.id)).length} plaka`]);
            el.innerHTML = chips.map(([k, t]) => `<span class="dg-chip">${esc(t)}<button type="button" data-dg-unchip="${k}" aria-label="Kaldır">×</button></span>`).join('');
        }

        // Seçicide listelenen plakalar: dönemde satırı olanlar (fabrika/mülkiyet filtresine göre)
        function pickerPlates() {
            const map = new Map();
            baseRows(false).forEach(r => {
                if (!map.has(r.arac_id)) map.set(r.arac_id, { id: r.arac_id, plaka: r.plaka, owner: r.owner, sahip: r.sahip, fabrikalar: new Set(), tek: 0, vardiya: 0 });
                const p = map.get(r.arac_id);
                p.fabrikalar.add(r.fabrika);
                if (!r.gizli) { p.tek += r.tek_top; p.vardiya += r.vardiya_top; }
            });
            return Array.from(map.values()).sort((a, b) => trCmp(a.plaka, b.plaka));
        }
        const normQ = s => String(s || '').toLocaleUpperCase('tr').replace(/\s+/g, '');
        function pickerMatches(p) {
            const q = normQ(st.pickerQuery);
            if (!q) return true;
            return normQ(p.plaka).includes(q) || normQ(p.sahip).includes(q) || Array.from(p.fabrikalar).some(f => normQ(f).includes(q));
        }

        function renderPicker() {
            const list = $('dagitim-picker-list'); if (!list) return;
            const plates = pickerPlates();
            const shown = plates.filter(pickerMatches);
            const isOn = id => !st.plates || st.plates.has(id);
            const selCount = plates.filter(p => isOn(p.id)).length;
            const cnt = $('dagitim-picker-count'); if (cnt) cnt.textContent = `${selCount} / ${plates.length}`;
            if (!plates.length) { list.innerHTML = '<div class="dg-empty">Bu dönemde plaka yok</div>'; return; }
            list.innerHTML = ['ozmal', 'taseron', 'diger'].map(ow => {
                const items = shown.filter(p => p.owner === ow);
                if (!items.length) return '';
                const on = items.filter(p => isOn(p.id)).length;
                const state = on === 0 ? '' : on === items.length ? 'checked' : 'data-indeterminate="1"';
                return `<div class="dg-pick-group">
  <label class="dg-pick-ghead"><input type="checkbox" data-dg-pick-owner="${ow}" ${state}> <b>${core.OWNER_LABEL[ow]}</b> <span>${on}/${items.length}</span></label>
  ${items.map(p => `<label class="dg-pick-item ${isOn(p.id) ? '' : 'is-off'}" title="${esc(Array.from(p.fabrikalar).join(', '))}">
    <input type="checkbox" data-dg-pick-id="${esc(p.id)}" ${isOn(p.id) ? 'checked' : ''}>
    <span class="dg-pick-plate">${esc(p.plaka)}</span>
    <span class="dg-pick-meta"><i class="t">${fmt(p.tek)}T</i> <i class="v">${fmt(p.vardiya)}V</i></span>
    <small>${esc(Array.from(p.fabrikalar).slice(0, 2).join(', '))}${p.fabrikalar.size > 2 ? ' +' + (p.fabrikalar.size - 2) : ''}</small>
  </label>`).join('')}
</div>`;
            }).join('') || '<div class="dg-empty">Aramaya uyan plaka yok</div>';
            list.querySelectorAll('[data-indeterminate]').forEach(cb => { cb.indeterminate = true; });
        }

        function kpi(label, value, sub, cls) {
            return `<div class="dg-kpi ${cls || ''}"><small>${label}</small><strong>${value}</strong>${sub ? `<span>${sub}</span>` : ''}</div>`;
        }
        function deltaBadge(cur, prev) {
            const c = core.pctChange(cur, prev);
            if (c === null) return '';
            return `<em class="${c > 0 ? 'up' : c < 0 ? 'down' : ''}">${c > 0 ? '▲' : c < 0 ? '▼' : '•'} %${Math.abs(c).toLocaleString('tr-TR')} önceki aya göre</em>`;
        }

        function renderKpis() {
            const el = $('dagitim-kpis'); if (!el) return;
            const o = st.opts;
            const rows = scopeRows(false);
            const t = core.totals(rows, o.ratio);
            const single = st.months.length === 1;
            const prev = single ? core.totals(scopeRows(true).filter(r => r.donem === core.prevMonth(st.months[0])), o.ratio) : null;
            const ownSub = k => ['ozmal', 'taseron'].map(ow => `${core.OWNER_LABEL[ow]} ${fmt(t.owner[ow][k])}`).join(' · ') + (t.owner.diger[k] ? ` · Diğer ${fmt(t.owner.diger[k])}` : '');
            const excluded = rows.filter(r => r.gizli).length;
            const perMonth = st.months.length > 1 ? ` · Aylık ort. ${fmt((t.tek + t.vardiya) / st.months.length)}` : '';
            let html = kpi('Toplam tek', fmt(t.tek), ownSub('tek') + (prev ? '<br>' + deltaBadge(t.tek, prev.tek) : ''), 'is-tek')
                + kpi('Toplam vardiya', fmt(t.vardiya), ownSub('vardiya') + (prev ? '<br>' + deltaBadge(t.vardiya, prev.vardiya) : ''), 'is-vardiya')
                + kpi('Toplam sefer', fmt(t.sefer), `tek + vardiya × ${fmt(o.ratio)}${perMonth}`)
                + kpi('Plaka / Fabrika', `${t.plaka.size} / ${t.fabrika.size}`, `Özmal ${t.owner.ozmal.plaka.size} · Taşeron ${t.owner.taseron.plaka.size}` + (excluded ? ` · <b>${excluded} satır hariç</b>` : ''));
            if (o.showPrices) {
                const kdv = t.tutar * (Number(o.kdv) || 0) / 100;
                html += kpi('Tutar (KDV hariç)', money(t.tutar), `Tek ${money(t.tek_tutar)} · Vardiya ${money(t.vardiya_tutar)}`, 'is-money')
                    + kpi(`KDV dahil (%${fmt(o.kdv)})`, money(t.tutar + kdv), `KDV ${money(kdv)}` + (prev ? '<br>' + deltaBadge(t.tutar, prev.tutar) : ''), 'is-money');
                const unpriced = rows.filter(r => !r.gizli && (r.tek_top && r.tek_fiyat == null || r.vardiya_top && r.vardiya_fiyat == null)).length;
                if (unpriced) html += kpi('Fiyatsız satır', fmt(unpriced), 'Tutar bu satırlarda eksik hesaplanır', 'is-warn');
            }
            el.innerHTML = html;
        }

        // ---- Özet sekmesi: fabrika × mülkiyet ----
        function renderOzet() {
            const el = $('dagitim-tab-ozet'); if (!el) return;
            const o = st.opts;
            const rows = scopeRows(false);
            const multi = st.months.length > 1;
            const merge = !multi || o.mergeMonths;
            const lines = core.fabrikaBreakdown(rows, merge);
            const grand = core.fabrikaBreakdown(rows.map(r => Object.assign({}, r, { musteri_id: '*', fabrika: 'TOPLAM' })), true)[0];
            const prevRows = scopeRows(true);
            const prevMap = new Map(core.fabrikaBreakdown(prevRows, false).map(g => [g.donem + '|' + g.musteri_id, g]));
            const owners = ['ozmal', 'taseron'].concat(rows.some(r => r.owner === 'diger' && !r.gizli) ? ['diger'] : []);
            const prices = o.showPrices;
            const cellsFor = (g) => owners.map(ow => {
                const c = g.own[ow];
                return `<td class="num dg-own-start">${c.plaka.size || '<span class="dg-z">–</span>'}</td><td class="num t">${c.tek ? fmt(c.tek) : '<span class="dg-z">–</span>'}</td><td class="num v">${c.vardiya ? fmt(c.vardiya) : '<span class="dg-z">–</span>'}</td>`;
            }).join('');
            const totalTV = grand ? grand.top.tek + grand.top.vardiya : 0;
            const deltaCell = g => {
                if (!g.donem && multi) return '<td class="num"><span class="dg-z">–</span></td>';
                const donem = g.donem || st.months[0];
                const p = prevMap.get(core.prevMonth(donem) + '|' + g.musteri_id);
                const c = p ? core.pctChange(g.top.tek + g.top.vardiya, p.top.tek + p.top.vardiya) : null;
                return `<td class="num">${c === null ? '<span class="dg-z">–</span>' : `<span class="dg-delta ${c > 0 ? 'up' : c < 0 ? 'down' : ''}">${c > 0 ? '▲' : c < 0 ? '▼' : '•'} %${Math.abs(c).toLocaleString('tr-TR')}</span>`}</td>`;
            };
            const rowHtml = g => `<tr class="dg-click" data-dg-fab="${esc(g.musteri_id)}" title="Bu fabrikanın plaka detayına git">
                ${multi && !merge ? `<td>${esc(monthLabel(g.donem))}</td>` : ''}
                <td><b>${esc(g.fabrika)}</b></td>${cellsFor(g)}
                <td class="num dg-own-start"><b>${g.top.plaka.size}</b></td><td class="num t"><b>${fmt(g.top.tek)}</b></td><td class="num v"><b>${fmt(g.top.vardiya)}</b></td>
                <td class="num">${fmt(g.top.tek + g.top.vardiya * o.ratio)}</td>
                <td class="num"><div class="dg-share"><i style="width:${totalTV ? Math.round((g.top.tek + g.top.vardiya) / totalTV * 100) : 0}%"></i><span>%${totalTV ? ((g.top.tek + g.top.vardiya) / totalTV * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) : 0}</span></div></td>
                ${deltaCell(g)}
                ${prices ? `<td class="num">${money(g.top.tutar)}</td>` : ''}
            </tr>`;
            let body = '';
            if (multi && !merge) {
                st.months.forEach(m => {
                    const ls = lines.filter(g => g.donem === m);
                    if (!ls.length) return;
                    body += ls.map(rowHtml).join('');
                    const sub = core.fabrikaBreakdown(rows.filter(r => r.donem === m).map(r => Object.assign({}, r, { musteri_id: '*' })), true)[0];
                    if (sub) body += `<tr class="dg-subtotal"><td>${esc(monthLabel(m))}</td><td>Ay toplamı</td>${cellsFor(sub)}<td class="num dg-own-start">${sub.top.plaka.size}</td><td class="num t">${fmt(sub.top.tek)}</td><td class="num v">${fmt(sub.top.vardiya)}</td><td class="num">${fmt(sub.top.tek + sub.top.vardiya * o.ratio)}</td><td></td><td></td>${prices ? `<td class="num">${money(sub.top.tutar)}</td>` : ''}</tr>`;
                });
            } else body = lines.map(rowHtml).join('');
            const lead = multi && !merge ? 2 : 1;
            const kdv = grand ? grand.top.tutar * (Number(o.kdv) || 0) / 100 : 0;
            el.innerHTML = `
<div class="dg-tab-tools">
  ${multi ? `<label class="dg-check"><input type="checkbox" data-dg-opt="mergeMonths" ${o.mergeMonths ? 'checked' : ''}> Ayları birleştir</label>` : ''}
  <span class="dg-hint">Satıra tıklayınca o fabrikanın plaka detayı açılır.</span>
</div>
<div class="dg-table-wrap"><table class="dg-table">
  <thead>
    <tr>${multi && !merge ? '<th rowspan="2">Ay</th>' : ''}<th rowspan="2">Fabrika</th>
      ${owners.map(ow => `<th colspan="3" class="dg-own-start dg-own-${ow}">${core.OWNER_LABEL[ow]}</th>`).join('')}
      <th colspan="4" class="dg-own-start">Toplam</th><th rowspan="2" class="num">Pay</th><th rowspan="2" class="num">Önceki aya göre</th>${prices ? '<th rowspan="2" class="num">Tutar</th>' : ''}</tr>
    <tr>${owners.map(() => '<th class="num dg-own-start">Plaka</th><th class="num">Tek</th><th class="num">Vardiya</th>').join('')}
      <th class="num dg-own-start">Plaka</th><th class="num">Tek</th><th class="num">Vardiya</th><th class="num" title="tek + vardiya × ${fmt(o.ratio)}">Sefer</th></tr>
  </thead>
  <tbody>${body || `<tr><td colspan="${lead + owners.length * 3 + 7}" class="dg-empty">Seçilen filtrelerde kayıt yok</td></tr>`}</tbody>
  ${grand ? `<tfoot><tr><td colspan="${lead}">GENEL TOPLAM</td>${cellsFor(grand)}
    <td class="num dg-own-start">${grand.top.plaka.size}</td><td class="num t">${fmt(grand.top.tek)}</td><td class="num v">${fmt(grand.top.vardiya)}</td><td class="num">${fmt(grand.top.tek + grand.top.vardiya * o.ratio)}</td><td class="num">%100</td><td></td>
    ${prices ? `<td class="num">${money(grand.top.tutar)}<br><small>KDV dahil ${money(grand.top.tutar + kdv)}</small></td>` : ''}</tr></tfoot>` : ''}
</table></div>`;
        }

        // ---- Pivot sekmesi ----
        const METRICS = { ikisi: 'Tek / Vardiya', tek: 'Tek', vardiya: 'Vardiya', toplam: 'Tek + Vardiya', sefer: 'Sefer', tutar: 'Tutar' };
        function metricVal(c, m) {
            if (!c) return 0;
            return m === 'tek' ? c.tek : m === 'vardiya' ? c.vardiya : m === 'toplam' ? c.tek + c.vardiya : m === 'sefer' ? c.tek + c.vardiya * st.opts.ratio : m === 'tutar' ? c.tutar : c.tek + c.vardiya;
        }
        function metricHtml(c, m) {
            if (!c || (!c.tek && !c.vardiya && !c.tutar)) return '<span class="dg-z">–</span>';
            if (m === 'ikisi') return `<span class="t">${fmt(c.tek)}</span><span class="dg-sep">/</span><span class="v">${fmt(c.vardiya)}</span>`;
            return m === 'tutar' ? money(c.tutar) : fmt(metricVal(c, m));
        }
        function renderPivot() {
            const el = $('dagitim-tab-pivot'); if (!el) return;
            const o = st.opts;
            const m = o.pivotMetric === 'tutar' && !o.showPrices ? 'ikisi' : o.pivotMetric;
            const p = core.pivotBy(scopeRows(false), st.months, o.pivotDim);
            let max = 0;
            p.lines.forEach(l => { if (!(l.level === 0 && l.hasChildren)) st.months.forEach(mo => { max = Math.max(max, metricVal(l.cells[mo], m)); }); });
            const heat = c => {
                if (!o.pivotHeat || !max) return '';
                const v = metricVal(c, m);
                return v ? ` style="background:rgba(249,115,22,${(0.05 + 0.25 * v / max).toFixed(3)})"` : '';
            };
            const cols = st.months.length;
            const lineHtml = l => {
                const parent = l.level === 0 && l.hasChildren;
                const collapsedKey = 'pv:' + l.label;
                if (l.level === 1 && st.collapsed.has('pv:' + l.parent)) return '';
                return `<tr class="${parent ? 'dg-subtotal dg-toggle' : ''} ${l.level === 1 ? 'dg-child' : ''}" ${parent ? `data-dg-collapse="${esc(collapsedKey)}"` : ''}>
                    <td>${parent ? `<span class="dg-caret">${st.collapsed.has(collapsedKey) ? '▸' : '▾'}</span>` : ''}<b>${esc(l.label)}</b>${l.sub ? ` <small class="dg-muted">${esc(l.sub)}</small>` : ''}</td>
                    <td class="num dg-muted">${l.plaka}</td>
                    ${st.months.map(mo => `<td class="num"${parent ? '' : heat(l.cells[mo])}>${metricHtml(l.cells[mo], m)}</td>`).join('')}
                    <td class="num dg-own-start"><b>${metricHtml(l.total, m)}</b></td>
                    ${cols > 1 ? `<td class="num dg-muted">${m === 'ikisi' ? `${fmt(l.total.tek / cols)} / ${fmt(l.total.vardiya / cols)}` : m === 'tutar' ? money(l.total.tutar / cols) : fmt(metricVal(l.total, m) / cols)}</td>` : ''}
                </tr>`;
            };
            const dims = { fabrika: 'Fabrika', plaka: 'Plaka', mulkiyet: 'Mülkiyet', fabrika_plaka: 'Fabrika › Plaka', plaka_fabrika: 'Plaka › Fabrika' };
            el.innerHTML = `
<div class="dg-tab-tools">
  <label class="dg-inline">Satırlar <select data-dg-opt="pivotDim">${Object.entries(dims).map(([k, v]) => `<option value="${k}" ${o.pivotDim === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
  <label class="dg-inline">Değer <select data-dg-opt="pivotMetric">${Object.entries(METRICS).filter(([k]) => k !== 'tutar' || o.showPrices).map(([k, v]) => `<option value="${k}" ${m === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
  <label class="dg-check"><input type="checkbox" data-dg-opt="pivotHeat" ${o.pivotHeat ? 'checked' : ''}> Isı haritası</label>
  ${o.pivotDim.indexOf('_') > 0 ? '<button type="button" class="dg-link" data-dg-act="pv-collapse-all">Hepsini daralt</button><button type="button" class="dg-link" data-dg-act="pv-expand-all">Hepsini aç</button>' : ''}
</div>
<div class="dg-table-wrap"><table class="dg-table dg-pivot">
  <thead><tr><th>${dims[o.pivotDim]}</th><th class="num">Plaka</th>${st.months.map(mo => `<th class="num">${esc(monthShort(mo))}</th>`).join('')}<th class="num dg-own-start">Toplam</th>${cols > 1 ? '<th class="num">Aylık ort.</th>' : ''}</tr></thead>
  <tbody>${p.lines.map(lineHtml).join('') || `<tr><td colspan="${cols + 4}" class="dg-empty">Kayıt yok</td></tr>`}</tbody>
  <tfoot><tr><td>TOPLAM</td><td class="num">${new Set(scopeRows(false).filter(r => !r.gizli).map(r => r.arac_id)).size}</td>${st.months.map(mo => `<td class="num">${metricHtml(p.colTotals[mo], m)}</td>`).join('')}<td class="num dg-own-start">${metricHtml(p.grand, m)}</td>${cols > 1 ? `<td class="num">${m === 'ikisi' ? `${fmt(p.grand.tek / cols)} / ${fmt(p.grand.vardiya / cols)}` : m === 'tutar' ? money(p.grand.tutar / cols) : fmt(metricVal(p.grand, m) / cols)}</td>` : ''}</tr></tfoot>
</table></div>`;
        }

        // ---- Detay sekmesi ----
        const numInput = (field, r, value, step, ph) => `<input type="number" step="${step}" class="dg-num" data-dg-field="${field}" data-key="${esc(r.key)}" value="${value == null || value === 0 && field.endsWith('_ek') ? '' : value}" placeholder="${ph || ''}">`;
        function renderDetay() {
            const el = $('dagitim-tab-detay'); if (!el) return;
            const o = st.opts;
            const rows = core.sortRows(tableRows(), o.sortCol, o.sortDir, o.ratio);
            const groups = core.groupRows(rows, o.groupBy);
            const prices = o.showPrices;
            st.order = [];
            const sortTh = (col, label, cls) => `<th class="${cls || ''} dg-sortable ${o.sortCol === col ? 'is-sorted' : ''}" data-dg-sort="${col}">${label}${o.sortCol === col ? (o.sortDir === 'asc' ? ' ▲' : ' ▼') : ''}</th>`;
            const colCount = 12 + (prices ? 3 : 0);
            const totRow = (t, label, cls, extra) => `<tr class="${cls}">${extra || '<td></td>'}<td colspan="3">${label}</td>
                <td class="num">${fmt(t.ptek)}</td><td></td><td class="num t"><b>${fmt(t.tek)}</b></td>
                <td class="num">${fmt(t.pvar)}</td><td></td><td class="num v"><b>${fmt(t.vardiya)}</b></td>
                <td class="num">${fmt(t.tek + t.vardiya * o.ratio)}</td>
                ${prices ? `<td></td><td></td><td class="num"><b>${money(t.tutar)}</b></td>` : ''}<td class="dg-muted">${t.plaka} plaka</td></tr>`;
            const sumOf = rs => {
                const t = { ptek: 0, pvar: 0, tek: 0, vardiya: 0, tutar: 0, plaka: 0 }; const ps = new Set();
                rs.forEach(r => { if (r.gizli) return; t.ptek += r.puantaj_tek; t.pvar += r.puantaj_vardiya; t.tek += r.tek_top; t.vardiya += r.vardiya_top; t.tutar += r.tutar; ps.add(r.arac_id); });
                t.plaka = ps.size; return t;
            };
            let body = '';
            groups.forEach(g => {
                const collapsed = st.collapsed.has(g.key);
                const gSel = g.rows.filter(r => st.selected.has(r.key)).length;
                const gState = gSel === 0 ? '' : gSel === g.rows.length ? 'checked' : 'data-indeterminate="1"';
                if (o.groupBy !== 'none') {
                    const label = o.groupBy === 'donem' ? monthLabel(g.label) : g.label;
                    body += totRow(sumOf(g.rows), `<span class="dg-caret">${collapsed ? '▸' : '▾'}</span> <b>${esc(label)}</b> <small class="dg-muted">${g.rows.length} satır</small>`,
                        'dg-group-head dg-toggle', `<td><input type="checkbox" data-dg-sel-group="${esc(g.key)}" ${gState}></td>`).replace('<tr class="dg-group-head dg-toggle">', `<tr class="dg-group-head dg-toggle" data-dg-collapse="${esc(g.key)}">`);
                }
                if (collapsed) return;
                g.rows.forEach(r => {
                    const idx = st.order.push(r.key) - 1;
                    const priceCls = r.fiyat_kaynak === 'hakedis' ? 'is-ref' : '';
                    body += `<tr class="${r.gizli ? 'is-excluded' : ''} ${st.selected.has(r.key) ? 'is-selected' : ''}">
                        <td><input type="checkbox" data-dg-sel="${esc(r.key)}" data-idx="${idx}" ${st.selected.has(r.key) ? 'checked' : ''}></td>
                        <td>${esc(monthShort(r.donem))}</td>
                        <td>${o.groupBy === 'fabrika' ? '' : esc(r.fabrika)}${r.bolge === 'İzmir' && o.groupBy !== 'fabrika' ? ' <small class="dg-izmir">İzmir</small>' : ''}${o.groupBy === 'fabrika' ? `<span class="dg-own-badge dg-own-${r.owner}">${core.OWNER_LABEL[r.owner]}</span>` : ''}</td>
                        <td><b>${esc(r.plaka)}</b>${o.groupBy !== 'fabrika' ? ` <span class="dg-own-badge dg-own-${r.owner}">${core.OWNER_LABEL[r.owner]}</span>` : ''}
                            ${r.puantaj_yok ? '<small class="dg-tag warn">elle eklendi</small>' : ''}${r.gizli ? '<small class="dg-tag">hariç</small>' : ''}
                            ${r.sahip && r.owner !== 'ozmal' ? `<div class="dg-muted dg-small">${esc(r.sahip)}</div>` : ''}</td>
                        <td class="num dg-muted" title="${r.gun_sayisi} gün puantaj">${fmt(r.puantaj_tek)}</td>
                        <td class="num">${numInput('tek_ek', r, r.tek_ek, 1, '±')}</td>
                        <td class="num t"><b>${fmt(r.tek_top)}</b></td>
                        <td class="num dg-muted">${fmt(r.puantaj_vardiya)}</td>
                        <td class="num">${numInput('vardiya_ek', r, r.vardiya_ek, 1, '±')}</td>
                        <td class="num v"><b>${fmt(r.vardiya_top)}</b></td>
                        <td class="num">${fmt(r.tek_top + r.vardiya_top * o.ratio)}</td>
                        ${prices ? `<td class="num ${priceCls}">${numInput('tek_fiyat', r, r.tek_fiyat, 0.01, '₺')}</td>
                        <td class="num ${priceCls}">${numInput('vardiya_fiyat', r, r.vardiya_fiyat, 0.01, '₺')}</td>
                        <td class="num">${r.tutar ? money(r.tutar) : '<span class="dg-z">–</span>'}</td>` : ''}
                        <td><input type="text" class="dg-note" data-dg-field="not_metni" data-key="${esc(r.key)}" value="${esc(r.not)}" placeholder="Not…"></td>
                    </tr>`;
                });
            });
            const all = sumOf(rows);
            const allSelected = rows.length && rows.every(r => st.selected.has(r.key));
            const vehicles = st.raw.allVehicles;
            el.innerHTML = `
<div class="dg-tab-tools">
  <label class="dg-inline">Grupla <select data-dg-opt="groupBy">
    ${[['fabrika', 'Fabrika'], ['plaka', 'Plaka'], ['donem', 'Ay'], ['mulkiyet', 'Mülkiyet'], ['none', 'Gruplama yok']].map(([k, v]) => `<option value="${k}" ${o.groupBy === k ? 'selected' : ''}>${v}</option>`).join('')}
  </select></label>
  ${o.groupBy !== 'none' ? '<button type="button" class="dg-link" data-dg-act="collapse-all">Hepsini daralt</button><button type="button" class="dg-link" data-dg-act="expand-all">Hepsini aç</button>' : ''}
  <span class="dg-hint">Shift ile tıklayarak aralık seçebilirsin. Ek: puantaja eklenecek (+) / çıkarılacak (−) adet.</span>
  <details class="dg-add"><summary>+ Elle satır ekle</summary><div>
    <input type="month" id="dagitim-add-donem" value="${esc(st.months[st.months.length - 1] || '')}" aria-label="Ay">
    <select id="dagitim-add-fabrika" aria-label="Fabrika">${Object.values(st.raw.customers).sort((a, b) => trCmp(a.ad, b.ad)).map(m => `<option value="${esc(m.id)}">${esc(m.ad)}</option>`).join('')}</select>
    <input type="text" id="dagitim-add-plaka" list="dagitim-plaka-list" placeholder="Plaka">
    <datalist id="dagitim-plaka-list">${vehicles.map(v => `<option value="${esc(v.plaka)}">${esc(v.mulkiyet_durumu || '')}</option>`).join('')}</datalist>
    <input type="number" id="dagitim-add-tek" placeholder="Tek ±">
    <input type="number" id="dagitim-add-vardiya" placeholder="Vardiya ±">
    <button type="button" class="dg-btn is-primary" data-dg-act="add">Ekle</button>
  </div></details>
</div>
<div id="dagitim-bulk" class="dg-bulk" ${st.selected.size ? '' : 'hidden'}>
  <strong>${st.selected.size} satır seçili</strong>
  <span class="dg-bulk-group">Ek: <input type="number" id="dagitim-bulk-tek-ek" placeholder="Tek ±"><input type="number" id="dagitim-bulk-vardiya-ek" placeholder="Vardiya ±">
    <button type="button" data-dg-act="bulk-ek-set" title="Ek değerini bu sayıya ayarla">Ayarla</button><button type="button" data-dg-act="bulk-ek-add" title="Mevcut eke ekle">Üstüne ekle</button></span>
  <span class="dg-bulk-group">Fiyat: <input type="number" step="0.01" id="dagitim-bulk-tek-fiyat" placeholder="Tek ₺"><input type="number" step="0.01" id="dagitim-bulk-vardiya-fiyat" placeholder="Vardiya ₺">
    <button type="button" data-dg-act="bulk-price">Uygula</button><button type="button" data-dg-act="bulk-price-clear">Fiyatı kaldır</button></span>
  <span class="dg-bulk-group"><button type="button" data-dg-act="bulk-exclude">Hesaptan çıkar</button><button type="button" data-dg-act="bulk-include">Hesaba kat</button>
    <button type="button" data-dg-act="bulk-reset" class="is-danger">Düzeltmeleri sıfırla</button><button type="button" data-dg-act="bulk-clear">Seçimi bırak</button></span>
</div>
<div class="dg-table-wrap is-tall"><table class="dg-table dg-detail">
  <thead><tr>
    <th><input type="checkbox" data-dg-sel-all ${allSelected ? 'checked' : ''} title="Tümünü seç"></th>
    ${sortTh('donem', 'Ay')}${sortTh('fabrika', o.groupBy === 'fabrika' ? 'Mülk.' : 'Fabrika')}${sortTh('plaka', 'Plaka')}
    ${sortTh('puantaj_tek', 'Puantaj tek', 'num')}<th class="num">Ek</th>${sortTh('tek', 'Tek', 'num')}
    ${sortTh('puantaj_vardiya', 'Puantaj vardiya', 'num')}<th class="num">Ek</th>${sortTh('vardiya', 'Vardiya', 'num')}
    ${sortTh('sefer', 'Sefer', 'num')}
    ${prices ? `<th class="num">Tek ₺</th><th class="num">Vardiya ₺</th>${sortTh('tutar', 'Tutar', 'num')}` : ''}<th>Not</th>
  </tr></thead>
  <tbody>${body || `<tr><td colspan="${colCount}" class="dg-empty">Seçilen filtrelerde kayıt yok</td></tr>`}</tbody>
  <tfoot>${totRow(all, `<b>GENEL TOPLAM</b> <small>${rows.filter(r => !r.gizli).length} satır</small>`, '')}</tfoot>
</table></div>`;
            el.querySelectorAll('[data-indeterminate]').forEach(cb => { cb.indeterminate = true; });
        }

        // ---------------- Kayıt ----------------
        function recFor(r, patch) {
            const cur = st.raw.settings.get(r.key) || {};
            return Object.assign({
                donem: r.donem, musteri_id: r.musteri_id, arac_id: r.arac_id, bolge: r.bolge,
                tek_ek: core.int(cur.tek_ek), vardiya_ek: core.int(cur.vardiya_ek),
                tek_fiyat: cur.tek_fiyat == null ? null : cur.tek_fiyat, vardiya_fiyat: cur.vardiya_fiyat == null ? null : cur.vardiya_fiyat,
                gizli: !!cur.gizli, not_metni: cur.not_metni || null
            }, typeof patch === 'function' ? patch(cur) : patch, { updated_at: new Date().toISOString() });
        }
        async function upsert(recs) {
            if (!recs.length) return true;
            const { data, error } = await sb().from('dagitim_analizi_ayarlari').upsert(recs, { onConflict: 'donem,musteri_id,arac_id,bolge' }).select();
            if (error) { notify('Kaydedilemedi: ' + error.message, true); return false; }
            (data || []).forEach(s => st.raw.settings.set(core.keyOf(s.donem, s.musteri_id, s.arac_id, s.bolge), s));
            recompute();
            return true;
        }
        const selectedRows = () => st.rows.filter(r => st.selected.has(r.key));
        async function bulk(patch, label) {
            const rows = selectedRows();
            if (!rows.length) return;
            if (await upsert(rows.map(r => recFor(r, patch)))) notify(`${rows.length} satır güncellendi${label ? ': ' + label : ''}`);
        }
        async function bulkReset() {
            const ids = selectedRows().map(r => st.raw.settings.get(r.key)).filter(Boolean).map(s => s.id);
            if (!ids.length) { notify('Seçili satırlarda düzeltme yok.'); return; }
            if (!win.confirm(`${ids.length} satırın ek, fiyat, not ve hariç ayarı silinsin mi? (Puantaj ve hakediş etkilenmez)`)) return;
            const { error } = await sb().from('dagitim_analizi_ayarlari').delete().in('id', ids);
            if (error) { notify('Sıfırlanamadı: ' + error.message, true); return; }
            const idSet = new Set(ids);
            Array.from(st.raw.settings.entries()).forEach(([k, s]) => { if (idSet.has(s.id)) st.raw.settings.delete(k); });
            recompute();
            notify(`${ids.length} satır sıfırlandı`);
        }
        async function addManual() {
            const plaka = ($('dagitim-add-plaka').value || '').trim();
            const veh = st.raw.allVehicles.find(v => normQ(v.plaka) === normQ(plaka));
            const musteriId = $('dagitim-add-fabrika').value;
            const donem = $('dagitim-add-donem').value;
            if (!veh || !musteriId || !donem) { notify('Ay, fabrika ve sistemde kayıtlı bir plaka seçin.', true); return; }
            const tek = core.int($('dagitim-add-tek').value), vardiya = core.int($('dagitim-add-vardiya').value);
            if (!tek && !vardiya) { notify('Tek veya vardiya adedi girin.', true); return; }
            const bolge = /D[İI]KKAN/i.test((st.raw.customers[musteriId] || {}).ad || '') ? 'İzmir' : 'Manisa';
            const fake = { key: core.keyOf(donem, musteriId, veh.id, bolge), donem, musteri_id: musteriId, arac_id: veh.id, bolge };
            const ok = await upsert([recFor(fake, cur => ({ tek_ek: core.int(cur.tek_ek) + tek, vardiya_ek: core.int(cur.vardiya_ek) + vardiya, gizli: false }))]);
            if (ok) {
                ['dagitim-add-plaka', 'dagitim-add-tek', 'dagitim-add-vardiya'].forEach(id => { const e = $(id); if (e) e.value = ''; });
                if (st.plates) { st.plates.add(veh.id); savePlates(); }
                if (donem < st.months[0] || donem > st.months[st.months.length - 1]) notify('Satır eklendi; seçili dönemin dışında olduğu için listede görünmüyor.');
                else notify(`${veh.plaka} eklendi`);
                render();
            }
        }

        // Gruplar
        const currentGroup = () => st.raw.groups.find(g => String(g.id) === (($('dagitim-grup') || {}).value || ''));
        const selectionIds = () => st.plates ? Array.from(st.plates) : pickerPlates().map(p => p.id);
        async function groupSave() {
            const ids = selectionIds();
            if (!ids.length) { notify('Seçili plaka yok.', true); return; }
            const ad = (win.prompt(`Seçili ${ids.length} plaka için grup adı:`) || '').trim();
            if (!ad) return;
            const { data, error } = await sb().from('dagitim_analizi_gruplari').insert([{ ad, arac_idler: ids }]).select().single();
            if (error) { notify('Grup kaydedilemedi: ' + error.message, true); return; }
            st.raw.groups.push(data); st.raw.groups.sort((a, b) => trCmp(a.ad, b.ad));
            fillSelects(); $('dagitim-grup').value = String(data.id);
            notify(`"${ad}" grubu kaydedildi`);
        }
        async function groupUpdate() {
            const g = currentGroup(); if (!g) { notify('Önce güncellenecek grubu seçin.', true); return; }
            const ids = selectionIds();
            if (!win.confirm(`"${g.ad}" grubu şu anki seçimle (${ids.length} plaka) güncellensin mi?`)) return;
            const { error } = await sb().from('dagitim_analizi_gruplari').update({ arac_idler: ids }).eq('id', g.id);
            if (error) { notify('Güncellenemedi: ' + error.message, true); return; }
            g.arac_idler = ids; fillSelects(); notify('Grup güncellendi');
        }
        async function groupDelete() {
            const g = currentGroup(); if (!g) { notify('Önce silinecek grubu seçin.', true); return; }
            if (!win.confirm(`"${g.ad}" grubu silinsin mi? (Plakalar etkilenmez)`)) return;
            const { error } = await sb().from('dagitim_analizi_gruplari').delete().eq('id', g.id);
            if (error) { notify('Silinemedi: ' + error.message, true); return; }
            st.raw.groups = st.raw.groups.filter(x => x !== g); fillSelects();
        }

        // ---------------- Dışa aktarma ----------------
        function periodText() { const a = st.months[0], b = st.months[st.months.length - 1]; return a === b ? monthLabel(a) : `${monthLabel(a)} – ${monthLabel(b)}`; }
        function fileBase() { return `dagitim-analizi-${st.months[0]}_${st.months[st.months.length - 1]}`; }
        function ozetAoa() {
            const o = st.opts;
            const rows = scopeRows(false);
            const lines = core.fabrikaBreakdown(rows, true);
            const head = ['Fabrika', 'Özmal plaka', 'Özmal tek', 'Özmal vardiya', 'Taşeron plaka', 'Taşeron tek', 'Taşeron vardiya', 'Diğer tek', 'Diğer vardiya', 'Toplam plaka', 'Toplam tek', 'Toplam vardiya', 'Sefer'].concat(o.showPrices ? ['Tutar'] : []);
            const line = (name, g) => [name, g.own.ozmal.plaka.size, g.own.ozmal.tek, g.own.ozmal.vardiya, g.own.taseron.plaka.size, g.own.taseron.tek, g.own.taseron.vardiya, g.own.diger.tek, g.own.diger.vardiya, g.top.plaka.size, g.top.tek, g.top.vardiya, g.top.tek + g.top.vardiya * o.ratio].concat(o.showPrices ? [Math.round(g.top.tutar * 100) / 100] : []);
            const grand = core.fabrikaBreakdown(rows.map(r => Object.assign({}, r, { musteri_id: '*' })), true)[0];
            return [head].concat(lines.map(g => line(g.fabrika, g)), grand ? [line('GENEL TOPLAM', grand)] : []);
        }
        function pivotAoa() {
            const o = st.opts;
            const m = o.pivotMetric === 'ikisi' ? null : (o.pivotMetric === 'tutar' && !o.showPrices ? 'toplam' : o.pivotMetric);
            const p = core.pivotBy(scopeRows(false), st.months, o.pivotDim);
            const cellCols = mo => m ? [monthShort(mo)] : [monthShort(mo) + ' tek', monthShort(mo) + ' vardiya'];
            const vals = c => m ? [metricVal(c, m)] : [c ? c.tek : 0, c ? c.vardiya : 0];
            const head = ['Satır', 'Alt', 'Plaka'].concat(...st.months.map(cellCols), m ? ['Toplam'] : ['Toplam tek', 'Toplam vardiya']);
            return [head].concat(p.lines.map(l => [l.level ? '' : l.label, l.level ? l.label : l.sub, l.plaka].concat(...st.months.map(mo => vals(l.cells[mo])), vals(l.total))),
                [['TOPLAM', '', ''].concat(...st.months.map(mo => vals(p.colTotals[mo])), vals(p.grand))]);
        }
        function detayAoa() {
            const o = st.opts;
            const rows = core.sortRows(tableRows(), o.sortCol, o.sortDir, o.ratio);
            const head = ['Ay', 'Fabrika', 'Bölge', 'Plaka', 'Mülkiyet', 'Firma', 'Puantaj tek', 'Ek tek', 'Tek', 'Puantaj vardiya', 'Ek vardiya', 'Vardiya', 'Sefer'].concat(o.showPrices ? ['Tek ₺', 'Vardiya ₺', 'Tutar'] : [], ['Hariç', 'Not']);
            const out = [head];
            core.groupRows(rows, o.groupBy).forEach(g => {
                g.rows.forEach(r => out.push([r.donem, r.fabrika, r.bolge, r.plaka, core.OWNER_LABEL[r.owner], r.sahip, r.puantaj_tek, r.tek_ek, r.tek_top, r.puantaj_vardiya, r.vardiya_ek, r.vardiya_top, r.tek_top + r.vardiya_top * o.ratio]
                    .concat(o.showPrices ? [r.tek_fiyat ?? '', r.vardiya_fiyat ?? '', Math.round(r.tutar * 100) / 100] : [], [r.gizli ? 'Evet' : '', r.not])));
                if (o.groupBy !== 'none') {
                    const inc = g.rows.filter(r => !r.gizli);
                    const s = k => inc.reduce((a, r) => a + r[k], 0);
                    out.push(['', `${g.label} TOPLAM`, '', '', '', '', s('puantaj_tek'), '', s('tek_top'), s('puantaj_vardiya'), '', s('vardiya_top'), s('tek_top') + s('vardiya_top') * o.ratio]
                        .concat(o.showPrices ? ['', '', Math.round(s('tutar') * 100) / 100] : [], ['', '']));
                }
            });
            const t = core.totals(rows, o.ratio);
            out.push(['', 'GENEL TOPLAM', '', '', '', '', '', '', t.tek, '', '', t.vardiya, t.sefer].concat(o.showPrices ? ['', '', Math.round(t.tutar * 100) / 100] : [], ['', '']));
            return out;
        }
        async function exportExcel() {
            if (typeof win.ensureXLSX === 'function') await win.ensureXLSX();
            if (!win.XLSX) { notify('Excel kütüphanesi yüklenemedi.', true); return; }
            const X = win.XLSX, wb = X.utils.book_new();
            const sheet = (aoa, name) => {
                const full = [[`Dağıtım Analizi — ${periodText()}`], []].concat(aoa);
                const ws = X.utils.aoa_to_sheet(full);
                ws['!cols'] = aoa[0].map((h, i) => ({ wch: Math.min(40, Math.max(8, ...aoa.slice(0, 300).map(r => String(r[i] ?? '').length + 2))) }));
                X.utils.book_append_sheet(wb, ws, name);
            };
            sheet(ozetAoa(), 'Fabrika özeti');
            sheet(pivotAoa(), 'Pivot');
            sheet(detayAoa(), 'Detay');
            X.writeFile(wb, fileBase() + '.xlsx');
        }
        async function exportPdf() {
            if (typeof win.ensureJsPDF === 'function') await win.ensureJsPDF();
            if (!win.jspdf) { notify('PDF kütüphanesi yüklenemedi.', true); return; }
            if (typeof win.loadPDFFont === 'function') await win.loadPDFFont();
            const pdf = new win.jspdf.jsPDF('l', 'pt', 'a4');
            const font = typeof win.registerPdfFonts === 'function' ? win.registerPdfFonts(pdf) : false;
            const brand = () => { if (win.CompanyBranding && win.CompanyBranding.addPdfBranding) win.CompanyBranding.addPdfBranding(pdf, { title: 'Dağıtım Analizi', subtitle: periodText() }); };
            const table = (aoa, startY) => {
                const totalIdx = new Set(aoa.map((r, i) => (String(r[1] || '').endsWith('TOPLAM') || String(r[0] || '').endsWith('TOPLAM')) ? i - 1 : -1).filter(i => i >= 0));
                pdf.autoTable({
                    head: [aoa[0]], body: aoa.slice(1).map(r => r.map(c => typeof c === 'number' ? c.toLocaleString('tr-TR', { maximumFractionDigits: 2 }) : c)),
                    startY, margin: { top: 68 }, styles: { fontSize: 7, cellPadding: 2.5 },
                    headStyles: { fillColor: [13, 15, 17], textColor: [255, 255, 255] },
                    didParseCell: d => { if (font) d.cell.styles.font = font; if (d.section === 'body' && totalIdx.has(d.row.index)) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fillColor = [238, 238, 238]; } },
                    didDrawPage: brand
                });
            };
            brand();
            table(ozetAoa(), 72);
            pdf.addPage();
            table(detayAoa(), 72);
            pdf.save(fileBase() + '.pdf');
        }
        function exportCsv() {
            const csv = '﻿' + detayAoa().map(l => l.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
            const a = doc.createElement('a');
            a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
            a.download = fileBase() + '.csv';
            a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }

        // ---------------- Olaylar ----------------
        function setPreset(p) {
            const d = new Date(); const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
            const y = d.getFullYear(), m = d.getMonth() + 1;
            const back = n => { let yy = y, mm = m - n; while (mm < 1) { mm += 12; yy--; } return ym(yy, mm); };
            let from = ym(y, m), to = ym(y, m);
            if (p === '1') { from = to = back(1); } else if (p === '3') from = back(2); else if (p === '6') from = back(5); else if (p === 'y') from = ym(y, 1);
            $('dagitim-from').value = from; $('dagitim-to').value = to;
            load();
        }
        function togglePlate(ids, on) {
            if (!st.plates) st.plates = new Set(pickerPlates().map(p => p.id));
            ids.forEach(id => on ? st.plates.add(id) : st.plates.delete(id));
            if (pickerPlates().every(p => st.plates.has(p.id))) st.plates = null;
            savePlates(); render();
        }

        async function onClick(e) {
            const t = e.target;
            const b = t.closest('button, [data-dg-collapse], tr.dg-click');
            if (!b) return;
            const d = b.dataset;
            if (d.dgPreset !== undefined) return setPreset(d.dgPreset);
            if (d.dgOwner !== undefined) { st.opts.owner = d.dgOwner; saveOpts(); return render(); }
            if (d.dgTab) { st.opts.tab = d.dgTab; saveOpts(); return render(); }
            if (d.dgSort) { const o = st.opts; if (o.sortCol === d.dgSort) { if (o.sortDir === 'asc') o.sortDir = 'desc'; else { o.sortCol = ''; o.sortDir = 'asc'; } } else { o.sortCol = d.dgSort; o.sortDir = ['tek', 'vardiya', 'sefer', 'tutar', 'puantaj_tek', 'puantaj_vardiya'].includes(d.dgSort) ? 'desc' : 'asc'; } saveOpts(); return render(); }
            if (d.dgUnchip) {
                if (d.dgUnchip === 'fabrika') $('dagitim-fabrika').value = '';
                else if (d.dgUnchip === 'plates') { st.plates = null; savePlates(); }
                else if (d.dgUnchip === 'owner') st.opts.owner = '';
                else st.opts[d.dgUnchip] = d.dgUnchip === 'puantaj' ? '' : false;
                saveOpts(); return render();
            }
            if (d.dgPick) {
                const all = pickerPlates();
                if (d.dgPick === 'all') { st.plates = null; }
                else if (d.dgPick === 'none') st.plates = new Set();
                else if (d.dgPick === 'invert') st.plates = new Set(all.filter(p => st.plates && !st.plates.has(p.id)).map(p => p.id));
                else if (d.dgPick === 'found') st.plates = new Set(all.filter(pickerMatches).map(p => p.id));
                savePlates(); return render();
            }
            if (b.matches('tr.dg-click') && d.dgFab) {
                $('dagitim-fabrika').value = d.dgFab; st.opts.tab = 'detay'; st.opts.groupBy = 'fabrika'; saveOpts(); return render();
            }
            if (d.dgCollapse && !t.closest('input')) {
                st.collapsed.has(d.dgCollapse) ? st.collapsed.delete(d.dgCollapse) : st.collapsed.add(d.dgCollapse);
                return render();
            }
            const act = d.dgAct;
            if (!act) return;
            const num2 = id => core.num(($(id) || {}).value);
            switch (act) {
                case 'reload': return load();
                case 'xlsx': b.closest('details') && b.closest('details').removeAttribute('open'); return exportExcel();
                case 'pdf': b.closest('details') && b.closest('details').removeAttribute('open'); return exportPdf();
                case 'csv': b.closest('details') && b.closest('details').removeAttribute('open'); return exportCsv();
                case 'clear-filters': $('dagitim-fabrika').value = ''; Object.assign(st.opts, { owner: '', puantaj: '', onlyEdited: false }); st.plates = null; savePlates(); saveOpts(); return render();
                case 'toggle-picker': st.pickerOpen = !st.pickerOpen; return syncOptionInputs();
                case 'group-save': return groupSave();
                case 'group-update': return groupUpdate();
                case 'group-del': return groupDelete();
                case 'collapse-all': core.groupRows(tableRows(), st.opts.groupBy).forEach(g => st.collapsed.add(g.key)); return render();
                case 'expand-all': Array.from(st.collapsed).filter(k => !k.startsWith('pv:')).forEach(k => st.collapsed.delete(k)); return render();
                case 'pv-collapse-all': core.pivotBy(scopeRows(false), st.months, st.opts.pivotDim).lines.filter(l => l.level === 0).forEach(l => st.collapsed.add('pv:' + l.label)); return render();
                case 'pv-expand-all': Array.from(st.collapsed).filter(k => k.startsWith('pv:')).forEach(k => st.collapsed.delete(k)); return render();
                case 'add': return addManual();
                case 'bulk-clear': st.selected.clear(); return render();
                case 'bulk-exclude': return bulk({ gizli: true }, 'hesaptan çıkarıldı');
                case 'bulk-include': return bulk({ gizli: false }, 'hesaba katıldı');
                case 'bulk-reset': return bulkReset();
                case 'bulk-ek-set': case 'bulk-ek-add': {
                    const te = num2('dagitim-bulk-tek-ek'), ve = num2('dagitim-bulk-vardiya-ek');
                    if (te === null && ve === null) return notify('Tek veya vardiya eki girin.', true);
                    const addMode = act === 'bulk-ek-add';
                    return bulk(cur => {
                        const p = {};
                        if (te !== null) p.tek_ek = Math.round(te) + (addMode ? core.int(cur.tek_ek) : 0);
                        if (ve !== null) p.vardiya_ek = Math.round(ve) + (addMode ? core.int(cur.vardiya_ek) : 0);
                        return p;
                    }, 'ek');
                }
                case 'bulk-price': {
                    const tf = num2('dagitim-bulk-tek-fiyat'), vf = num2('dagitim-bulk-vardiya-fiyat');
                    if (tf === null && vf === null) return notify('Tek veya vardiya fiyatı girin.', true);
                    const p = {}; if (tf !== null) p.tek_fiyat = tf; if (vf !== null) p.vardiya_fiyat = vf;
                    if (!st.opts.showPrices) { st.opts.showPrices = true; saveOpts(); }
                    return bulk(p, 'fiyat');
                }
                case 'bulk-price-clear': return bulk({ tek_fiyat: null, vardiya_fiyat: null }, 'fiyat kaldırıldı');
            }
        }

        function onChange(e) {
            const t = e.target, d = t.dataset;
            if (d.dgField) {
                const r = st.rows.find(x => x.key === d.key); if (!r) return;
                const f = d.dgField;
                const v = f === 'not_metni' ? (t.value.trim() || null) : f.endsWith('fiyat') ? core.num(t.value) : core.int(t.value);
                return upsert([recFor(r, { [f]: v })]);
            }
            if (d.dgSel !== undefined) {
                const idx = core.int(d.idx);
                const on = t.checked;
                if (e.shiftKey || st.shiftDown) {
                    if (st.lastIdx >= 0) { const [a, b] = [Math.min(st.lastIdx, idx), Math.max(st.lastIdx, idx)]; st.order.slice(a, b + 1).forEach(k => on ? st.selected.add(k) : st.selected.delete(k)); }
                }
                on ? st.selected.add(d.dgSel) : st.selected.delete(d.dgSel);
                st.lastIdx = idx;
                return render();
            }
            if (d.dgSelAll !== undefined) { tableRows().forEach(r => t.checked ? st.selected.add(r.key) : st.selected.delete(r.key)); return render(); }
            if (d.dgSelGroup) {
                const g = core.groupRows(tableRows(), st.opts.groupBy).find(x => x.key === d.dgSelGroup);
                if (g) g.rows.forEach(r => t.checked ? st.selected.add(r.key) : st.selected.delete(r.key));
                return render();
            }
            if (d.dgPickId) return togglePlate([d.dgPickId], t.checked);
            if (d.dgPickOwner) return togglePlate(pickerPlates().filter(p => p.owner === d.dgPickOwner && pickerMatches(p)).map(p => p.id), t.checked);
            if (d.dgOpt) { st.opts[d.dgOpt] = t.type === 'checkbox' ? t.checked : t.value; saveOpts(); return render(); }
            switch (t.id) {
                case 'dagitim-from': case 'dagitim-to': return load();
                case 'dagitim-fabrika': return render();
                case 'dagitim-puantaj': st.opts.puantaj = t.value; saveOpts(); return render();
                case 'dagitim-only-edited': st.opts.onlyEdited = t.checked; saveOpts(); return render();
                case 'dagitim-show-excluded': st.opts.showExcluded = t.checked; saveOpts(); return render();
                case 'dagitim-show-prices': st.opts.showPrices = t.checked; saveOpts(); return render();
                case 'dagitim-hakedis-fiyat': st.opts.hakedisFiyat = t.checked; saveOpts(); return load();
                case 'dagitim-kdv': st.opts.kdv = Math.max(0, core.num(t.value) || 0); saveOpts(); return render();
                case 'dagitim-ratio': st.opts.ratio = Math.max(0, core.num(t.value) || 0); saveOpts(); return render();
                case 'dagitim-grup': {
                    const g = currentGroup();
                    if (g) { st.plates = new Set(g.arac_idler || []); savePlates(); render(); notify(`"${g.ad}" grubu uygulandı`); }
                    return undefined;
                }
            }
            return undefined;
        }

        let pickerTimer = null;
        function onInput(e) {
            if (e.target.id === 'dagitim-picker-search') {
                st.pickerQuery = e.target.value;
                clearTimeout(pickerTimer); pickerTimer = setTimeout(renderPicker, 120);
            }
        }
        doc.addEventListener('keydown', e => { if (e.key === 'Shift') st.shiftDown = true; });
        doc.addEventListener('keyup', e => { if (e.key === 'Shift') st.shiftDown = false; });

        return { fetchDagitimAnalizi: load };
    }
}));
if (typeof window !== 'undefined' && window.DagitimAnalizi) window.fetchDagitimAnalizi = window.DagitimAnalizi.fetchDagitimAnalizi;
