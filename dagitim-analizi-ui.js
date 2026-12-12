// Hakediş > Dağıtım Analizi — ekran ve rapor hazırlama
// Hesaplar dagitim-analizi.js (window.DagitimAnalizi) içindedir. Bu dosya yalnızca
// okur; hakediş ve puantaj tablolarına yazmaz. Yazdığı tek yer kendi tablolarıdır:
// dagitim_analizi_ayarlari (ek / fiyat / hariç / not) ve dagitim_analizi_gruplari.
(function () {
    'use strict';
    const core = window.DagitimAnalizi;
    if (!core || typeof document === 'undefined') return;
    const win = window, doc = document;

    // ---------------- Yardımcılar ----------------
    const $ = id => doc.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmt = n => Number(n || 0).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
    const money = n => '₺' + Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const trCmp = (a, b) => String(a).localeCompare(String(b), 'tr');
    const normQ = s => String(s || '').toLocaleUpperCase('tr').replace(/\s+/g, '');
    const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const monthLabel = d => { const [y, m] = String(d).split('-'); return MONTHS[+m - 1] ? MONTHS[+m - 1] + ' ' + y : d; };
    const monthShort = d => { const [y, m] = String(d).split('-'); return MONTHS[+m - 1] ? MONTHS[+m - 1].slice(0, 3) + ' ' + y : d; };
    const sb = () => win.supabaseClient;
    const readLS = (k, d) => { try { const v = JSON.parse(win.localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
    const writeLS = (k, v) => { try { win.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* yoksay */ } };
    const notify = (msg, isErr) => { if (typeof win.showToast === 'function') win.showToast(msg, isErr ? 'error' : 'success'); else if (isErr) win.alert(msg); };
    const L = core.OWNER_LABEL;

    const LS_OPTS = 'bf:dagitim:opts', LS_PLATES = 'bf:dagitim:plates', LS_REPORT = 'bf:dagitim:report2';
    const DEFAULTS = {
        tab: 'fabrika', owner: '', puantaj: '', onlyEdited: false, showExcluded: false, showPrices: false, hakedisFiyat: false,
        kdv: 20, source: 'hakedis', mergeMonths: true, expandPlates: false, pivotDim: 'fabrika', pivotMetric: 'ikisi',
        groupBy: 'fabrika', sortCol: '', sortDir: 'asc', editMode: false
    };
    const REPORT_DEFAULTS = {
        title: 'Fabrika Dağıtım Raporu', kpis: true, fabTable: true, plates: true, monthly: true, excelDetail: true,
        tek: true, vardiya: true, toplam: false, tutar: false, taseron: true, ozmal: true, ownerTotal: true,
        orient: 'portrait', size: 'normal', sort: 'name', splitMonths: false, pageBreak: false, note: ''
    };

    const st = {
        token: 0, built: false,
        raw: { puantaj: [], vehicles: {}, customers: {}, settings: new Map(), groups: [], prices: new Map(), overrides: new Map(), allVehicles: [], fabPrices: [], fabPricesOk: true, priceList: [], priceListOk: true, priceListErr: '' },
        months: [], allRows: [], rows: [],
        opts: Object.assign({}, DEFAULTS, readLS(LS_OPTS, {})),
        plates: (() => { const p = readLS(LS_PLATES, null); return Array.isArray(p) ? new Set(p) : null; })(),
        selected: new Set(), collapsed: new Set(), order: [], lastIdx: -1,
        pickerQuery: '', detailQuery: '', shiftDown: false, report: null, rpOff: new Set(), focus: null, savedAt: null
    };
    // Eski sekme adlarını taşı
    st.opts.tab = { ozet: 'fabrika', pivot: 'aylik', detay: 'plaka' }[st.opts.tab] || st.opts.tab;
    // Ek sekmeler (ör. dagitim-fatura.js) registerTab ile eklenir
    const CORE_TABS = ['fabrika', 'aylik', 'plaka', 'fiyat'];
    const plugins = new Map();
    const knownTab = t => CORE_TABS.includes(t) || plugins.has(t);
    const saveOpts = () => writeLS(LS_OPTS, st.opts);
    const savePlates = () => writeLS(LS_PLATES, st.plates ? Array.from(st.plates) : null);

    // ---------------- İskelet ----------------
    function build() {
        const host = $('content-dagitim');
        if (!host) return false;
        if (st.built && host.querySelector('.dg-top')) return true;
        st.built = true;
        const now = new Date().toISOString().slice(0, 7);
        host.innerHTML = `
<div class="dg-top">
  <div class="dg-tabs" role="tablist" aria-label="Dağıtım Analizi bölümleri">
    <button type="button" data-dg-tab="fabrika">Fabrika özeti</button>
    <button type="button" data-dg-tab="aylik">Aylık döküm</button>
    <button type="button" data-dg-tab="plaka">Araç bazında</button>
    <button type="button" data-dg-tab="fiyat">Fiyatlar</button>
  </div>
  <div class="dg-top-actions">
    <button type="button" class="dg-btn" data-dg-act="open-drawer" title="Hesaba girecek araçları seç">Araç seçimi <b id="dg-plate-count"></b></button>
    <button type="button" class="dg-btn is-primary" data-dg-act="open-report">Rapor / Yazdır</button>
  </div>
</div>
<div class="dg-bar">
  <div class="dg-field"><label for="dagitim-from">Dönem</label>
    <div class="dg-range"><input type="month" id="dagitim-from" value="${now}"><span>–</span><input type="month" id="dagitim-to" value="${now}" aria-label="Bitiş ayı"></div></div>
  <div class="dg-field"><label for="dagitim-preset">Hazır dönem</label>
    <select id="dagitim-preset"><option value="">Seç…</option><option value="0">Bu ay</option><option value="1">Geçen ay</option><option value="3">Son 3 ay</option><option value="6">Son 6 ay</option><option value="y">Bu yıl</option></select></div>
  <div class="dg-field"><label for="dagitim-fabrika">Fabrika</label><select id="dagitim-fabrika"><option value="">Tüm fabrikalar</option></select></div>
  <div class="dg-field"><label>Araç türü</label>
    <div class="dg-seg" role="group" aria-label="Araç türü">
      <button type="button" data-dg-owner="">Tümü</button><button type="button" data-dg-owner="taseron">Taşeron</button><button type="button" data-dg-owner="ozmal">Özmal</button><button type="button" data-dg-owner="diger" hidden>Diğer araç</button>
    </div></div>
  <div class="dg-field dg-field-end"><button type="button" class="dg-btn" data-dg-act="toggle-more" aria-expanded="false" id="dg-more-btn">Ayarlar <span id="dg-more-badge" class="dg-badge" hidden></span></button></div>
</div>
<div id="dg-more" class="dg-more" hidden>
  <div class="dg-more-item"><label>Sayılar nereden gelsin?</label>
    <div class="dg-seg"><button type="button" data-dg-source="hakedis">Hakediş</button><button type="button" data-dg-source="puantaj">Fabrika puantajı</button></div></div>
  <div class="dg-more-item"><label for="dagitim-puantaj">Hangi satırlar?</label>
    <select id="dagitim-puantaj"><option value="">Hepsi</option><option value="yok">Buradan elle eklenenler</option></select></div>
  <div class="dg-more-item"><label class="dg-switch"><input type="checkbox" id="dagitim-show-prices"><span></span>Fiyat ve tutar</label></div>
  <div class="dg-more-item"><label class="dg-switch"><input type="checkbox" id="dagitim-only-edited"><span></span>Sadece burada düzelttiklerim</label>
    <label class="dg-switch"><input type="checkbox" id="dagitim-show-excluded"><span></span>Hariç tuttuklarımı da göster</label></div>
  <div class="dg-more-item"><label for="dagitim-kdv">KDV %</label><input type="number" id="dagitim-kdv" min="0" step="1"></div>
</div>
<div id="dg-chips" class="dg-chips"></div>
<div id="dg-kpis" class="dg-kpis"></div>
<div id="dg-tab-fabrika" class="dg-tab"></div>
<div id="dg-tab-aylik" class="dg-tab"></div>
<div id="dg-tab-plaka" class="dg-tab"></div>
<div id="dg-tab-fiyat" class="dg-tab"></div>
<div id="dg-drawer" class="dg-drawer" hidden>
  <div class="dg-drawer-backdrop" data-dg-act="close-drawer"></div>
  <aside class="dg-drawer-panel" role="dialog" aria-label="Araç seçimi">
    <div class="dg-drawer-head"><h4>Araç seçimi</h4><span id="dg-picker-count"></span><button type="button" class="dg-x" data-dg-act="close-drawer" aria-label="Kapat">×</button></div>
    <input type="search" id="dagitim-picker-search" placeholder="Plaka, firma veya fabrika ara">
    <div class="dg-quick">
      <button type="button" data-dg-pick="all">Hepsi</button><button type="button" data-dg-pick="none">Hiçbiri</button>
      <button type="button" data-dg-pick="invert">Ters çevir</button><button type="button" data-dg-pick="found">Sadece arananlar</button>
    </div>
    <div class="dg-group-row">
      <select id="dagitim-grup" aria-label="Kayıtlı grup"><option value="">Kayıtlı grup…</option></select>
      <button type="button" data-dg-act="group-save" title="Seçili plakaları grup olarak kaydet">Kaydet</button>
      <button type="button" data-dg-act="group-update" title="Seçili grubu bu seçimle güncelle">Güncelle</button>
      <button type="button" data-dg-act="group-del" title="Seçili grubu sil">Sil</button>
    </div>
    <div id="dg-picker-list" class="dg-picker-list"></div>
    <button type="button" class="dg-btn is-primary dg-drawer-done" data-dg-act="close-drawer">Tamam</button>
  </aside>
</div>`;
        plugins.forEach(injectPlugin);
        host.addEventListener('click', onClick);
        host.addEventListener('change', onChange);
        host.addEventListener('input', onInput);
        host.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.dg-num, .dg-note')) e.target.blur(); });
        return true;
    }

    function syncInputs() {
        const o = st.opts;
        const set = (id, prop, v) => { const el = $(id); if (el && el[prop] !== v) el[prop] = v; };
        set('dagitim-show-prices', 'checked', !!o.showPrices);
        set('dagitim-only-edited', 'checked', !!o.onlyEdited);
        set('dagitim-show-excluded', 'checked', !!o.showExcluded);
        set('dagitim-kdv', 'value', String(o.kdv));
        if (o.puantaj === 'hakedis') o.puantaj = '';
        set('dagitim-puantaj', 'value', o.puantaj || '');
        const host = $('content-dagitim');
        host.querySelectorAll('[data-dg-owner]').forEach(b => b.classList.toggle('is-active', (b.dataset.dgOwner || '') === (o.owner || '')));
        const diger = host.querySelector('[data-dg-owner="diger"]');
        if (diger) diger.hidden = !(st.rows.some(r => r.owner === 'diger') || o.owner === 'diger');
        host.querySelectorAll('[data-dg-source]').forEach(b => b.classList.toggle('is-active', b.dataset.dgSource === o.source));
        host.querySelectorAll('[data-dg-tab]').forEach(b => b.classList.toggle('is-active', b.dataset.dgTab === o.tab));
        CORE_TABS.concat(Array.from(plugins.keys())).forEach(t => { const el = $('dg-tab-' + t); if (el) el.hidden = t !== o.tab; });
        host.classList.toggle('dg-prices-on', !!o.showPrices);
        // Ayarlar düğmesindeki sayı: varsayılandan farklı ayar adedi
        const changed = [o.source !== 'hakedis', !!o.puantaj, !!o.showPrices, !!o.onlyEdited, !!o.showExcluded].filter(Boolean).length;
        const badge = $('dg-more-badge'); if (badge) { badge.hidden = !changed; badge.textContent = changed; }
        const pl = $('dg-period-label'); if (pl && st.months.length) pl.textContent = periodText() + (o.source === 'puantaj' ? ' · fabrika puantajı gösteriliyor' : '');
    }

    // ---------------- Veri ----------------
    async function load() {
        if (!build()) return;
        syncInputs();
        if (!sb() || win.supabaseUrl === 'YOUR_SUPABASE_URL') return;
        const myToken = ++st.token;
        const from = $('dagitim-from').value || new Date().toISOString().slice(0, 7);
        let to = $('dagitim-to').value || from;
        if (to < from) { to = from; $('dagitim-to').value = to; }
        const months = core.monthsBetween(from, to);
        if (!months.length) return;
        setLoading(true);
        const first = core.prevMonth(months[0]);
        const last = months[months.length - 1];
        const lp = last.split('-').map(Number);
        const end = `${last}-${String(new Date(lp[0], lp[1], 0).getDate()).padStart(2, '0')}`;
        try {
            const [pz, ar, mu, ay, gr, tn, fy, kf] = await Promise.all([
                sb().from('musteri_servis_puantaj').select('arac_id, musteri_id, tarih, tek, vardiya, cikis_8, giris_2030, mesai, bolge').gte('tarih', `${first}-01`).lte('tarih', end),
                sb().from('araclar').select('id, plaka, mulkiyet_durumu, firma_adi'),
                sb().from('musteriler').select('id, ad'),
                sb().from('dagitim_analizi_ayarlari').select('*').gte('donem', first).lte('donem', last),
                sb().from('dagitim_analizi_gruplari').select('*').order('ad'),
                // Hakediş ekranının fiyat ve elle düzeltilen sayı kayıtları (yalnızca okunur)
                sb().from('musteri_arac_tanimlari').select('*').or(`donem.lte.${last},donem.is.null`),
                // Bu ekranın kendi fabrika fiyatları (hakediş / cari tablolarından ayrı)
                sb().from('dagitim_analizi_fiyatlari').select('*').lte('gecerli_donem', last),
                // Tek fiyat listesi: fabrika (satış) ve taşeron fiyatları, kalem kalem
                sb().from('karlilik_fiyatlari').select('*').lte('gecerli_donem', last)
            ]);
            if (myToken !== st.token) return;
            [pz, ar, mu].forEach(r => { if (r.error) throw r.error; });
            if (ay.error) notify('Dağıtım ayarları okunamadı: ' + ay.error.message, true);
            if (tn && tn.error) notify('Hakediş düzeltmeleri okunamadı, ham puantaj gösteriliyor: ' + tn.error.message, true);
            const raw = st.raw;
            raw.puantaj = pz.data || [];
            raw.allVehicles = (ar.data || []).slice().sort((a, b) => trCmp(a.plaka, b.plaka));
            raw.vehicles = {}; raw.allVehicles.forEach(a => { raw.vehicles[a.id] = a; });
            raw.customers = {}; (mu.data || []).forEach(m => { raw.customers[m.id] = m; });
            raw.settings = new Map(); (ay.data || []).forEach(s => raw.settings.set(core.keyOf(s.donem, s.musteri_id, s.arac_id, s.bolge), s));
            raw.groups = gr && !gr.error ? (gr.data || []) : [];
            raw.fabPricesOk = !(fy && fy.error);
            raw.fabPrices = fy && !fy.error ? (fy.data || []) : [];
            raw.priceListOk = !(kf && kf.error); raw.priceListErr = kf && kf.error ? kf.error.message : '';
            raw.priceList = kf && !kf.error ? (kf.data || []) : [];
            raw.prices = new Map(); raw.overrides = new Map();
            const defs = (tn && tn.data) || [];
            const HC = win.HakedisCalculations;
            if (defs.length && HC) {
                // Hakediş ekranıyla aynı kural: dönem düzeltmesi yalnızca o aya ve bölgeye ait kayıttan alınır.
                const idx = HC.indexByPair ? HC.indexByPair(defs) : null;
                const defsFor = (m, a) => (idx ? HC.pairRows(idx, m, a) : defs);
                core.aggregate({ puantaj: raw.puantaj, settings: raw.settings, vehicles: raw.vehicles, customers: raw.customers, source: 'puantaj' }).forEach(r => {
                    const d = HC.selectPriceDefinition(defsFor(r.musteri_id, r.arac_id), { musteriId: r.musteri_id, aracId: r.arac_id, bolge: r.bolge, donem: r.donem });
                    if (!d) return;
                    const ctx = { bolge: r.bolge, donem: r.donem, fallback: null };
                    const o = { tek: HC.periodOverride(d, 'override_tek', ctx), vardiya: HC.periodOverride(d, 'override_vardiya', ctx) };
                    core.EXTRA_KEYS.forEach(k => { o[k] = HC.periodOverride(d, 'override_' + k, ctx); });
                    if (Object.values(o).some(x => x !== null)) raw.overrides.set(r.key, o);
                    const pr = { tek_fiyat: parseFloat(d.tek_fiyat) || 0, vardiya_fiyat: parseFloat(d.vardiya_fiyat) || 0 };
                    core.EXTRA_KEYS.forEach(k => { pr[k + '_fiyat'] = parseFloat(d[k + '_fiyat']) || 0; });
                    raw.prices.set(r.key, pr);
                });
            }
            st.months = months;
            recompute();
            plugins.forEach(pl => { if (pl.onData) Promise.resolve(pl.onData(api)).then(() => { if (st.opts.tab === pl.id) render(); }).catch(e => console.error(e)); });
        } catch (e) {
            console.error('Dağıtım analizi hatası:', e);
            const el = $('dg-tab-' + st.opts.tab);
            if (el) el.innerHTML = `<div class="dg-empty is-error">Veri alınamadı: ${esc(e.message || e)}</div>`;
        } finally {
            if (myToken === st.token) setLoading(false);
        }
    }
    function setLoading(on) { const h = $('content-dagitim'); if (h) h.classList.toggle('is-loading', on); }

    function recompute() {
        const raw = st.raw;
        st.allRows = core.aggregate({ puantaj: raw.puantaj, settings: raw.settings, vehicles: raw.vehicles, customers: raw.customers,
            prices: raw.prices, overrides: raw.overrides, source: st.opts.source, fabPrices: raw.fabPrices, priceList: raw.priceList });
        st.rows = st.allRows.filter(r => r.donem >= st.months[0]);
        const keys = new Set(st.rows.map(r => r.key));
        st.selected.forEach(k => { if (!keys.has(k)) st.selected.delete(k); });
        fillSelects();
        render();
        if (st.report) renderReportPreview();
    }

    function fillSelects() {
        const sel = $('dagitim-fabrika');
        if (sel) {
            const cur = sel.value;
            const fabs = new Map(); st.rows.forEach(r => fabs.set(r.musteri_id, r.fabrika));
            const list = Array.from(fabs.entries()).sort((a, b) => trCmp(a[1], b[1]));
            sel.innerHTML = `<option value="">Tüm fabrikalar (${list.length})</option>` + list.map(([id, ad]) => `<option value="${esc(id)}">${esc(ad)}</option>`).join('');
            sel.value = fabs.has(cur) ? cur : '';
        }
        const gs = $('dagitim-grup');
        if (gs) {
            const gc = gs.value;
            gs.innerHTML = '<option value="">Kayıtlı grup…</option>' + st.raw.groups.map(g => `<option value="${esc(g.id)}">${esc(g.ad)} (${(g.arac_idler || []).length})</option>`).join('');
            gs.value = st.raw.groups.some(g => String(g.id) === gc) ? gc : '';
        }
    }

    // ---------------- Filtreler ----------------
    function baseRows(includePrev) {
        const o = st.opts;
        const fab = ($('dagitim-fabrika') || {}).value || '';
        return (includePrev ? st.allRows : st.rows).filter(r =>
            (!fab || r.musteri_id === fab) && (!o.owner || r.owner === o.owner) &&
            (!o.puantaj || (o.puantaj === 'yok' ? r.puantaj_yok : o.puantaj === 'hakedis' ? r.hakedis_duzeltme : true)) &&
            (!o.onlyEdited || r.duzeltildi || r.gizli));
    }
    const plateOk = r => !st.plates || st.plates.has(r.arac_id);
    const scopeRows = includePrev => baseRows(includePrev).filter(plateOk);
    const counted = () => scopeRows(false).filter(r => !r.gizli);
    // "Bu fabrikanın satırlarını aç" yalnızca Plakalar sekmesini daraltır; ana Fabrika filtresine dokunmaz
    function endFocus() {
        if (!st.focus) return;
        Object.assign(st.opts, { groupBy: st.focus.prevGroup || 'fabrika', editMode: !!st.focus.prevEdit });
        st.focus = null; st.selected.clear(); st.detailQuery = '';
    }
    function detailRows() {
        const q = normQ(st.detailQuery);
        const fid = st.focus && st.focus.id;
        return scopeRows(false).filter(r => (!fid || r.musteri_id === fid) && (st.opts.showExcluded || !r.gizli) && (!q || normQ(r.plaka).includes(q) || normQ(r.fabrika).includes(q) || normQ(r.sahip).includes(q)));
    }
    function periodText() { if (!st.months.length) return ''; const a = st.months[0], b = st.months[st.months.length - 1]; return a === b ? monthLabel(a) : `${monthLabel(a)} – ${monthLabel(b)}`; }
    function ownersIn(rows) { return ['taseron', 'ozmal'].concat(rows.some(r => r.owner === 'diger' && !r.gizli) ? ['diger'] : []); }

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
    function pickerMatches(p) {
        const q = normQ(st.pickerQuery);
        return !q || normQ(p.plaka).includes(q) || normQ(p.sahip).includes(q) || Array.from(p.fabrikalar).some(f => normQ(f).includes(q));
    }

    // ---------------- Çizim ----------------
    function render() {
        if (!knownTab(st.opts.tab)) st.opts.tab = 'fabrika';
        const a = doc.activeElement;
        const focus = a && a.dataset && a.dataset.dgField ? { f: a.dataset.dgField, k: a.dataset.key } : null;
        syncInputs();
        renderChips();
        renderPlateCount();
        if (!$('dg-drawer').hidden) renderPicker();
        renderKpis();
        if (st.opts.tab === 'fabrika') renderFabrika();
        else if (plugins.has(st.opts.tab)) { const pl = plugins.get(st.opts.tab); try { pl.render($('dg-tab-' + pl.id), api); } catch (e) { console.error(e); } }
        else if (st.opts.tab === 'aylik') renderAylik();
        else if (st.opts.tab === 'fiyat') renderFiyat();
        else renderPlaka();
        if (focus) {
            const el = Array.from(doc.querySelectorAll('#content-dagitim [data-dg-field]')).find(x => x.dataset.dgField === focus.f && x.dataset.key === focus.k);
            if (el) { el.focus(); if (el.select) el.select(); }
        }
    }

    function renderPlateCount() {
        const all = pickerPlates();
        const on = st.plates ? all.filter(p => st.plates.has(p.id)).length : all.length;
        const el = $('dg-plate-count'); if (el) el.textContent = st.plates ? `${on} / ${all.length}` : `${all.length}`;
    }

    function renderChips() {
        const el = $('dg-chips'); if (!el) return;
        const o = st.opts; const chips = [];
        const fabSel = $('dagitim-fabrika');
        if (fabSel && fabSel.value) chips.push(['fabrika', fabSel.options[fabSel.selectedIndex].text]);
        if (o.owner) chips.push(['owner', L[o.owner]]);
        if (st.plates) { const g = currentGroup(); chips.push(['plates', g ? `Grup: ${g.ad}` : `${pickerPlates().filter(p => st.plates.has(p.id)).length} plaka seçili`]); }
        if (o.puantaj) chips.push(['puantaj', o.puantaj === 'yok' ? 'Elle eklenenler' : 'Hakedişte düzeltilenler']);
        if (o.onlyEdited) chips.push(['onlyEdited', 'Burada düzelttiklerim']);
        if (o.source === 'puantaj') chips.push(['source', 'Kaynak: fabrika puantajı']);
        el.innerHTML = chips.map(([k, t]) => `<span class="dg-chip">${esc(t)}<button type="button" data-dg-unchip="${k}" aria-label="${esc(t)} filtresini kaldır">×</button></span>`).join('')
            + (chips.length > 1 ? '<button type="button" class="dg-link" data-dg-act="clear-filters">Hepsini temizle</button>' : '');
    }

    function deltaPill(cur, prev) {
        const c = core.pctChange(cur, prev);
        if (c === null || c === 0) return '';
        return `<em class="dg-pill ${c > 0 ? 'up' : 'down'}" title="Önceki aya göre">${c > 0 ? '▲' : '▼'} %${Math.abs(c).toLocaleString('tr-TR')}</em>`;
    }
    // ---- Ek kalemler (8 çıkışı, 20:30 giriş, mesai) — yalnızca varsa gösterilir ----
    const EXK = core.EXTRA_KEYS, EXL = core.EXTRA_LABEL;
    function extrasSum(rows) {
        const t = { any: false };
        EXK.forEach(k => { t[k] = 0; });
        rows.forEach(r => { if (r.gizli) return; EXK.forEach(k => { t[k] += r[k + '_top'] || 0; }); });
        t.any = EXK.some(k => t[k] > 0);
        return t;
    }
    const extrasKeys = rows => { const t = extrasSum(rows); return EXK.filter(k => t[k] > 0); };
    const extrasText = t => EXK.filter(k => t[k] > 0).map(k => `${EXL[k]} <b>${fmt(t[k])}</b>`).join('<span class="dg-sep">·</span>') || '<span class="dg-z">–</span>';
    function renderKpis() {
        const el = $('dg-kpis'); if (!el) return;
        const o = st.opts;
        // Adet kartları yalnızca adet gösteren sekmelerde; fiyat, fatura ve kârlılığın kendi özeti var
        el.hidden = !['fabrika', 'aylik', 'plaka'].includes(o.tab);
        if (el.hidden) return;
        const rows = scopeRows(false);
        const t = core.totals(rows);
        const prev = st.months.length === 1 ? core.totals(scopeRows(true).filter(r => r.donem === core.prevMonth(st.months[0]))) : null;
        const split = k => `<span class="dg-split"><i class="own-taseron">Taşeron <b>${fmt(t.owner.taseron[k])}</b></i><i class="own-ozmal">Özmal <b>${fmt(t.owner.ozmal[k])}</b></i>${t.owner.diger[k] ? `<i>Diğer <b>${fmt(t.owner.diger[k])}</b></i>` : ''}</span>`;
        let html = `
<div class="dg-kpi is-tek"><small>Tek</small><strong>${fmt(t.tek)}${prev ? deltaPill(t.tek, prev.tek) : ''}</strong>${split('tek')}</div>
<div class="dg-kpi is-vardiya"><small>Vardiya</small><strong>${fmt(t.vardiya)}${prev ? deltaPill(t.vardiya, prev.vardiya) : ''}</strong>${split('vardiya')}</div>
<div class="dg-kpi"><small>Tek + vardiya</small><strong>${fmt(t.tek + t.vardiya)}</strong><span class="dg-split"><i>${t.plaka.size} araç</i><i>${t.fabrika.size} fabrika</i></span></div>`;
        const exs = extrasSum(rows);
        if (exs.any) {
            const exOwn = ow => extrasSum(rows.filter(r => r.owner === ow));
            const et = exOwn('taseron'), eo = exOwn('ozmal');
            html += `<div class="dg-kpi is-extra"><small>Ek kalemler</small><div class="dg-extra-list">${EXK.filter(k => exs[k] > 0).map(k => `<div><span>${EXL[k]}</span><b>${fmt(exs[k])}</b><i>Taşeron ${fmt(et[k])} · Özmal ${fmt(eo[k])}</i></div>`).join('')}</div></div>`;
        }
        if (o.showPrices) {
            const kdv = t.tutar * (Number(o.kdv) || 0) / 100;
            html += `<div class="dg-kpi is-money"><small>Tutar</small><strong>${money(t.tutar)}</strong><span class="dg-split"><i>KDV dahil <b>${money(t.tutar + kdv)}</b></i></span></div>`;
        }
        // Dikkat gerektirenler tek satırda
        const notes = [];
        const ex = rows.filter(r => r.gizli).length;
        if (ex) notes.push(`<button type="button" class="dg-note-btn" data-dg-filter="excluded">${ex} satır hesaptan çıkarıldı</button>`);
        if (o.showPrices) {
            const unpriced = rows.filter(r => !r.gizli && ((r.tek_top && r.tek_fiyat == null) || (r.vardiya_top && r.vardiya_fiyat == null))).length;
            if (unpriced) notes.push(`<button type="button" class="dg-note-btn is-warn" data-dg-filter="unpriced">${unpriced} satırın fiyatı yok</button>`);
        }
        el.innerHTML = html + (notes.length ? `<div class="dg-notes">${notes.join('')}</div>` : '');
    }

    // ---- Fabrikalar ----
    function sumPlates(list) { return list.reduce((a, p) => ({ tek: a.tek + p.tek, vardiya: a.vardiya + p.vardiya, tutar: a.tutar + p.tutar }), { tek: 0, vardiya: 0, tutar: 0 }); }
    function platesHtml(fp, owners, prices, musteriId, fabRows) {
        if (!fp) return '';
        const exk = extrasKeys(fabRows || []);
        const exBy = new Map();
        (fabRows || []).forEach(r => { if (r.gizli) return; const x = exBy.get(r.arac_id) || {}; exk.forEach(k => { x[k] = (x[k] || 0) + (r[k + '_top'] || 0); }); exBy.set(r.arac_id, x); });
        const exTh = exk.map(k => `<th class="num">${EXL[k]}</th>`).join('');
        const exTd = id => exk.map(k => `<td class="num">${fmt((exBy.get(id) || {})[k] || 0)}</td>`).join('');
        const exFoot = list => exk.map(k => `<td class="num">${fmt(list.reduce((a, p) => a + ((exBy.get(p.arac_id) || {})[k] || 0), 0))}</td>`).join('');
        return `<div class="dg-plates">${owners.map(ow => {
            const list = fp.owners[ow] || [];
            const s = sumPlates(list);
            return `<div class="dg-plates-col own-${ow}">
  <div class="dg-plates-title">${L[ow]} <span>${list.length} araç</span></div>
  ${list.length ? `<table><thead><tr><th>Plaka</th><th class="num">Tek</th><th class="num">Vardiya</th>${exTh}${prices ? '<th class="num">Tutar</th>' : ''}</tr></thead>
  <tbody>${list.map(p => `<tr><td><b>${esc(p.plaka)}</b>${p.sahip && ow !== 'ozmal' ? ` <span class="dg-firm">${esc(p.sahip)}</span>` : ''}</td><td class="num">${fmt(p.tek)}</td><td class="num">${fmt(p.vardiya)}</td>${exTd(p.arac_id)}${prices ? `<td class="num">${money(p.tutar)}</td>` : ''}</tr>`).join('')}</tbody>
  <tfoot><tr><td>Toplam</td><td class="num">${fmt(s.tek)}</td><td class="num">${fmt(s.vardiya)}</td>${exFoot(list)}${prices ? `<td class="num">${money(s.tutar)}</td>` : ''}</tr></tfoot></table>`
                : `<p class="dg-none">${L[ow]} araç yok</p>`}
</div>`;
        }).join('')}</div><button type="button" class="dg-link" data-dg-goto="${esc(musteriId)}">Bu fabrikanın satırlarını aç / düzenle →</button>`;
    }
    function renderFabrika() {
        const el = $('dg-tab-fabrika'); if (!el) return;
        const o = st.opts;
        const rows = scopeRows(false);
        const multi = st.months.length > 1;
        const merge = !multi || o.mergeMonths;
        const lines = core.fabrikaBreakdown(rows, merge);
        const grandOf = rs => core.fabrikaBreakdown(rs.map(r => Object.assign({}, r, { musteri_id: '*' })), true)[0];
        const grand = grandOf(rows);
        const owners = ownersIn(rows);
        const prices = !!o.showPrices;
        const plates = core.fabrikaPlates(rows);
        const z = v => (v ? fmt(v) : '<span class="dg-z">–</span>');
        const cells = g => owners.map(ow => `<td class="num grp own-bg-${ow}">${z(g.own[ow].tek)}</td><td class="num own-bg-${ow}">${z(g.own[ow].vardiya)}</td>`).join('')
            + `<td class="num grp tot">${fmt(g.top.tek)}</td><td class="num tot">${fmt(g.top.vardiya)}</td>${prices ? `<td class="num">${money(g.top.tutar)}</td>` : ''}`;
        const lead = 0;
        const hasEx = extrasSum(rows).any;
        const exCell = rs => hasEx ? `<td class="grp dg-extra-cell">${extrasText(extrasSum(rs))}</td>` : '';
        const colCount = 1 + lead + owners.length * 2 + 2 + (prices ? 1 : 0) + (hasEx ? 1 : 0);
        const gRows = g => rows.filter(r => r.musteri_id === g.musteri_id && (merge || r.donem === g.donem));
        const rowHtml = g => {
            const k = 'fab:' + g.key;
            const open = o.expandPlates ? !st.collapsed.has(k) : st.collapsed.has('open:' + k);
            const fp = merge ? plates.get(g.musteri_id) : core.fabrikaPlates(rows.filter(r => r.donem === g.donem)).get(g.musteri_id);
            return `<tr class="dg-fab-row ${open ? 'is-open' : ''}" data-dg-expand="${esc(k)}">
  ${lead ? '<td></td>' : ''}<td><span class="dg-caret">${open ? '▾' : '▸'}</span>${esc(g.fabrika)}</td>${cells(g)}${exCell(gRows(g))}
</tr>${open ? `<tr class="dg-expand"><td colspan="${colCount}">${platesHtml(fp, owners, prices, g.musteri_id, gRows(g))}</td></tr>` : ''}`;
        };
        let body = '';
        if (!merge) {
            st.months.forEach(m => {
                const ls = lines.filter(g => g.donem === m);
                if (!ls.length) return;
                body += `<tr class="dg-month-head"><td colspan="${colCount}">${esc(monthLabel(m))}</td></tr>` + ls.map(rowHtml).join('');
                const sub = grandOf(rows.filter(r => r.donem === m));
                if (sub) body += `<tr class="dg-subtotal"><td>${esc(monthLabel(m))} toplamı</td>${cells(sub)}${exCell(rows.filter(r => r.donem === m))}</tr>`;
            });
        } else body = lines.map(rowHtml).join('');
        el.innerHTML = `
<div class="dg-tools">
  <label class="dg-switch"><input type="checkbox" data-dg-opt="expandPlates" ${o.expandPlates ? 'checked' : ''}><span></span>Tüm araç listelerini aç</label>
  ${multi ? `<label class="dg-switch"><input type="checkbox" data-dg-opt="mergeMonths" ${o.mergeMonths ? 'checked' : ''}><span></span>Ayları birleştir</label>` : ''}
</div>
<div class="dg-table-wrap"><table class="dg-table dg-fab-table">
  <thead>
    <tr>${lead ? '<th rowspan="2"></th>' : ''}<th rowspan="2">Fabrika</th>${owners.map(ow => `<th colspan="2" class="grp own-head own-${ow}">${L[ow]}</th>`).join('')}<th colspan="2" class="grp own-head">Toplam</th>${prices ? '<th rowspan="2" class="num">Tutar</th>' : ''}${hasEx ? '<th rowspan="2" class="grp">Ek kalemler</th>' : ''}</tr>
    <tr>${owners.map(ow => `<th class="num grp own-bg-${ow}">Tek</th><th class="num own-bg-${ow}">Vardiya</th>`).join('')}<th class="num grp">Tek</th><th class="num">Vardiya</th></tr>
  </thead>
  <tbody>${body || `<tr><td colspan="${colCount}" class="dg-empty">Bu filtrelerde kayıt yok</td></tr>`}</tbody>
  ${grand ? `<tfoot><tr>${lead ? '<td></td>' : ''}<td>Genel toplam</td>${cells(grand)}${exCell(rows)}</tr></tfoot>` : ''}
</table></div>`;
    }

    // ---- Ay ay ----
    const METRICS = { ikisi: 'Tek / Vardiya', tek: 'Tek', vardiya: 'Vardiya', toplam: 'Tek + Vardiya', tutar: 'Tutar' };
    const mval = (c, m) => !c ? 0 : m === 'tek' ? c.tek : m === 'vardiya' ? c.vardiya : m === 'tutar' ? c.tutar : c.tek + c.vardiya;
    function mhtml(c, m) {
        if (!c || (!c.tek && !c.vardiya && !c.tutar)) return '<span class="dg-z">–</span>';
        if (m === 'ikisi') return `${fmt(c.tek)}<span class="dg-sep">/</span>${fmt(c.vardiya)}`;
        return m === 'tutar' ? money(c.tutar) : fmt(mval(c, m));
    }
    function renderAylik() {
        const el = $('dg-tab-aylik'); if (!el) return;
        const o = st.opts;
        const m = o.pivotMetric === 'tutar' && !o.showPrices ? 'ikisi' : o.pivotMetric;
        const p = core.pivotBy(scopeRows(false), st.months, o.pivotDim);
        let max = 0;
        p.lines.forEach(l => { if (!(l.level === 0 && l.hasChildren)) st.months.forEach(mo => { max = Math.max(max, mval(l.cells[mo], m)); }); });
        const heat = c => { const v = mval(c, m); return v && max ? ` style="background:rgba(249,115,22,${(0.04 + 0.22 * v / max).toFixed(3)})"` : ''; };
        const n = st.months.length;
        const avg = c => m === 'ikisi' ? `${fmt(c.tek / n)}<span class="dg-sep">/</span>${fmt(c.vardiya / n)}` : m === 'tutar' ? money(c.tutar / n) : fmt(mval(c, m) / n);
        const dims = { fabrika: 'Fabrika', fabrika_plaka: 'Fabrika › Plaka', plaka: 'Plaka', mulkiyet: 'Araç türü' };
        const line = l => {
            const parent = l.level === 0 && l.hasChildren;
            const ck = 'pv:' + l.label;
            if (l.level === 1 && st.collapsed.has('pv:' + l.parent)) return '';
            return `<tr class="${parent ? 'dg-subtotal dg-toggle' : ''} ${l.level === 1 ? 'dg-child' : ''}" ${parent ? `data-dg-collapse="${esc(ck)}"` : ''}>
  <td>${parent ? `<span class="dg-caret">${st.collapsed.has(ck) ? '▸' : '▾'}</span>` : ''}${esc(l.label)}${l.sub && o.pivotDim !== 'mulkiyet' ? ` <span class="dg-firm">${esc(l.sub)}</span>` : ''}</td>
  ${st.months.map(mo => `<td class="num"${parent ? '' : heat(l.cells[mo])}>${mhtml(l.cells[mo], m)}</td>`).join('')}
  <td class="num grp tot">${mhtml(l.total, m)}</td>${n > 1 ? `<td class="num dg-muted">${avg(l.total)}</td>` : ''}
</tr>`;
        };
        el.innerHTML = `
<div class="dg-tools">
  <label class="dg-inline">Satırlar <select data-dg-opt="pivotDim">${Object.entries(dims).map(([k, v]) => `<option value="${k}" ${o.pivotDim === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
  <label class="dg-inline">Gösterilen <select data-dg-opt="pivotMetric">${Object.entries(METRICS).filter(([k]) => k !== 'tutar' || o.showPrices).map(([k, v]) => `<option value="${k}" ${m === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
</div>
<div class="dg-table-wrap"><table class="dg-table">
  <thead><tr><th>${dims[o.pivotDim] || 'Fabrika'}</th>${st.months.map(mo => `<th class="num">${esc(monthShort(mo))}</th>`).join('')}<th class="num grp">Toplam</th>${n > 1 ? '<th class="num">Aylık ort.</th>' : ''}</tr></thead>
  <tbody>${p.lines.map(line).join('') || `<tr><td colspan="${n + 3}" class="dg-empty">Bu filtrelerde kayıt yok</td></tr>`}</tbody>
  <tfoot><tr><td>Toplam</td>${st.months.map(mo => `<td class="num">${mhtml(p.colTotals[mo], m)}</td>`).join('')}<td class="num grp">${mhtml(p.grand, m)}</td>${n > 1 ? `<td class="num">${avg(p.grand)}</td>` : ''}</tr></tfoot>
</table></div>`;
    }

    // ---- Plakalar ----
    const numInput = (field, r, value, step, ph) => `<input type="number" step="${step}" class="dg-num" data-dg-field="${field}" data-key="${esc(r.key)}" value="${value == null || (value === 0 && field.endsWith('_ek')) ? '' : value}" placeholder="${ph || ''}" aria-label="${field}">`;
    function renderPlaka() {
        const el = $('dg-tab-plaka'); if (!el) return;
        const o = st.opts;
        const edit = !!o.editMode;
        const prices = !!o.showPrices;
        const rows = core.sortRows(detailRows(), o.sortCol, o.sortDir);
        const groups = core.groupRows(rows, o.groupBy);
        if (o.groupBy === 'mulkiyet') groups.sort((x, y) => core.OWNER_ORDER.indexOf(x.key.split(':')[1]) - core.OWNER_ORDER.indexOf(y.key.split(':')[1]));
        const srcLbl = o.source === 'puantaj' ? 'Puantaj ' : 'Mevcut ';
        st.order = [];
        const sortTh = (col, label, cls) => `<th class="${cls || ''} dg-sortable ${o.sortCol === col ? 'is-sorted' : ''}" data-dg-sort="${col}">${label}${o.sortCol === col ? (o.sortDir === 'asc' ? ' ▲' : ' ▼') : ''}</th>`;
        const fabSel = $('dagitim-fabrika');
        const fabId = st.focus ? st.focus.id : (fabSel ? fabSel.value : '');
        const fabName = fabId && st.raw.customers[fabId] ? st.raw.customers[fabId].ad : '';
        const showFab = o.groupBy !== 'fabrika' && !fabId;
        const sum = rs => { const t = { tek: 0, vardiya: 0, tutar: 0, ktek: 0, kvar: 0, plaka: new Set() }; EXK.forEach(k => { t[k] = 0; }); rs.forEach(r => { if (r.gizli) return; t.tek += r.tek_top; t.vardiya += r.vardiya_top; t.tutar += r.tutar; t.ktek += r.kaynak_tek; t.kvar += r.kaynak_vardiya; t.plaka.add(r.arac_id); EXK.forEach(k => { t[k] += r[k + '_top'] || 0; }); }); return t; };
        const exk = extrasKeys(rows);
        const exCells = (x, bold) => exk.map(k => `<td class="num ${exk[0] === k ? 'grp' : ''}">${bold ? `<b>${fmt(x[k + (bold === 'row' ? '_top' : '')] || 0)}</b>` : fmt(x[k + '_top'] || 0)}</td>`).join('');
        const lead = (edit ? 1 : 0) + 2 + (showFab ? 1 : 0); // [☐] Ay [Fabrika] Plaka
        const totCells = t => edit
            ? `<td class="num">${fmt(t.ktek)}</td><td></td><td class="num"><b>${fmt(t.tek)}</b></td><td class="num">${fmt(t.kvar)}</td><td></td><td class="num"><b>${fmt(t.vardiya)}</b></td>${exCells(t, 'sum')}${prices ? `<td></td><td></td><td class="num"><b>${money(t.tutar)}</b></td>` : ''}<td></td>`
            : `<td class="num"><b>${fmt(t.tek)}</b></td><td class="num"><b>${fmt(t.vardiya)}</b></td>${exCells(t, 'sum')}${prices ? `<td class="num"><b>${money(t.tutar)}</b></td>` : ''}`;
        let body = '';
        groups.forEach(g => {
            const collapsed = st.collapsed.has(g.key);
            if (o.groupBy !== 'none') {
                const gSel = g.rows.filter(r => st.selected.has(r.key)).length;
                const label = o.groupBy === 'donem' ? monthLabel(g.label) : g.label;
                const t = sum(g.rows);
                body += `<tr class="dg-group-head dg-toggle" data-dg-collapse="${esc(g.key)}">
  ${edit ? `<td><input type="checkbox" data-dg-sel-group="${esc(g.key)}" ${gSel && gSel === g.rows.length ? 'checked' : ''} ${gSel && gSel < g.rows.length ? 'data-indeterminate="1"' : ''} aria-label="${esc(label)} grubunu seç"></td>` : ''}
  <td colspan="${lead - (edit ? 1 : 0)}"><span class="dg-caret">${collapsed ? '▸' : '▾'}</span>${esc(label)} <span class="dg-muted">${t.plaka.size} araç</span></td>${totCells(t)}</tr>`;
            }
            if (collapsed) return;
            g.rows.forEach(r => {
                const idx = st.order.push(r.key) - 1;
                const tags = `${r.puantaj_yok ? '<span class="dg-tag warn">elle eklendi</span>' : ''}${r.gizli ? '<span class="dg-tag">hariç</span>' : ''}${r.not ? `<span class="dg-tag" title="${esc(r.not)}">not</span>` : ''}`;
                const plateCell = `<td><b>${esc(r.plaka)}</b> <span class="dg-own own-${r.owner}">${L[r.owner]}</span>${tags}</td>`;
                body += `<tr class="${r.gizli ? 'is-excluded' : ''} ${st.selected.has(r.key) ? 'is-selected' : ''}">
  ${edit ? `<td><input type="checkbox" data-dg-sel="${esc(r.key)}" data-idx="${idx}" ${st.selected.has(r.key) ? 'checked' : ''} aria-label="${esc(r.plaka)} seç"></td>` : ''}
  <td>${esc(monthShort(r.donem))}</td>${showFab ? `<td>${esc(r.fabrika)}</td>` : ''}${plateCell}
  ${edit ? `<td class="num dg-muted grp">${fmt(r.kaynak_tek)}</td><td class="num">${numInput('tek_ek', r, r.tek_ek, 1, '±')}</td><td class="num"><b>${fmt(r.tek_top)}</b></td>
  <td class="num dg-muted grp">${fmt(r.kaynak_vardiya)}</td><td class="num">${numInput('vardiya_ek', r, r.vardiya_ek, 1, '±')}</td><td class="num"><b>${fmt(r.vardiya_top)}</b></td>${exCells(r)}
  ${prices ? (r.fiyat_yontem === 'fabrika'
        ? `<td class="num" colspan="2"><span class="dg-fp-lock" title="Bu fabrikada fabrika fiyatı kullanılıyor. Fiyatlar sekmesinden değiştirilir.">Fabrika fiyatı · ${r.tek_fiyat != null ? money(r.tek_fiyat) : '–'} / ${r.vardiya_fiyat != null ? money(r.vardiya_fiyat) : '–'}</span></td>`
        : (() => { const own = st.raw.settings.get(r.key) || {}; const ph = (ov, v) => ov == null && v != null ? `${fmt(v)} ₺` : '₺';
            return `<td class="num">${numInput('tek_fiyat', r, own.tek_fiyat == null ? null : own.tek_fiyat, 0.01, ph(own.tek_fiyat, r.tek_fiyat))}</td><td class="num">${numInput('vardiya_fiyat', r, own.vardiya_fiyat == null ? null : own.vardiya_fiyat, 0.01, ph(own.vardiya_fiyat, r.vardiya_fiyat))}</td>`; })()) + `<td class="num">${r.tutar ? money(r.tutar) : '<span class="dg-z">–</span>'}</td>` : ''}
  <td><input type="text" class="dg-note" data-dg-field="not_metni" data-key="${esc(r.key)}" value="${esc(r.not)}" placeholder="Not" aria-label="Not"></td>`
                    : `<td class="num">${fmt(r.tek_top)}</td><td class="num">${fmt(r.vardiya_top)}</td>${exCells(r)}${prices ? `<td class="num">${r.tutar ? money(r.tutar) : '<span class="dg-z">–</span>'}</td>` : ''}`}
</tr>`;
            });
        });
        const all = sum(rows);
        const allSel = rows.length && rows.every(r => st.selected.has(r.key));
        const colCount = lead + (edit ? 7 + (prices ? 3 : 0) : 2 + (prices ? 1 : 0)) + exk.length;
        const tot = sum(rows.filter(r => !r.gizli));
        const ownTot = ['taseron', 'ozmal', 'diger'].map(ow => { const t = sum(rows.filter(r => r.owner === ow)); return t.plaka.size ? `<span class="own-${ow}">${L[ow]}: <b>${fmt(t.tek)}</b> tek · <b>${fmt(t.vardiya)}</b> vardiya <i>(${t.plaka.size} araç)</i></span>` : ''; }).join('');
        const saved = st.savedAt ? `<span class="dg-saved">✓ Kaydedildi ${st.savedAt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span>` : '';
        const where = `<div class="dg-where ${edit ? 'is-edit' : ''}" id="dg-where">
  <div class="dg-where-main">
    ${st.focus ? '<button type="button" class="dg-btn" data-dg-act="focus-back">← Fabrikalara dön</button>' : ''}
    <div class="dg-where-title">
      <small>${fabName ? 'Fabrika' : 'Kapsam'} · ${esc(periodText())}</small>
      <strong>${esc(fabName || 'Tüm fabrikalar')}</strong>
    </div>
    <div class="dg-where-mode">${edit ? '<b>✎ Düzenleme modu</b><span>Değişiklikler otomatik kaydedilir · hakedişi etkilemez</span>' : '<b>Görüntüleme</b><span>Değiştirmek için düzenleme modunu aç</span>'}${saved}</div>
  </div>
  <div class="dg-where-sum"><span>Toplam: <b>${fmt(tot.tek)}</b> tek · <b>${fmt(tot.vardiya)}</b> vardiya</span>${ownTot}</div>
</div>`;
        el.innerHTML = `${where}
<div class="dg-tools">
  <input type="search" id="dagitim-detail-search" placeholder="${fabName ? 'Bu fabrikada plaka ara' : 'Plaka veya fabrika ara'}" value="${esc(st.detailQuery)}">
  <label class="dg-inline">Grupla <select data-dg-opt="groupBy">${[['fabrika', 'Fabrika'], ['plaka', 'Plaka'], ['donem', 'Ay'], ['mulkiyet', 'Araç türü'], ['none', 'Yok']].map(([k, v]) => `<option value="${k}" ${o.groupBy === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
  <label class="dg-switch"><input type="checkbox" data-dg-opt="editMode" ${edit ? 'checked' : ''}><span></span>Düzenleme modu</label>
  ${edit ? '<button type="button" class="dg-btn" data-dg-act="open-add">+ Satır ekle</button>' : ''}
</div>
${edit ? `<p class="dg-help">${prices ? 'Fiyat kutusunda gri görünen sayı hakediş fiyatıdır; kutuya yazarsan o araç için sadece burada geçerli özel fiyat olur. ' : ''}<b>Nasıl düzenlenir?</b> “± Ek” kutusuna eklemek (+5) ya da çıkarmak (−3) istediğin adedi yaz. “Sonuç” = ${srcLbl.trim().toLocaleLowerCase('tr')} sayı + ek. Birden çok satıra aynı işlemi yapmak için soldan satırları seç (Shift ile aralık).</p>` : ''}
${edit && st.selected.size ? bulkBar() : ''}
<div id="dg-add-box"></div>
<div class="dg-table-wrap is-tall"><table class="dg-table dg-detail">
  <thead><tr>
    ${edit ? `<th><input type="checkbox" data-dg-sel-all ${allSel ? 'checked' : ''} aria-label="Tümünü seç"></th>` : ''}
    ${sortTh('donem', 'Ay')}${showFab ? sortTh('fabrika', 'Fabrika') : ''}${sortTh('plaka', 'Plaka')}
    ${edit ? `${sortTh('puantaj_tek', srcLbl + 'tek', 'num grp')}<th class="num">± Ek</th>${sortTh('tek', 'Sonuç tek', 'num')}${sortTh('puantaj_vardiya', srcLbl + 'vardiya', 'num grp')}<th class="num">± Ek</th>${sortTh('vardiya', 'Sonuç vardiya', 'num')}${exk.map((k, i) => `<th class="num ${i === 0 ? 'grp' : ''}">${EXL[k]}</th>`).join('')}${prices ? `<th class="num">Tek ₺</th><th class="num">Vardiya ₺</th>${sortTh('tutar', 'Tutar', 'num')}` : ''}<th>Not</th>`
        : `${sortTh('tek', 'Tek', 'num')}${sortTh('vardiya', 'Vardiya', 'num')}${exk.map((k, i) => `<th class="num ${i === 0 ? 'grp' : ''}">${EXL[k]}</th>`).join('')}${prices ? sortTh('tutar', 'Tutar', 'num') : ''}`}
  </tr></thead>
  <tbody>${body || `<tr><td colspan="${colCount}" class="dg-empty">Bu filtrelerde kayıt yok</td></tr>`}</tbody>
  <tfoot><tr>${edit ? '<td></td>' : ''}<td colspan="${lead - (edit ? 1 : 0)}">${fabName ? esc(fabName) + ' toplamı' : 'Genel toplam'} <span class="dg-muted">${all.plaka.size} araç</span></td>${totCells(all)}</tr></tfoot>
</table></div>`;
        el.querySelectorAll('[data-indeterminate]').forEach(cb => { cb.indeterminate = true; });
    }
    // ---- Fiyatlar: tek fiyat listesi (karlilik_fiyatlari). Fatura, tutar sütunları ve Kârlılık buradan okur.
    // Hakediş, cari ve puantaj kayıtlarına yazılmaz.
    const KAL_LABEL = { tek: 'Tek', vardiya: 'Vardiya', cikis_8: '8 Çıkışı', giris_2030: '20:30 Giriş', mesai: 'Mesai' };
    function listPriceAt(musteriId, donem, kalem) {
        let best = null;
        st.raw.priceList.forEach(p => { if (p.musteri_id === musteriId && p.kalem === kalem && p.gecerli_donem <= donem && (!best || p.gecerli_donem > best.gecerli_donem)) best = p; });
        return best;
    }
    function fabPriceAt(musteriId, donem) { return core.fabPriceResolver(st.raw.fabPrices)(musteriId, donem); }
    const pnum = v => (v == null || v === '' ? null : core.num(v));
    const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    const rng = a => { if (!a.length) return ''; const lo = Math.min(...a), hi = Math.max(...a); return lo === hi ? fmt(lo) : `${fmt(lo)}–${fmt(hi)}`; };
    function renderFiyat() {
        const el = $('dg-tab-fiyat'); if (!el) return;
        const o = st.opts, start = st.months[0];
        if (!st.raw.priceListOk) {
            el.innerHTML = `<div class="dg-empty is-error">Fiyat tablosu okunamadı. Supabase'de <b>20261212160000_karlilik_fiyatlari.sql</b> dosyasının çalıştırıldığından emin olun, sonra sayfayı yenileyin.<br><small>${esc(st.raw.priceListErr)}</small></div>`;
            return;
        }
        const rows = scopeRows(false).filter(r => !r.gizli);
        const fabs = new Map();
        rows.forEach(r => { if (!fabs.has(r.musteri_id)) fabs.set(r.musteri_id, { id: r.musteri_id, ad: r.fabrika, rows: [] }); fabs.get(r.musteri_id).rows.push(r); });
        const hp = st.raw.prices;
        let grand = 0;
        const card = f => {
            const legacy = fabPriceAt(f.id, start);
            const present = core.KALEMLER.filter(k => f.rows.some(r => (r[k + '_top'] || 0) > 0) || listPriceAt(f.id, start, k));
            const keys = st.fpShowAll && st.fpShowAll.has(f.id) ? core.KALEMLER : (present.length ? present : ['tek', 'vardiya']);
            const hidden = core.KALEMLER.filter(k => !keys.includes(k));
            const ozel = new Set(), hkUsed = [], none = [];
            let total = 0;
            const lines = keys.map(k => {
                const p = listPriceAt(f.id, start, k);
                const fab = p ? pnum(p.fabrika_fiyat) : null, tas = p ? pnum(p.taseron_fiyat) : null;
                const leg = legacy && legacy.yontem === 'fabrika' && (k === 'tek' || k === 'vardiya') ? pnum(legacy[k + '_fiyat']) : null;
                const qRows = f.rows.filter(r => (r[k + '_top'] || 0) > 0);
                const qty = qRows.reduce((t, r) => t + r[k + '_top'], 0);
                const tutar = qRows.reduce((t, r) => t + (r[k + '_tutar'] || 0), 0); total += tutar;
                qRows.forEach(r => { const src = r.fiyat_src && r.fiyat_src[k]; if (src === 'ozel') ozel.add(r.arac_id); });
                if (qRows.some(r => r.fiyat_src && r.fiyat_src[k] === 'hakedis')) hkUsed.push(k);
                if (qRows.some(r => r[k + '_fiyat'] == null)) none.push(k);
                const hk = f.rows.filter(r => r.owner === 'taseron').map(r => { const h = hp && hp.get ? hp.get(r.key) : null; return h ? pnum(h[k + '_fiyat']) : null; }).filter(v => v);
                const fabEff = fab != null ? fab : leg;
                const tasEff = tas != null ? tas : avg(hk);
                const kom = fabEff != null && tasEff != null ? fabEff - tasEff : null;
                const fabPh = leg != null ? fmt(leg) : '';
                const fabTitle = leg != null ? `Boş: eski fabrika fiyatı ${fmt(leg)} kullanılıyor` : 'Boş: hakedişteki araç fiyatı kullanılır';
                return `<tr>
  <th>${KAL_LABEL[k]}</th>
  <td><input type="number" step="0.01" min="0" class="dg-num" data-dg-fp="fabrika_fiyat" data-fab="${esc(f.id)}" data-kalem="${k}" value="${fab == null ? '' : fab}" placeholder="${esc(fabPh)}" title="${esc(fabTitle)}"></td>
  <td><input type="number" step="0.01" min="0" class="dg-num" data-dg-fp="taseron_fiyat" data-fab="${esc(f.id)}" data-kalem="${k}" value="${tas == null ? '' : tas}" placeholder="${esc(rng(hk))}" title="${hk.length ? 'Boş: hakedişteki araç fiyatı kullanılır (' + esc(rng(hk)) + ')' : 'Taşeron fiyatı'}"></td>
  <td class="kr-kom">${kom == null ? '<span class="dg-z">–</span>' : `<b class="${kom < 0 ? 'kr-neg' : 'kr-pos'}">${kom < 0 ? '−' + money(-kom) : money(kom)}</b>`}</td>
  <td class="dg-fp-amt">${qty ? `<b>${fmt(qty)}</b><small>${tutar ? money(tutar) : '–'}</small>` : '<span class="dg-z">–</span>'}</td>
</tr>`;
            }).join('');
            grand += total;
            const later = st.months.slice(1).filter(m => keys.some(k => { const q = listPriceAt(f.id, m, k); return q && q.gecerli_donem === m; }));
            const notes = [
                none.length ? `<p class="kr-warn">Fiyat yok: <b>${none.map(k => KAL_LABEL[k]).join(', ')}</b> — bu adetler faturaya 0 ₺ olarak girer.</p>` : '',
                hkUsed.filter(k => !none.includes(k)).length ? `<p class="kr-warn">Fabrika fiyatı girilmemiş: <b>${hkUsed.filter(k => !none.includes(k)).map(k => KAL_LABEL[k]).join(', ')}</b> — şimdilik taşerona ödenen hakediş fiyatı kullanılıyor.</p>` : '',
                later.length ? `<p class="dg-fp-warn">${later.map(m => monthLabel(m)).join(', ')} için ayrıca fiyat kaydı var.</p>` : ''
            ].join('');
            return `<article class="kr-card kr-price">
  <header><div><h4>${esc(f.ad)}</h4></div><div class="kr-net"><small>Dönem tutarı</small><b>${money(total)}</b></div></header>
  <table class="kr-ptable dg-fp-ptable"><thead><tr><th>Kalem</th><th>Fabrika fiyatı<small>satış</small></th><th>Taşeron fiyatı<small>ödeme</small></th><th>Komisyon<small>birim başı</small></th><th>Adet<small>tutar</small></th></tr></thead><tbody>${lines}</tbody></table>
  ${notes}
  <div class="dg-fp-foot">${hidden.length ? `<button type="button" class="dg-link" data-dg-fp-more="${esc(f.id)}">+ ${hidden.map(k => KAL_LABEL[k]).join(', ')} ekle</button>` : '<span></span>'}
    <button type="button" class="dg-link" data-dg-fp-goto="${esc(f.id)}">${ozel.size ? `${ozel.size} araçta araca özel fiyat var · düzenle →` : 'Araca özel fiyat ver →'}</button></div>
</article>`;
        };
        const list = Array.from(fabs.values()).sort((a, b) => trCmp(a.ad, b.ad));
        el.innerHTML = `
<div class="dg-fp-head">
  <div>
    <p class="dg-fp-lead"><b>Fiyatlar tek yerden:</b> fabrika fiyatı faturaya, tutar sütunlarına ve kârlılık gelirine; taşeron fiyatı kârlılıkta taşerona ödenen tutara gider.</p>
    <p class="dg-muted">Girdiğin fiyat <b>${esc(monthLabel(start))}</b> ayından itibaren geçerli olur. Araca özel fiyat, fabrika fiyatının önüne geçer. Boş taşeron fiyatında hakedişteki araç fiyatı kullanılır. Hakediş ve cari kayıtları değişmez.</p>
  </div>
  <label class="dg-switch"><input type="checkbox" data-dg-opt="showPrices" ${o.showPrices ? 'checked' : ''}><span></span>Tutarları diğer tablolarda ve raporda göster</label>
</div>
<div class="kr-grid dg-fp-grid">${list.map(card).join('') || '<div class="dg-empty">Bu filtrelerde fabrika yok</div>'}</div>
${list.length > 1 ? `<p class="dg-fp-total">Toplam fatura tutarı (KDV hariç): <b>${money(grand)}</b></p>` : ''}`;
    }
    async function saveListPrice(musteriId, kalem, field, value) {
        const start = st.months[0];
        const cur = listPriceAt(musteriId, start, kalem) || {};
        const rec = { musteri_id: musteriId, gecerli_donem: start, kalem,
            fabrika_fiyat: cur.fabrika_fiyat == null ? null : cur.fabrika_fiyat, taseron_fiyat: cur.taseron_fiyat == null ? null : cur.taseron_fiyat, updated_at: new Date().toISOString() };
        rec[field] = value;
        const { data, error } = await sb().from('karlilik_fiyatlari').upsert([rec], { onConflict: 'musteri_id,gecerli_donem,kalem' }).select();
        if (error) { notify('Fiyat kaydedilemedi: ' + error.message, true); return; }
        const saved = (data && data[0]) || rec;
        st.raw.priceList = st.raw.priceList.filter(p => !(p.musteri_id === musteriId && p.kalem === kalem && p.gecerli_donem === start)).concat([saved]);
        st.savedAt = new Date();
        recompute();
        notify('Fiyat kaydedildi');
    }
    function bulkBar() {
        return `<div class="dg-bulk">
  <strong>${st.selected.size} satır seçili</strong>
  <span class="dg-bulk-group">Ek <input type="number" id="dg-bulk-tek-ek" placeholder="Tek ±"><input type="number" id="dg-bulk-vardiya-ek" placeholder="Vardiya ±"><button type="button" data-dg-act="bulk-ek-set">Yaz</button><button type="button" data-dg-act="bulk-ek-add">Üstüne ekle</button></span>
  ${st.opts.showPrices ? '<span class="dg-bulk-group">Fiyat <input type="number" step="0.01" id="dg-bulk-tek-fiyat" placeholder="Tek ₺"><input type="number" step="0.01" id="dg-bulk-vardiya-fiyat" placeholder="Vardiya ₺"><button type="button" data-dg-act="bulk-price">Uygula</button><button type="button" data-dg-act="bulk-price-clear">Kaldır</button></span>' : ''}
  <span class="dg-bulk-group"><button type="button" data-dg-act="bulk-exclude">Hesaptan çıkar</button><button type="button" data-dg-act="bulk-include">Hesaba kat</button><button type="button" class="is-danger" data-dg-act="bulk-reset">Düzeltmeleri sil</button><button type="button" data-dg-act="bulk-clear">Seçimi bırak</button></span>
</div>`;
    }
    function openAdd() {
        const box = $('dg-add-box'); if (!box) return;
        if (box.innerHTML) { box.innerHTML = ''; return; }
        box.innerHTML = `<div class="dg-add">
  <input type="month" id="dg-add-donem" value="${esc(st.months[st.months.length - 1] || '')}" aria-label="Ay">
  <select id="dg-add-fabrika" aria-label="Fabrika">${Object.values(st.raw.customers).sort((a, b) => trCmp(a.ad, b.ad)).map(m => `<option value="${esc(m.id)}">${esc(m.ad)}</option>`).join('')}</select>
  <input type="text" id="dg-add-plaka" list="dg-plaka-list" placeholder="Plaka" aria-label="Plaka">
  <datalist id="dg-plaka-list">${st.raw.allVehicles.map(v => `<option value="${esc(v.plaka)}"></option>`).join('')}</datalist>
  <input type="number" id="dg-add-tek" placeholder="Tek ±" aria-label="Tek"><input type="number" id="dg-add-vardiya" placeholder="Vardiya ±" aria-label="Vardiya">
  <button type="button" class="dg-btn is-primary" data-dg-act="add">Ekle</button>
</div>`;
        const pl = $('dg-add-plaka'); if (pl) pl.focus();
    }

    // ---- Plaka çekmecesi ----
    function renderPicker() {
        const list = $('dg-picker-list'); if (!list) return;
        const plates = pickerPlates();
        const shown = plates.filter(pickerMatches);
        const isOn = id => !st.plates || st.plates.has(id);
        const cnt = $('dg-picker-count'); if (cnt) cnt.textContent = `${plates.filter(p => isOn(p.id)).length} / ${plates.length} seçili`;
        if (!plates.length) { list.innerHTML = '<p class="dg-none">Bu dönemde plaka yok</p>'; return; }
        list.innerHTML = core.OWNER_ORDER.map(ow => {
            const items = shown.filter(p => p.owner === ow);
            if (!items.length) return '';
            const on = items.filter(p => isOn(p.id)).length;
            return `<div class="dg-pick-group">
  <label class="dg-pick-ghead"><input type="checkbox" data-dg-pick-owner="${ow}" ${on === items.length ? 'checked' : ''} ${on && on < items.length ? 'data-indeterminate="1"' : ''}> ${L[ow]} <span>${on} / ${items.length}</span></label>
  ${items.map(p => `<label class="dg-pick-item ${isOn(p.id) ? '' : 'is-off'}">
    <input type="checkbox" data-dg-pick-id="${esc(p.id)}" ${isOn(p.id) ? 'checked' : ''}>
    <span class="dg-pick-plate">${esc(p.plaka)}<small>${esc(Array.from(p.fabrikalar).join(', '))}</small></span>
    <span class="dg-pick-meta">${fmt(p.tek)} tek<br>${fmt(p.vardiya)} vardiya</span>
  </label>`).join('')}
</div>`;
        }).join('') || '<p class="dg-none">Aramaya uyan plaka yok</p>';
        list.querySelectorAll('[data-indeterminate]').forEach(cb => { cb.indeterminate = true; });
    }
    function openDrawer(on) {
        const d = $('dg-drawer'); if (!d) return;
        d.hidden = !on;
        if (on) { renderPicker(); const s = $('dagitim-picker-search'); if (s) s.focus(); }
    }
    function togglePlate(ids, on) {
        if (!st.plates) st.plates = new Set(pickerPlates().map(p => p.id));
        ids.forEach(id => (on ? st.plates.add(id) : st.plates.delete(id)));
        if (pickerPlates().every(p => st.plates.has(p.id))) st.plates = null;
        savePlates(); render();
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
        st.savedAt = new Date();
        recompute();
        return true;
    }
    const selectedRows = () => st.rows.filter(r => st.selected.has(r.key));
    async function bulk(patch, label) {
        const rows = selectedRows(); if (!rows.length) return;
        if (await upsert(rows.map(r => recFor(r, patch)))) notify(`${rows.length} satır güncellendi${label ? ' (' + label + ')' : ''}`);
    }
    async function bulkReset() {
        const ids = selectedRows().map(r => st.raw.settings.get(r.key)).filter(Boolean).map(s => s.id);
        if (!ids.length) { notify('Seçili satırlarda burada yapılmış düzeltme yok.'); return; }
        if (!win.confirm(`${ids.length} satırdaki ek, fiyat, not ve hariç ayarı silinsin mi? (Hakediş ve puantaj etkilenmez)`)) return;
        const { error } = await sb().from('dagitim_analizi_ayarlari').delete().in('id', ids);
        if (error) { notify('Silinemedi: ' + error.message, true); return; }
        const idSet = new Set(ids);
        Array.from(st.raw.settings.entries()).forEach(([k, s]) => { if (idSet.has(s.id)) st.raw.settings.delete(k); });
        recompute(); notify(`${ids.length} satırın düzeltmesi silindi`);
    }
    async function addManual() {
        const plaka = ($('dg-add-plaka').value || '').trim();
        const veh = st.raw.allVehicles.find(v => normQ(v.plaka) === normQ(plaka));
        const musteriId = $('dg-add-fabrika').value, donem = $('dg-add-donem').value;
        if (!veh || !musteriId || !donem) { notify('Ay, fabrika ve sistemde kayıtlı bir plaka seçin.', true); return; }
        const tek = core.int($('dg-add-tek').value), vardiya = core.int($('dg-add-vardiya').value);
        if (!tek && !vardiya) { notify('Tek veya vardiya adedi girin.', true); return; }
        const bolge = /D[İI]KKAN/i.test((st.raw.customers[musteriId] || {}).ad || '') ? 'İzmir' : 'Manisa';
        const fake = { key: core.keyOf(donem, musteriId, veh.id, bolge), donem, musteri_id: musteriId, arac_id: veh.id, bolge };
        if (await upsert([recFor(fake, cur => ({ tek_ek: core.int(cur.tek_ek) + tek, vardiya_ek: core.int(cur.vardiya_ek) + vardiya, gizli: false }))])) {
            if (st.plates) { st.plates.add(veh.id); savePlates(); }
            const box = $('dg-add-box'); if (box) box.innerHTML = '';
            notify(donem < st.months[0] || donem > st.months[st.months.length - 1] ? 'Eklendi; seçili dönemin dışında olduğu için listede görünmüyor.' : `${veh.plaka} eklendi`);
            render();
        }
    }
    const currentGroup = () => st.raw.groups.find(g => String(g.id) === (($('dagitim-grup') || {}).value || ''));
    const selectionIds = () => (st.plates ? Array.from(st.plates) : pickerPlates().map(p => p.id));
    async function groupSave() {
        const ids = selectionIds();
        if (!ids.length) { notify('Seçili plaka yok.', true); return; }
        const ad = (win.prompt(`Seçili ${ids.length} plaka için grup adı:`) || '').trim();
        if (!ad) return;
        const { data, error } = await sb().from('dagitim_analizi_gruplari').insert([{ ad, arac_idler: ids }]).select().single();
        if (error) { notify('Grup kaydedilemedi: ' + error.message, true); return; }
        st.raw.groups.push(data); st.raw.groups.sort((a, b) => trCmp(a.ad, b.ad));
        fillSelects(); $('dagitim-grup').value = String(data.id); render(); notify(`"${ad}" grubu kaydedildi`);
    }
    async function groupUpdate() {
        const g = currentGroup(); if (!g) { notify('Önce güncellenecek grubu seçin.', true); return; }
        const ids = selectionIds();
        if (!win.confirm(`"${g.ad}" grubu şu anki seçimle (${ids.length} plaka) güncellensin mi?`)) return;
        const { error } = await sb().from('dagitim_analizi_gruplari').update({ arac_idler: ids }).eq('id', g.id);
        if (error) { notify('Güncellenemedi: ' + error.message, true); return; }
        g.arac_idler = ids; fillSelects(); $('dagitim-grup').value = String(g.id); notify('Grup güncellendi');
    }
    async function groupDelete() {
        const g = currentGroup(); if (!g) { notify('Önce silinecek grubu seçin.', true); return; }
        if (!win.confirm(`"${g.ad}" grubu silinsin mi? (Plakalar etkilenmez)`)) return;
        const { error } = await sb().from('dagitim_analizi_gruplari').delete().eq('id', g.id);
        if (error) { notify('Silinemedi: ' + error.message, true); return; }
        st.raw.groups = st.raw.groups.filter(x => x !== g); fillSelects(); render();
    }

    // ================= RAPOR HAZIRLAMA =================
    function filterSummary() {
        const parts = [];
        const fabSel = $('dagitim-fabrika');
        if (fabSel && fabSel.value) parts.push(fabSel.options[fabSel.selectedIndex].text);
        if (st.opts.owner) parts.push(L[st.opts.owner] + ' araçlar');
        if (st.plates) { const g = currentGroup(); parts.push(g ? 'Grup: ' + g.ad : `${pickerPlates().filter(p => st.plates.has(p.id)).length} seçili plaka`); }
        return parts.join(' · ') || 'Tüm fabrikalar ve araçlar';
    }
    function reportOpts() { return Object.assign({}, REPORT_DEFAULTS, readLS(LS_REPORT, {})); }
    // Rapor verisi: önizleme, yazdırma, PDF ve Excel aynı yapıyı kullanır
    // Rapora girebilecek fabrikalar (ekrandaki filtreye göre) ve rapordan çıkarılanlar
    function reportFabs() {
        const map = new Map();
        scopeRows(false).forEach(r => {
            if (!map.has(r.musteri_id)) map.set(r.musteri_id, { id: r.musteri_id, ad: r.fabrika, tek: 0, vardiya: 0 });
            if (!r.gizli) { const x = map.get(r.musteri_id); x.tek += r.tek_top; x.vardiya += r.vardiya_top; }
        });
        return Array.from(map.values()).sort((a, b) => trCmp(a.ad, b.ad));
    }
    function reportScope() {
        const fabs = reportFabs(), on = fabs.filter(x => !st.rpOff.has(x.id));
        const fabSel = $('dagitim-fabrika');
        const allFabs = !(fabSel && fabSel.value) && on.length === fabs.length;
        let fab = allFabs ? 'Tüm fabrikalar' : (on.length ? on.map(x => x.ad).join(', ') : 'Fabrika seçilmedi');
        if (!allFabs && on.length > 8) fab = `${on.length} fabrika: ` + on.map(x => x.ad).join(', ');
        const extra = [];
        if (st.opts.owner) extra.push(L[st.opts.owner] + ' araçlar');
        if (st.plates) { const g = currentGroup(); extra.push(g ? 'Grup: ' + g.ad : `${pickerPlates().filter(p => st.plates.has(p.id)).length} seçili plaka`); }
        return { fab, araclar: extra.join(' · '), count: on.length, total: fabs.length };
    }
    function reportModel(p) {
        const rows = scopeRows(false).filter(r => !st.rpOff.has(r.musteri_id));
        const t = core.totals(rows);
        const present = ownersIn(rows);
        const owners = present.filter(ow => ow === 'diger' || p[ow]);
        const metrics = [['tek', 'Tek'], ['vardiya', 'Vardiya'], ['toplam', 'Toplam'], ['tutar', 'Tutar']].filter(([k]) => p[k]);
        if (!metrics.length) metrics.push(['tek', 'Tek'], ['vardiya', 'Vardiya']);
        const sortLines = lines => lines.sort((a, b) => (p.sort === 'total' ? (b.top.tek + b.top.vardiya) - (a.top.tek + a.top.vardiya) : 0) || trCmp(a.fabrika, b.fabrika));
        const grandOf = rs => core.fabrikaBreakdown(rs.map(r => Object.assign({}, r, { musteri_id: '*' })), true)[0];
        const sections = (p.splitMonths && st.months.length > 1 ? st.months.map(m => ({ title: monthLabel(m), rows: rows.filter(r => r.donem === m) })) : [{ title: '', rows }])
            .map(sec => ({ title: sec.title, lines: sortLines(core.fabrikaBreakdown(sec.rows, true)), grand: grandOf(sec.rows) })).filter(sec => sec.lines.length);
        const fps = Array.from(core.fabrikaPlates(rows).entries()).map(([id, f]) => {
            const all = [].concat(...owners.map(ow => f.owners[ow]));
            return Object.assign({ id, total: sumPlates(all), count: all.length }, f);
        }).filter(f => f.count);
        fps.sort((a, b) => (p.sort === 'total' ? (b.total.tek + b.total.vardiya) - (a.total.tek + a.total.vardiya) : 0) || trCmp(a.fabrika, b.fabrika));
        const pivot = st.months.length > 1 ? core.pivotBy(rows, st.months, 'fabrika') : null;
        const val = (c, k) => k === 'toplam' ? c.tek + c.vardiya : c[k];
        // Ek kalemler (varsa): fabrika başına toplamlar
        const exk = extrasKeys(rows);
        let extras = null;
        if (exk.length) {
            const by = new Map();
            rows.forEach(r => { if (r.gizli) return; if (!by.has(r.musteri_id)) by.set(r.musteri_id, { fabrika: r.fabrika, v: {} }); const x = by.get(r.musteri_id).v; exk.forEach(k => { x[k] = (x[k] || 0) + (r[k + '_top'] || 0); }); });
            const lines = Array.from(by.values()).filter(x => exk.some(k => x.v[k] > 0)).sort((a, b) => trCmp(a.fabrika, b.fabrika));
            const grand = {}; exk.forEach(k => { grand[k] = lines.reduce((a, x) => a + (x.v[k] || 0), 0); });
            extras = { keys: exk, lines, grand };
        }
        return { p, rows, t, owners, metrics, sections, plates: fps, pivot, val, extras };
    }
    function fmtMetric(k, v) { return k === 'tutar' ? Number(v || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₺' : (v ? Number(v).toLocaleString('tr-TR') : '–'); }

    function reportHtml(p, forPreview) {
        const m = reportModel(p);
        const B = win.CompanyBranding;
        const v = (k, x) => fmtMetric(k, x);
        const mCols = m.metrics.length;
        const fabTable = sec => {
            const blocks = m.owners.map(ow => ({ label: L[ow], get: g => g.own[ow] })).concat(p.ownerTotal ? [{ label: 'Toplam', get: g => g.top, tot: true }] : []);
            const row = (name, g, cls) => `<tr class="${cls || ''}"><td class="l">${esc(name)}</td>${blocks.map(b => m.metrics.map(([k], i) => `<td class="${i === 0 ? 'grp' : ''} ${b.tot ? 'tot' : ''}">${v(k, m.val(b.get(g), k))}</td>`).join('')).join('')}</tr>`;
            return `${sec.title ? `<h3>${esc(sec.title)}</h3>` : ''}
<table class="sum"><thead>
  <tr><th rowspan="2" class="l">Fabrika</th>${blocks.map(b => `<th colspan="${mCols}" class="grp c ${b.tot ? 'tot' : ''}">${b.label}</th>`).join('')}</tr>
  <tr>${blocks.map(b => m.metrics.map(([, lbl], i) => `<th class="${i === 0 ? 'grp' : ''} ${b.tot ? 'tot' : ''}">${lbl}</th>`).join('')).join('')}</tr>
</thead><tbody>${sec.lines.map(g => row(g.fabrika, g)).join('')}</tbody>
<tfoot>${sec.grand ? row('Genel toplam', sec.grand) : ''}</tfoot></table>`;
        };
        const monthly = () => {
            if (!m.pivot) return '';
            const cell = c => c ? `${v('tek', c.tek)} / ${v('vardiya', c.vardiya)}` : '–';
            return `<h2>Ay ay dağılım <small>(tek / vardiya)</small></h2>
<table class="sum"><thead><tr><th class="l">Fabrika</th>${st.months.map(mo => `<th>${esc(monthShort(mo))}</th>`).join('')}<th class="grp tot">Toplam</th></tr></thead>
<tbody>${m.pivot.lines.map(l => `<tr><td class="l">${esc(l.label)}</td>${st.months.map(mo => `<td>${cell(l.cells[mo])}</td>`).join('')}<td class="grp tot">${cell(l.total)}</td></tr>`).join('')}</tbody>
<tfoot><tr><td class="l">Toplam</td>${st.months.map(mo => `<td>${cell(m.pivot.colTotals[mo])}</td>`).join('')}<td class="grp tot">${cell(m.pivot.grand)}</td></tr></tfoot></table>`;
        };
        const plateMetrics = m.metrics.filter(([k]) => k !== 'toplam');
        const plateList = (list, ow) => {
            const s = sumPlates(list);
            return `<div class="col"><div class="colhead own-${ow}">${L[ow]} <span>${list.length} araç</span></div>
${list.length ? `<table class="pl"><thead><tr><th class="l">Plaka</th>${plateMetrics.map(([, lbl]) => `<th>${lbl}</th>`).join('')}</tr></thead>
<tbody>${list.map(x => `<tr><td class="l"><b>${esc(x.plaka)}</b>${x.sahip && ow !== 'ozmal' ? `<span class="firm">${esc(x.sahip)}</span>` : ''}</td>${plateMetrics.map(([k]) => `<td>${v(k, x[k])}</td>`).join('')}</tr>`).join('')}</tbody>
<tfoot><tr><td class="l">Toplam</td>${plateMetrics.map(([k]) => `<td>${v(k, s[k])}</td>`).join('')}</tr></tfoot></table>` : '<p class="none">Araç yok</p>'}</div>`;
        };
        const fabBlocks = m.plates.map((f, i) => `<section class="fab ${p.pageBreak && i > 0 ? 'brk' : ''}">
  <div class="fabhead"><h3>${esc(f.fabrika)}</h3><div class="fabtot">${plateMetrics.map(([k, lbl]) => `<span><small>Toplam ${lbl.toLocaleLowerCase('tr')}</small><b>${v(k, f.total[k])}</b></span>`).join('')}</div></div>
  <div class="cols">${m.owners.map(ow => plateList(f.owners[ow], ow)).join('')}</div>
</section>`).join('');
        const fs = p.size === 'small' ? 10 : p.size === 'large' ? 13 : 11.5;
        const pageW = p.orient === 'landscape' ? '297mm' : '210mm';
        const kdvOn = m.metrics.some(([k]) => k === 'tutar');
        const css = `
@page{size:A4 ${p.orient};margin:11mm}
*{box-sizing:border-box}
html,body{margin:0;background:#fff}
body{font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#0f172a;font-size:${fs}px;line-height:1.4;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding-bottom:12px;margin-bottom:14px;border-bottom:3px solid #0f172a}
.top h1{font-size:1.75em;line-height:1.15;margin:0;font-weight:800;letter-spacing:-.01em}
.brand{font-weight:800;color:#ff6b4a;font-size:1.15em;white-space:nowrap}
.meta{display:flex;flex-wrap:wrap;gap:6px 22px;margin-top:6px;color:#334155}
.meta b{color:#0f172a;font-weight:700}
.meta i{font-style:normal;color:#64748b;margin-right:4px}
h2{display:flex;align-items:baseline;gap:8px;font-size:1.12em;font-weight:800;margin:1.5em 0 .55em}
h2 .n{display:inline-flex;align-items:center;justify-content:center;width:1.5em;height:1.5em;border-radius:50%;background:#0f172a;color:#fff;font-size:.8em}
h2 small{font-weight:400;color:#64748b;font-size:.8em}
h3{font-size:1em;font-weight:800;margin:1em 0 .4em}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));grid-auto-flow:column;gap:10px;margin:4px 0}
.kpi{background:#f1f5f9;border-radius:10px;padding:10px 12px}
.kpi small{display:block;color:#475569;font-size:.85em;font-weight:600}
.kpi b{display:block;font-size:1.8em;line-height:1.15;font-weight:800;letter-spacing:-.01em}
.kpi span{display:block;color:#475569;font-size:.85em}
table{width:100%;border-collapse:separate;border-spacing:0;font-variant-numeric:tabular-nums}
th,td{padding:.45em .65em;border-bottom:1px solid #e2e8f0;text-align:right;white-space:nowrap}
thead th{background:#f1f5f9;color:#475569;font-size:.85em;font-weight:700;border-bottom:none}
thead tr:first-child th:first-child{border-top-left-radius:8px}
thead tr:first-child th:last-child{border-top-right-radius:8px}
thead tr+tr th{background:#f8fafc}
.l{text-align:left}.c{text-align:center}
.grp{border-left:1px solid #e2e8f0}
thead th.grp{border-left:2px solid #fff}
td.tot{font-weight:800}
th.tot{background:#e2e8f0;color:#0f172a}
tbody td.l{font-weight:600}
tfoot{display:table-row-group}thead{display:table-header-group}
tfoot td{font-weight:800;background:#0f172a;color:#fff;border:none}
tfoot td.grp{border-left:1px solid #334155}
tfoot td:first-child{border-bottom-left-radius:8px}
tfoot td:last-child{border-bottom-right-radius:8px}
tr{break-inside:avoid}
.fab{margin-top:1.1em;break-inside:avoid-page}
.fab.brk{break-before:page}
.fabhead{display:flex;justify-content:space-between;align-items:center;gap:12px;background:#0f172a;color:#fff;border-radius:10px;padding:8px 8px 8px 14px;margin-bottom:8px;break-after:avoid}
.fabhead h3{margin:0;font-size:1.2em;color:#fff}
.fabtot{display:flex;gap:6px}
.fabtot span{display:flex;align-items:baseline;gap:7px;background:#fff;color:#0f172a;border-radius:7px;padding:4px 11px}
.fabtot small{font-size:.8em;color:#64748b;font-weight:600}
.fabtot b{font-size:1.2em;font-weight:800}
.cols{display:flex;gap:12px;align-items:flex-start}
.col{flex:1;min-width:0;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden}
.colhead{font-weight:800;padding:6px 10px;border-left:4px solid #94a3b8;display:flex;justify-content:space-between}
.colhead.own-taseron{border-left-color:#8b5cf6}.colhead.own-ozmal{border-left-color:#10b981}
.colhead span{font-weight:500;color:#64748b}
.pl thead th{border-radius:0!important}
.pl th,.pl td{padding:.32em .6em}
.pl tbody tr:last-child td{border-bottom:none}
.pl tfoot td{background:#f1f5f9;color:#0f172a;border-radius:0!important;border-top:1px solid #e2e8f0}
.firm{display:block;font-size:.8em;color:#64748b;font-weight:400}
.none{color:#94a3b8;font-style:italic;margin:6px 10px}
.note{margin-top:1.2em;padding:10px 12px;background:#f8fafc;border-left:3px solid #ff6b4a;border-radius:6px;white-space:pre-wrap}
.foot{margin-top:1.4em;color:#94a3b8;font-size:.8em;display:flex;justify-content:space-between}
@media screen{html{background:#e2e8f0}body{background:#e2e8f0;padding:20px 0}.sheet{width:${pageW};min-height:${p.orient === 'landscape' ? '210mm' : '297mm'};margin:0 auto;background:#fff;padding:12mm;border-radius:6px;box-shadow:0 10px 30px rgba(15,23,42,.15)}}
`;
        const sc = reportScope();
        const co = B && B.currentCompany;
        const header = `<div class="top"><div><h1>${esc(p.title || REPORT_DEFAULTS.title)}</h1>
<div class="meta"><span><i>Dönem</i><b>${esc(periodText())}</b></span><span><i>Fabrikalar</i><b>${esc(sc.fab)}</b></span>${sc.araclar ? `<span><i>Araçlar</i><b>${esc(sc.araclar)}</b></span>` : ''}</div></div>
${co ? `<div class="brand">${esc(co.shortName || co.name || '')}</div>` : ''}</div>`;
        const sumOwner = k => m.owners.filter(ow => ow !== 'diger').map(ow => `${L[ow]} ${v(k, m.t.owner[ow][k])}`).join(' · ');
        const kpis = `<div class="kpis">
  <div class="kpi"><small>Toplam tek</small><b>${v('tek', m.t.tek)}</b><span>${sumOwner('tek')}</span></div>
  <div class="kpi"><small>Toplam vardiya</small><b>${v('vardiya', m.t.vardiya)}</b><span>${sumOwner('vardiya')}</span></div>
  <div class="kpi"><small>Tek + vardiya</small><b>${v('tek', m.t.tek + m.t.vardiya)}</b><span>${m.t.fabrika.size} fabrika · ${m.t.plaka.size} araç</span></div>
  ${kdvOn ? `<div class="kpi"><small>Tutar</small><b>${v('tutar', m.t.tutar)}</b><span>KDV dahil ${v('tutar', m.t.tutar * (1 + (Number(st.opts.kdv) || 0) / 100))}</span></div>` : ''}
</div>`;
        let n = 0; const num = () => `<span class="n">${++n}</span>`;
        const body = `${header}
${p.kpis ? kpis : ''}
${!m.rows.length ? '<p class="none">Rapora dahil fabrika yok.</p>' : ''}
${p.fabTable ? `<h2>${num()}Fabrika dağılımı</h2>${m.sections.map(fabTable).join('') || '<p class="none">Kayıt yok</p>'}` : ''}
${p.monthly && m.pivot ? monthly().replace('<h2>', `<h2>${num()}`) : ''}
${p.fabTable && m.extras ? `<h2>${num()}Ek kalemler</h2><table class="sum"><thead><tr><th class="l">Fabrika</th>${m.extras.keys.map(k => `<th>${EXL[k]}</th>`).join('')}</tr></thead><tbody>${m.extras.lines.map(x => `<tr><td class="l">${esc(x.fabrika)}</td>${m.extras.keys.map(k => `<td>${v('tek', x.v[k])}</td>`).join('')}</tr>`).join('')}</tbody><tfoot><tr><td class="l">Toplam</td>${m.extras.keys.map(k => `<td>${v('tek', m.extras.grand[k])}</td>`).join('')}</tr></tfoot></table>` : ''}
${p.plates && m.plates.length ? `<h2 ${p.pageBreak ? 'style="break-before:page"' : ''}>${num()}Fabrika bazında araçlar</h2>${fabBlocks}` : ''}
${p.note ? `<div class="note">${esc(p.note)}</div>` : ''}
<div class="foot"><span>Hazırlanma: ${esc(new Date().toLocaleString('tr-TR'))}</span><span>${co ? esc(co.name || co.shortName || '') : ''}</span></div>`;
        return `<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8"><title>${esc(p.title || 'Rapor')} — ${esc(periodText())}</title>
<style>${css}</style></head><body><div class="sheet">${body}</div></body></html>`;
    }

    function openReport() {
        if (!st.months.length) return;
        const p = reportOpts();
        st.report = p;
        st.rpOff = new Set();
        const old = $('dg-report'); if (old) old.remove();
        const multi = st.months.length > 1;
        const chk = (k, label, extra) => `<label class="dg-check"><input type="checkbox" data-dg-rp="${k}" ${p[k] ? 'checked' : ''}> ${label}${extra ? ` <small>${extra}</small>` : ''}</label>`;
        const seg = (k, opts) => `<div class="dg-seg">${opts.map(([v, l]) => `<button type="button" data-dg-rp-seg="${k}" data-v="${v}" class="${p[k] === v ? 'is-active' : ''}">${l}</button>`).join('')}</div>`;
        doc.body.insertAdjacentHTML('beforeend', `
<div id="dg-report" class="dg-report dagitim-panel" role="dialog" aria-modal="true" aria-label="Rapor hazırla">
  <div class="dg-report-bar">
    <div><h3>Rapor hazırla</h3><span id="dg-rp-sub"></span></div>
    <div class="dg-report-actions">
      <button type="button" class="dg-btn" data-dg-act="rp-excel">Excel indir</button>
      <button type="button" class="dg-btn" data-dg-act="rp-pdf">PDF indir</button>
      <button type="button" class="dg-btn is-primary" data-dg-act="rp-print">Yazdır</button>
      <button type="button" class="dg-x" data-dg-act="rp-close" aria-label="Kapat">×</button>
    </div>
  </div>
  <div class="dg-report-body">
    <form class="dg-report-side" onsubmit="return false">
      <fieldset><legend>Başlık</legend><input type="text" data-dg-rp-text="title" value="${esc(p.title)}"></fieldset>
      <fieldset><legend>Fabrikalar <span id="dg-rp-fab-count"></span></legend>
        <div class="dg-rp-quick"><button type="button" data-dg-rp-fabs="all">Hepsi</button><button type="button" data-dg-rp-fabs="none">Hiçbiri</button></div>
        <div class="dg-rp-fabs" id="dg-rp-fabs"></div>
      </fieldset>
      <fieldset><legend>Raporda neler olsun?</legend>
        ${chk('kpis', 'Özet kutuları')}
        ${chk('fabTable', 'Fabrika dağılım tablosu')}
        ${multi ? chk('monthly', 'Ay ay dağılım tablosu') : ''}
        ${chk('plates', 'Her fabrikanın araç listesi')}
        ${chk('excelDetail', 'Excel’e satır satır detay', '(sadece Excel)')}
      </fieldset>
      <fieldset><legend>Sütunlar</legend>
        ${chk('tek', 'Tek')}${chk('vardiya', 'Vardiya')}${chk('toplam', 'Tek + vardiya')}
        ${chk('tutar', 'Tutar', st.opts.showPrices ? '' : '(önce “Fiyat ve tutar”ı aç)')}
      </fieldset>
      <fieldset><legend>Araç türleri</legend>${chk('taseron', 'Taşeron')}${chk('ozmal', 'Özmal')}${chk('ownerTotal', 'Toplam sütunu')}</fieldset>
      <fieldset><legend>Düzen</legend>
        <label>Sayfa</label>${seg('orient', [['portrait', 'Dikey'], ['landscape', 'Yatay']])}
        <label>Yazı boyutu</label>${seg('size', [['small', 'Küçük'], ['normal', 'Normal'], ['large', 'Büyük']])}
        <label>Fabrika sırası</label>${seg('sort', [['name', 'Ada göre'], ['total', 'Çoktan aza']])}
        ${multi ? chk('splitMonths', 'Fabrika tablosunu her ay için ayrı ver') : ''}
        ${chk('pageBreak', 'Her fabrika yeni sayfada')}
      </fieldset>
      <fieldset><legend>Not (isteğe bağlı)</legend><textarea data-dg-rp-text="note" rows="3" placeholder="Raporun altına eklenecek açıklama">${esc(p.note)}</textarea></fieldset>
      <button type="button" class="dg-link" data-dg-act="rp-reset">Varsayılanlara dön</button>
    </form>
    <div class="dg-report-preview"><iframe id="dg-report-frame" title="Rapor önizleme"></iframe></div>
  </div>
</div>`);
        const r = $('dg-report');
        r.addEventListener('click', onReportClick);
        r.addEventListener('change', onReportChange);
        r.addEventListener('input', e => { if (e.target.dataset.dgRpText) { st.report[e.target.dataset.dgRpText] = e.target.value; saveReport(); schedulePreview(); } });
        doc.body.classList.add('dg-report-open');
        renderReportPreview();
    }
    function saveReport() { writeLS(LS_REPORT, st.report); }
    let previewTimer = null;
    function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(renderReportPreview, 250); }
    function renderReportPreview() {
        const f = $('dg-report-frame'); if (!f || !st.report) return;
        renderReportFabs();
        f.srcdoc = reportHtml(st.report, true);
    }
    function renderReportFabs() {
        const box = $('dg-rp-fabs'); if (!box) return;
        const fabs = reportFabs();
        st.rpOff.forEach(id => { if (!fabs.some(x => x.id === id)) st.rpOff.delete(id); });
        const on = fabs.filter(x => !st.rpOff.has(x.id)).length;
        box.innerHTML = fabs.length ? fabs.map(x => `<label class="dg-rp-fab ${st.rpOff.has(x.id) ? 'is-off' : ''}"><input type="checkbox" data-dg-rp-fab="${esc(x.id)}" ${st.rpOff.has(x.id) ? '' : 'checked'}><span>${esc(x.ad)}</span><small>${fmt(x.tek)} tek · ${fmt(x.vardiya)} vardiya</small></label>`).join('') : '<p class="dg-none">Bu filtrelerde fabrika yok</p>';
        const c = $('dg-rp-fab-count'); if (c) c.textContent = `${on} / ${fabs.length}`;
        const sc = reportScope();
        const sub = $('dg-rp-sub'); if (sub) sub.textContent = `${periodText()} · ${sc.fab}${sc.araclar ? ' · ' + sc.araclar : ''}`;
    }
    function closeReport() { const r = $('dg-report'); if (r) r.remove(); st.report = null; doc.body.classList.remove('dg-report-open'); }
    function onReportClick(e) {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.dgRpFabs) {
            st.rpOff = b.dataset.dgRpFabs === 'none' ? new Set(reportFabs().map(x => x.id)) : new Set();
            return renderReportPreview();
        }
        if (b.dataset.dgRpSeg) {
            st.report[b.dataset.dgRpSeg] = b.dataset.v;
            b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('is-active', x === b));
            saveReport(); renderReportPreview(); return;
        }
        switch (b.dataset.dgAct) {
            case 'rp-close': return closeReport();
            case 'rp-print': case 'rp-pdf': case 'rp-excel':
                if (!reportFabs().some(x => !st.rpOff.has(x.id))) { notify('Rapora en az bir fabrika ekleyin.', true); return undefined; }
                break;
        }
        switch (b.dataset.dgAct) {
            case 'rp-print': return printHtml(reportHtml(st.report));
            case 'rp-pdf': return exportPdf(st.report);
            case 'rp-excel': return exportExcel(st.report);
            case 'rp-reset': writeLS(LS_REPORT, {}); closeReport(); return openReport();
        }
        return undefined;
    }
    function onReportChange(e) {
        const fid = e.target.dataset.dgRpFab;
        if (fid) { e.target.checked ? st.rpOff.delete(fid) : st.rpOff.add(fid); renderReportPreview(); return; }
        const k = e.target.dataset.dgRp;
        if (!k) return;
        st.report[k] = e.target.checked;
        if (k === 'tutar' && e.target.checked && !st.opts.showPrices) { st.opts.showPrices = true; saveOpts(); recompute(); }
        saveReport(); renderReportPreview();
    }
    function printHtml(html) {
        const frame = doc.createElement('iframe');
        frame.setAttribute('aria-hidden', 'true');
        frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
        doc.body.appendChild(frame);
        const fd = frame.contentWindow.document;
        fd.open(); fd.write(html); fd.close();
        const go = () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { notify('Yazdırma açılamadı: ' + e.message, true); } setTimeout(() => frame.remove(), 60000); };
        if (fd.readyState === 'complete') setTimeout(go, 300); else frame.onload = () => setTimeout(go, 300);
    }
    function fileBase() { return `dagitim-raporu-${st.months[0]}_${st.months[st.months.length - 1]}`; }

    // ---- PDF: tek satırlı başlıklar, sabit üst boşluk (başlıklar üst üste binmez) ----
    async function exportPdf(p) {
        if (typeof win.ensureJsPDF === 'function') await win.ensureJsPDF();
        if (!win.jspdf) { notify('PDF kütüphanesi yüklenemedi.', true); return; }
        if (typeof win.loadPDFFont === 'function') await win.loadPDFFont();
        const m = reportModel(p);
        const pdf = new win.jspdf.jsPDF(p.orient === 'landscape' ? 'l' : 'p', 'pt', 'a4');
        const font = typeof win.registerPdfFonts === 'function' ? win.registerPdfFonts(pdf) : false;
        const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
        const TOP = 46, SIDE = 30, BOTTOM = 34;
        const fs = p.size === 'small' ? 7.5 : p.size === 'large' ? 10 : 8.5;
        const v = (k, x) => fmtMetric(k, x).replace(' ₺', '');
        const setF = () => { if (font) pdf.setFont(font, 'normal'); else pdf.setFont('helvetica', 'normal'); };
        const pageHeader = () => {
            setF();
            pdf.setFontSize(13); pdf.setTextColor(17, 24, 39); pdf.text(String(p.title || REPORT_DEFAULTS.title), SIDE, 22);
            pdf.setFontSize(8.5); pdf.setTextColor(90, 98, 110); { const sc = reportScope(); pdf.text(pdf.splitTextToSize(`Dönem: ${periodText()}    Fabrikalar: ${sc.fab}${sc.araclar ? '    Araçlar: ' + sc.araclar : ''}`, W - SIDE * 2 - 60)[0], SIDE, 34); }
            const co = win.CompanyBranding && win.CompanyBranding.currentCompany;
            if (co) { pdf.setFontSize(11); pdf.setTextColor(255, 107, 74); pdf.text(co.shortName || co.name || '', W - SIDE, 22, { align: 'right' }); }
            pdf.setDrawColor(17, 24, 39); pdf.setLineWidth(0.8); pdf.line(SIDE, 39, W - SIDE, 39);
        };
        let y = TOP + 6;
        const ensure = need => { if (y + need > H - BOTTOM) { pdf.addPage(); y = TOP + 6; } };
        const heading = (txt, size) => { ensure(40); setF(); pdf.setFontSize(size || 11); pdf.setTextColor(17, 24, 39); pdf.text(txt, SIDE, y + 8); y += (size || 11) + 8; };
        const base = {
            margin: { top: TOP + 4, left: SIDE, right: SIDE, bottom: BOTTOM }, theme: 'grid',
            styles: { font: font || 'helvetica', fontStyle: 'normal', fontSize: fs, cellPadding: { top: 3, bottom: 3, left: 4, right: 4 }, lineColor: [226, 232, 240], lineWidth: 0.5, textColor: [17, 24, 39], halign: 'right', valign: 'middle', overflow: 'linebreak' },
            headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'normal', halign: 'center', valign: 'middle', fontSize: fs - 0.5 },
            footStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'normal' },
            columnStyles: { 0: { halign: 'left' } },
            didDrawPage: pageHeader,
            showFoot: 'lastPage'
        };
        const table = opts => {
            const own = opts.didParseCell, cs = opts.columnStyles || base.columnStyles;
            const parse = d => { if (d.section === 'foot' && cs[d.column.index] && cs[d.column.index].halign) d.cell.styles.halign = cs[d.column.index].halign; if (own) own(d); };
            pdf.autoTable(Object.assign({}, base, { startY: y }, opts, { didParseCell: parse })); y = pdf.lastAutoTable.finalY + 14;
        };
        pageHeader();
        if (p.kpis) {
            const parts = [`Toplam tek: ${v('tek', m.t.tek)}`, `Toplam vardiya: ${v('vardiya', m.t.vardiya)}`, `Tek + vardiya: ${v('tek', m.t.tek + m.t.vardiya)}`, `${m.t.fabrika.size} fabrika · ${m.t.plaka.size} araç`];
            if (m.metrics.some(([k]) => k === 'tutar')) parts.push(`Tutar: ${v('tutar', m.t.tutar)} TL`);
            table({ body: [parts], styles: Object.assign({}, base.styles, { halign: 'center', fontSize: fs + 1, fillColor: [249, 250, 251] }), columnStyles: {} });
            const own = m.owners.filter(ow => ow !== 'diger').map(ow => `${L[ow]}: ${v('tek', m.t.owner[ow].tek)} tek / ${v('vardiya', m.t.owner[ow].vardiya)} vardiya`).join('     ');
            y -= 8; setF(); pdf.setFontSize(fs); pdf.setTextColor(75, 85, 99); pdf.text(own, SIDE, y + 4); y += 16;
        }
        if (p.fabTable) {
            const blocks = m.owners.map(ow => ({ label: L[ow], get: g => g.own[ow] })).concat(p.ownerTotal ? [{ label: 'Toplam', get: g => g.top }] : []);
            const head = [['Fabrika'].concat(...blocks.map(b => m.metrics.map(([, lbl]) => `${b.label}\n${lbl}`)))];
            const line = (name, g) => [name].concat(...blocks.map(b => m.metrics.map(([k]) => v(k, m.val(b.get(g), k)))));
            heading('Fabrika dağılımı');
            m.sections.forEach(sec => {
                if (sec.title) heading(sec.title, 10);
                const totalStart = 1 + (blocks.length - (p.ownerTotal ? 1 : 0)) * m.metrics.length;
                table({ head, body: sec.lines.map(g => line(g.fabrika, g)), foot: sec.grand ? [line('Genel toplam', sec.grand)] : undefined,
                    didParseCell: d => { if (p.ownerTotal && d.column.index >= totalStart && d.section === 'body') d.cell.styles.fillColor = [246, 247, 249]; } });
            });
        }
        if (p.monthly && m.pivot) {
            heading('Ay ay dağılım (tek / vardiya)');
            const cell = c => c ? `${v('tek', c.tek)} / ${v('vardiya', c.vardiya)}` : '–';
            table({ head: [['Fabrika'].concat(st.months.map(monthShort), ['Toplam'])], body: m.pivot.lines.map(l => [l.label].concat(st.months.map(mo => cell(l.cells[mo])), [cell(l.total)])),
                foot: [['Toplam'].concat(st.months.map(mo => cell(m.pivot.colTotals[mo])), [cell(m.pivot.grand)])] });
        }
        if (p.fabTable && m.extras) {
            heading('Ek kalemler');
            table({ head: [['Fabrika'].concat(m.extras.keys.map(k => EXL[k]))], body: m.extras.lines.map(x => [x.fabrika].concat(m.extras.keys.map(k => v('tek', x.v[k])))),
                foot: [['Toplam'].concat(m.extras.keys.map(k => v('tek', m.extras.grand[k])))] });
        }
        if (p.plates && m.plates.length) {
            const pm = m.metrics.filter(([k]) => k !== 'toplam');
            if (p.pageBreak) { pdf.addPage(); y = TOP + 6; }
            heading('Fabrika bazında araçlar');
            m.plates.forEach((f, i) => {
                if (p.pageBreak && i > 0) { pdf.addPage(); y = TOP + 6; }
                ensure(70);
                pdf.setFillColor(15, 23, 42); pdf.roundedRect(SIDE, y, W - SIDE * 2, 22, 4, 4, 'F');
                setF(); pdf.setFontSize(11); pdf.setTextColor(255, 255, 255); pdf.text(String(f.fabrika), SIDE + 9, y + 14.5);
                let bx = W - SIDE - 4;
                pm.slice().reverse().forEach(([k, lbl]) => {
                    const val = v(k, f.total[k]), cap = `Toplam ${lbl.toLocaleLowerCase('tr')}`;
                    pdf.setFontSize(10.5); const vw = pdf.getTextWidth(val); pdf.setFontSize(7.5); const cw = pdf.getTextWidth(cap);
                    const bw = vw + cw + 16; bx -= bw;
                    pdf.setFillColor(255, 255, 255); pdf.roundedRect(bx, y + 3.5, bw, 15, 3, 3, 'F');
                    pdf.setTextColor(100, 116, 139); pdf.text(cap, bx + 6, y + 13.5);
                    pdf.setFontSize(10.5); pdf.setTextColor(15, 23, 42); pdf.text(val, bx + 10 + cw, y + 14);
                    bx -= 4;
                });
                y += 30;
                const lists = m.owners.map(ow => f.owners[ow]);
                const per = pm.length + 1;
                const rowsN = Math.max(1, ...lists.map(l => l.length));
                const body = [];
                for (let r = 0; r < rowsN; r++) body.push([].concat(...lists.map(l => (l[r] ? [l[r].plaka].concat(pm.map(([k]) => v(k, l[r][k]))) : new Array(per).fill('')))));
                const head = [[].concat(...m.owners.map((ow, oi) => [`${L[ow]} (${lists[oi].length})`].concat(pm.map(([, lbl]) => lbl))))];
                const foot = [[].concat(...lists.map(l => { const s = sumPlates(l); return ['Toplam'].concat(pm.map(([k]) => v(k, s[k]))); }))];
                const cs = {}; m.owners.forEach((_, oi) => { cs[oi * per] = { halign: 'left' }; });
                table({ head, body, foot, columnStyles: cs, showFoot: 'lastPage',
                    didParseCell: d => { if (d.column.index > 0 && d.column.index % per === 0) d.cell.styles.lineWidth = { left: 1.4, right: 0.5, top: 0.5, bottom: 0.5 }; } });
            });
        }
        if (p.note) { heading('Not', 10); setF(); pdf.setFontSize(fs); pdf.setTextColor(55, 65, 81); const lines = pdf.splitTextToSize(p.note, W - SIDE * 2); ensure(lines.length * 11); pdf.text(lines, SIDE, y); y += lines.length * 11; }
        const pages = pdf.internal.getNumberOfPages();
        for (let i = 1; i <= pages; i++) {
            pdf.setPage(i); setF(); pdf.setFontSize(7.5); pdf.setTextColor(120, 120, 120);
            pdf.text(`Sayfa ${i} / ${pages}`, W - SIDE, H - 14, { align: 'right' });
            pdf.text(`Hazırlanma: ${new Date().toLocaleString('tr-TR')}`, SIDE, H - 14);
        }
        pdf.save(fileBase() + '.pdf');
    }

    // ---- Excel ----
    async function exportExcel(p) {
        if (typeof win.ensureXLSX === 'function') await win.ensureXLSX();
        if (!win.XLSX) { notify('Excel kütüphanesi yüklenemedi.', true); return; }
        const X = win.XLSX, wb = X.utils.book_new();
        const m = reportModel(p);
        const sheet = (aoa, name) => {
            const sc = reportScope(); const full = [[p.title || REPORT_DEFAULTS.title], [`Dönem: ${periodText()}`], [`Fabrikalar: ${sc.fab}${sc.araclar ? '   Araçlar: ' + sc.araclar : ''}`], []].concat(aoa);
            const ws = X.utils.aoa_to_sheet(full);
            ws['!cols'] = (aoa[0] || []).map((h, i) => ({ wch: Math.min(40, Math.max(9, ...aoa.slice(0, 400).map(r => String(r[i] == null ? '' : r[i]).length + 2))) }));
            X.utils.book_append_sheet(wb, ws, name);
        };
        const num = (k, x) => (k === 'tutar' ? Math.round((x || 0) * 100) / 100 : (x || 0));
        {
            const blocks = m.owners.map(ow => ({ label: L[ow], get: g => g.own[ow] })).concat(p.ownerTotal ? [{ label: 'Toplam', get: g => g.top }] : []);
            const head = ['Fabrika'].concat(...blocks.map(b => m.metrics.map(([, lbl]) => `${b.label} ${lbl.toLocaleLowerCase('tr')}`)));
            const line = (name, g) => [name].concat(...blocks.map(b => m.metrics.map(([k]) => num(k, m.val(b.get(g), k)))));
            const aoa = [head];
            m.sections.forEach(sec => { if (sec.title) aoa.push([sec.title]); sec.lines.forEach(g => aoa.push(line(g.fabrika, g))); if (sec.grand) aoa.push(line('GENEL TOPLAM', sec.grand)); if (sec.title) aoa.push([]); });
            sheet(aoa, 'Fabrika dağılımı');
        }
        if (m.extras) {
            const aoa = [['Fabrika'].concat(m.extras.keys.map(k => EXL[k]))];
            m.extras.lines.forEach(x => aoa.push([x.fabrika].concat(m.extras.keys.map(k => x.v[k] || 0))));
            aoa.push(['TOPLAM'].concat(m.extras.keys.map(k => m.extras.grand[k])));
            sheet(aoa, 'Ek kalemler');
        }
        if (p.plates) {
            const pm = m.metrics.filter(([k]) => k !== 'toplam');
            const aoa = [['Fabrika', 'Araç türü', 'Plaka', 'Firma'].concat(pm.map(([, l]) => l))];
            m.plates.forEach(f => {
                m.owners.forEach(ow => {
                    const list = f.owners[ow]; if (!list.length) return;
                    list.forEach(x => aoa.push([f.fabrika, L[ow], x.plaka, x.sahip || ''].concat(pm.map(([k]) => num(k, x[k])))));
                    const s = sumPlates(list);
                    aoa.push([f.fabrika, `${L[ow]} toplamı`, `${list.length} araç`, ''].concat(pm.map(([k]) => num(k, s[k]))));
                });
                aoa.push([]);
            });
            sheet(aoa, 'Fabrika araçları');
        }
        if (m.pivot) {
            const aoa = [['Fabrika'].concat(...st.months.map(mo => [`${monthShort(mo)} tek`, `${monthShort(mo)} vardiya`]), ['Toplam tek', 'Toplam vardiya'])];
            m.pivot.lines.forEach(l => aoa.push([l.label].concat(...st.months.map(mo => [l.cells[mo] ? l.cells[mo].tek : 0, l.cells[mo] ? l.cells[mo].vardiya : 0]), [l.total.tek, l.total.vardiya])));
            aoa.push(['TOPLAM'].concat(...st.months.map(mo => [m.pivot.colTotals[mo] ? m.pivot.colTotals[mo].tek : 0, m.pivot.colTotals[mo] ? m.pivot.colTotals[mo].vardiya : 0]), [m.pivot.grand.tek, m.pivot.grand.vardiya]));
            sheet(aoa, 'Ay ay');
        }
        if (p.excelDetail) {
            const prices = st.opts.showPrices;
            const aoa = [['Ay', 'Fabrika', 'Bölge', 'Plaka', 'Araç türü', 'Firma', 'Tek', 'Ek tek', 'Toplam tek', 'Vardiya', 'Ek vardiya', 'Toplam vardiya'].concat(EXK.map(k => EXL[k])).concat(prices ? ['Tek ₺', 'Vardiya ₺', 'Tutar', 'Fiyat'] : [], ['Hariç', 'Not'])];
            m.rows.forEach(r => aoa.push([r.donem, r.fabrika, r.bolge, r.plaka, L[r.owner], r.sahip, r.kaynak_tek, r.tek_ek, r.tek_top, r.kaynak_vardiya, r.vardiya_ek, r.vardiya_top].concat(EXK.map(k => r[k + '_top'] || 0))
                .concat(prices ? [r.tek_fiyat == null ? '' : r.tek_fiyat, r.vardiya_fiyat == null ? '' : r.vardiya_fiyat, Math.round(r.tutar * 100) / 100, ({ ozel: 'Araç fiyatı', fabrika: 'Fabrika fiyatı', hakedis: 'Hakediş fiyatı' })[r.fiyat_kaynak] || ''] : [], [r.gizli ? 'Evet' : '', r.not])));
            sheet(aoa, 'Detay');
        }
        X.writeFile(wb, fileBase() + '.xlsx');
    }

    // ---------------- Olaylar ----------------
    function setPreset(v) {
        const d = new Date(); const ym = (y, mo) => `${y}-${String(mo).padStart(2, '0')}`;
        const y = d.getFullYear(), m = d.getMonth() + 1;
        const back = n => { let yy = y, mm = m - n; while (mm < 1) { mm += 12; yy--; } return ym(yy, mm); };
        let from = ym(y, m), to = ym(y, m);
        if (v === '1') from = to = back(1); else if (v === '3') from = back(2); else if (v === '6') from = back(5); else if (v === 'y') from = ym(y, 1);
        $('dagitim-from').value = from; $('dagitim-to').value = to;
        load();
    }

    async function onClick(e) {
        const t = e.target;
        const b = t.closest('button, [data-dg-collapse], [data-dg-expand], .dg-drawer-backdrop');
        if (!b) return undefined;
        const d = b.dataset;
        if (d.dgOwner !== undefined) { st.opts.owner = d.dgOwner; saveOpts(); return render(); }
        if (d.dgSource) { st.opts.source = d.dgSource; saveOpts(); return recompute(); }
        if (d.dgTab) { endFocus(); st.opts.tab = d.dgTab; saveOpts(); return render(); }
        if (d.dgSort) {
            const o = st.opts;
            if (o.sortCol === d.dgSort) { if (o.sortDir === 'asc') o.sortDir = 'desc'; else { o.sortCol = ''; o.sortDir = 'asc'; } }
            else { o.sortCol = d.dgSort; o.sortDir = ['tek', 'vardiya', 'tutar', 'puantaj_tek', 'puantaj_vardiya'].includes(d.dgSort) ? 'desc' : 'asc'; }
            saveOpts(); return render();
        }
        if (d.dgUnchip) {
            const k = d.dgUnchip;
            if (k === 'fabrika') $('dagitim-fabrika').value = '';
            else if (k === 'plates') { st.plates = null; savePlates(); const g = $('dagitim-grup'); if (g) g.value = ''; }
            else if (k === 'owner' || k === 'puantaj') st.opts[k] = '';
            else if (k === 'source') { st.opts.source = 'hakedis'; saveOpts(); return recompute(); }
            else st.opts[k] = false;
            saveOpts(); return render();
        }
        if (d.dgFilter) {
            if (d.dgFilter === 'hakedis') { st.opts.puantaj = 'hakedis'; st.opts.tab = 'plaka'; }
            else if (d.dgFilter === 'excluded') { st.opts.showExcluded = true; st.opts.onlyEdited = true; st.opts.tab = 'plaka'; }
            else if (d.dgFilter === 'unpriced') { st.opts.tab = 'plaka'; st.opts.editMode = true; st.opts.sortCol = 'tutar'; st.opts.sortDir = 'asc'; }
            saveOpts(); return render();
        }
        if (d.dgPick) {
            const all = pickerPlates();
            if (d.dgPick === 'all') st.plates = null;
            else if (d.dgPick === 'none') st.plates = new Set();
            else if (d.dgPick === 'invert') st.plates = new Set(all.filter(p => st.plates && !st.plates.has(p.id)).map(p => p.id));
            else if (d.dgPick === 'found') st.plates = new Set(all.filter(pickerMatches).map(p => p.id));
            const g = $('dagitim-grup'); if (g) g.value = '';
            savePlates(); return render();
        }
        if (d.dgFpMore) { (st.fpShowAll = st.fpShowAll || new Set()).add(d.dgFpMore); return render(); }
        if (d.dgFpGoto) {
            st.opts.showPrices = true;
            if (!st.focus) st.focus = { prevGroup: st.opts.groupBy, prevEdit: !!st.opts.editMode };
            st.focus.id = d.dgFpGoto; st.detailQuery = ''; st.selected.clear();
            Object.assign(st.opts, { tab: 'plaka', groupBy: 'mulkiyet', editMode: true }); saveOpts(); return render();
        }
        if (d.dgAct === 'focus-back') { endFocus(); st.opts.tab = 'fabrika'; saveOpts(); return render(); }
        if (d.dgGoto) {
            if (!st.focus) st.focus = { prevGroup: st.opts.groupBy, prevEdit: !!st.opts.editMode };
            st.focus.id = d.dgGoto; st.detailQuery = ''; st.selected.clear();
            Object.assign(st.opts, { tab: 'plaka', groupBy: 'mulkiyet', editMode: true }); saveOpts(); render();
            const top = $('dg-where'); if (top && top.scrollIntoView) top.scrollIntoView({ block: 'start', behavior: 'smooth' });
            return undefined;
        }
        if (d.dgExpand) {
            const k = st.opts.expandPlates ? d.dgExpand : 'open:' + d.dgExpand;
            st.collapsed.has(k) ? st.collapsed.delete(k) : st.collapsed.add(k);
            return renderFabrika();
        }
        if (d.dgCollapse && !t.closest('input')) { st.collapsed.has(d.dgCollapse) ? st.collapsed.delete(d.dgCollapse) : st.collapsed.add(d.dgCollapse); return render(); }
        const num2 = id => core.num(($(id) || {}).value);
        switch (d.dgAct) {
            case 'toggle-more': { const m = $('dg-more'); m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden)); return undefined; }
            case 'open-drawer': return openDrawer(true);
            case 'close-drawer': return openDrawer(false);
            case 'open-report': return openReport();
            case 'clear-filters': $('dagitim-fabrika').value = ''; Object.assign(st.opts, { owner: '', puantaj: '', onlyEdited: false, source: 'hakedis' }); st.plates = null; savePlates(); saveOpts(); return recompute();
            case 'group-save': return groupSave();
            case 'group-update': return groupUpdate();
            case 'group-del': return groupDelete();
            case 'open-add': return openAdd();
            case 'add': return addManual();
            case 'bulk-clear': st.selected.clear(); return render();
            case 'bulk-exclude': return bulk({ gizli: true }, 'hesaptan çıkarıldı');
            case 'bulk-include': return bulk({ gizli: false }, 'hesaba katıldı');
            case 'bulk-reset': return bulkReset();
            case 'bulk-ek-set': case 'bulk-ek-add': {
                const te = num2('dg-bulk-tek-ek'), ve = num2('dg-bulk-vardiya-ek');
                if (te === null && ve === null) return notify('Tek veya vardiya için bir sayı yazın.', true);
                const add = d.dgAct === 'bulk-ek-add';
                return bulk(cur => { const p = {}; if (te !== null) p.tek_ek = Math.round(te) + (add ? core.int(cur.tek_ek) : 0); if (ve !== null) p.vardiya_ek = Math.round(ve) + (add ? core.int(cur.vardiya_ek) : 0); return p; }, 'ek');
            }
            case 'bulk-price': {
                const tf = num2('dg-bulk-tek-fiyat'), vf = num2('dg-bulk-vardiya-fiyat');
                if (tf === null && vf === null) return notify('Tek veya vardiya fiyatı yazın.', true);
                const p = {}; if (tf !== null) p.tek_fiyat = tf; if (vf !== null) p.vardiya_fiyat = vf;
                return bulk(p, 'fiyat');
            }
            case 'bulk-price-clear': return bulk({ tek_fiyat: null, vardiya_fiyat: null }, 'fiyat kaldırıldı');
        }
        return undefined;
    }

    function onChange(e) {
        const t = e.target, d = t.dataset;
        if (d.dgFp) {
            const v = t.value === '' ? null : core.num(t.value);
            if (v !== null && v < 0) { notify('Fiyat negatif olamaz', true); return undefined; }
            return saveListPrice(d.fab, d.kalem, d.dgFp, v);
        }
        if (d.dgField) {
            const r = st.rows.find(x => x.key === d.key); if (!r) return undefined;
            const f = d.dgField;
            const val = f === 'not_metni' ? (t.value.trim() || null) : f.endsWith('fiyat') ? core.num(t.value) : core.int(t.value);
            return upsert([recFor(r, { [f]: val })]);
        }
        if (d.dgSel !== undefined) {
            const idx = core.int(d.idx), on = t.checked;
            if (st.shiftDown && st.lastIdx >= 0) { const [a, b] = [Math.min(st.lastIdx, idx), Math.max(st.lastIdx, idx)]; st.order.slice(a, b + 1).forEach(k => (on ? st.selected.add(k) : st.selected.delete(k))); }
            on ? st.selected.add(d.dgSel) : st.selected.delete(d.dgSel);
            st.lastIdx = idx; return render();
        }
        if (d.dgSelAll !== undefined) { detailRows().forEach(r => (t.checked ? st.selected.add(r.key) : st.selected.delete(r.key))); return render(); }
        if (d.dgSelGroup) { const g = core.groupRows(detailRows(), st.opts.groupBy).find(x => x.key === d.dgSelGroup); if (g) g.rows.forEach(r => (t.checked ? st.selected.add(r.key) : st.selected.delete(r.key))); return render(); }
        if (d.dgPickId) return togglePlate([d.dgPickId], t.checked);
        if (d.dgPickOwner) return togglePlate(pickerPlates().filter(p => p.owner === d.dgPickOwner && pickerMatches(p)).map(p => p.id), t.checked);
        if (d.dgOpt) { st.opts[d.dgOpt] = t.type === 'checkbox' ? t.checked : t.value; if (d.dgOpt === 'editMode' && !t.checked) st.selected.clear(); saveOpts(); return render(); }
        switch (t.id) {
            case 'dagitim-from': case 'dagitim-to': return load();
            case 'dagitim-preset': { const v = t.value; t.value = ''; return v ? setPreset(v) : undefined; }
            case 'dagitim-fabrika': endFocus(); saveOpts(); return render();
            case 'dagitim-puantaj': st.opts.puantaj = t.value; saveOpts(); return render();
            case 'dagitim-only-edited': st.opts.onlyEdited = t.checked; saveOpts(); return render();
            case 'dagitim-show-excluded': st.opts.showExcluded = t.checked; saveOpts(); return render();
            case 'dagitim-show-prices': st.opts.showPrices = t.checked; saveOpts(); return render();
            case 'dagitim-kdv': st.opts.kdv = Math.max(0, core.num(t.value) || 0); saveOpts(); return render();
            case 'dagitim-grup': { const g = currentGroup(); if (g) { st.plates = new Set(g.arac_idler || []); savePlates(); render(); } return undefined; }
        }
        return undefined;
    }
    let tInput = null;
    function onInput(e) {
        if (e.target.id === 'dagitim-picker-search') { st.pickerQuery = e.target.value; clearTimeout(tInput); tInput = setTimeout(renderPicker, 120); }
        if (e.target.id === 'dagitim-detail-search') {
            st.detailQuery = e.target.value; clearTimeout(tInput);
            tInput = setTimeout(() => { renderPlaka(); const s = $('dagitim-detail-search'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }, 200);
        }
    }
    doc.addEventListener('keydown', e => {
        if (e.key === 'Shift') st.shiftDown = true;
        if (e.key === 'Escape') { if ($('dg-report')) closeReport(); else if ($('dg-drawer') && !$('dg-drawer').hidden) openDrawer(false); }
    });
    doc.addEventListener('keyup', e => { if (e.key === 'Shift') st.shiftDown = false; });

    function injectPlugin(pl) {
        const tabs = doc.querySelector('#content-dagitim .dg-tabs');
        if (!tabs || $('dg-tab-' + pl.id)) return;
        tabs.insertAdjacentHTML('beforeend', `<button type="button" data-dg-tab="${esc(pl.id)}">${esc(pl.label)}</button>`);
        const last = Array.from(doc.querySelectorAll('#content-dagitim > .dg-tab')).pop();
        last.insertAdjacentHTML('afterend', `<div id="dg-tab-${esc(pl.id)}" class="dg-tab" hidden></div>`);
        if (pl.mount) pl.mount($('dg-tab-' + pl.id), api);
    }
    // Ek sekmelerin kullandığı salt-okunur erişim
    const api = {
        core, esc, fmt, money, trCmp, normQ, monthLabel, monthShort, notify, sb, L,
        months: () => st.months.slice(),
        rows: () => st.allRows,                       // önceki ay dahil, filtresiz
        scopeRows: prev => scopeRows(!!prev),         // ekrandaki filtrelerle
        customers: () => st.raw.customers,
        vehicles: () => st.raw.vehicles,
        hakedisPrices: () => st.raw.prices,           // araca ödenen hakediş fiyatları (key -> {tek_fiyat, vardiya_fiyat})
        priceList: () => st.raw.priceList,            // tek fiyat listesi (karlilik_fiyatlari)
        priceListOk: () => st.raw.priceListOk,
        priceListErr: () => st.raw.priceListErr,
        opts: () => Object.assign({}, st.opts),
        periodText: () => periodText(),
        selectedFabrika: () => (($('dagitim-fabrika') || {}).value || ''),
        render: () => render(),
        setTab: t => { st.opts.tab = t; saveOpts(); render(); },
        printHtml: html => printHtml(html)
    };
    win.fetchDagitimAnalizi = load;
    win.DagitimAnaliziUI = {
        load, reportHtml: p => reportHtml(Object.assign({}, REPORT_DEFAULTS, p || {})),
        registerTab(pl) { if (!pl || !pl.id || plugins.has(pl.id)) return; plugins.set(pl.id, pl); if (st.built) { injectPlugin(pl); if (st.months.length && pl.onData) Promise.resolve(pl.onData(api)).then(() => { if (st.opts.tab === pl.id) render(); }); } }
    };
}());
