// Hakediş > Dağıtım Analizi — Faturalar ve Kârlılık sekmeleri
// Dağıtım Analizi'nin hesapladığı tek / vardiya / fiyat verisinden fabrika faturası
// hazırlar (taslak → kesildi → tahsil edildi) ve dağılıma göre kârlılık gösterir.
// Yazdığı yerler: dagitim_faturalari, dagitim_fabrika_cari. Cari'ye (cari_faturalar)
// yalnızca kullanıcı "Cari'ye işle" dediğinde satış faturası olarak yazar.
// Hakediş, puantaj ve araç tablolarına yazmaz.
(function () {
    'use strict';
    const UI = window.DagitimAnaliziUI, core = window.DagitimAnalizi;
    if (!UI || !UI.registerTab || !core || typeof document === 'undefined') return;
    const doc = document;

    const TEVKIFAT = [['', 'Yok'], ['2/10', '2/10'], ['3/10', '3/10'], ['4/10', '4/10'], ['5/10', '5/10'], ['7/10', '7/10'], ['9/10', '9/10']];
    const KDV_RATES = [0, 1, 10, 20];
    const DURUM = { taslak: 'Taslak', kesildi: 'Kesildi', tahsil: 'Tahsil edildi' };
    const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
    const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
    const tevRate = t => { const m = /^(\d+)\/(\d+)$/.exec(t || ''); return m ? Number(m[1]) / Number(m[2]) : 0; };
    const today = () => new Date().toISOString().slice(0, 10);
    const ikey = (m, d) => m + '|' + d;
    const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0).toLocaleString('tr-TR');

    const S = { ok: true, err: '', invoices: new Map(), links: new Map(), cariler: null, ed: null, api: null, loading: null };

    // ---------------- Hesaplar (saf) ----------------
    function totalsOf(inv) {
        const ara = round2((inv.kalemler || []).reduce((t, k) => t + num(k.miktar) * num(k.birim_fiyat), 0));
        const kdv = round2(ara * num(inv.kdv_orani) / 100);
        const tev = round2(kdv * tevRate(inv.tevkifat));
        return { ara_toplam: ara, kdv_tutar: kdv, tevkifat_tutar: tev, genel_toplam: round2(ara + kdv), tahsil_tutar: round2(ara + kdv - tev) };
    }
    function snapshotOf(rows) {
        const EX = core.EXTRA_KEYS || [];
        const s = { tek: 0, vardiya: 0, tutar: 0, own: {}, plates: [], ek: {} };
        const byCar = new Map();
        rows.forEach(r => {
            s.tek += r.tek_top; s.vardiya += r.vardiya_top; s.tutar += r.tutar;
            const o = s.own[r.owner] || (s.own[r.owner] = { tek: 0, vardiya: 0, tutar: 0, arac: 0 });
            o.tek += r.tek_top; o.vardiya += r.vardiya_top; o.tutar += r.tutar;
            if (!byCar.has(r.arac_id)) { byCar.set(r.arac_id, { plaka: r.plaka, owner: r.owner, tek: 0, vardiya: 0, tutar: 0 }); o.arac += 1; }
            const p = byCar.get(r.arac_id); p.tek += r.tek_top; p.vardiya += r.vardiya_top; p.tutar += r.tutar;
            EX.forEach(k => { const q = r[k + '_top'] || 0; if (q) { s.ek[k] = (s.ek[k] || 0) + q; p.ek = p.ek || {}; p.ek[k] = (p.ek[k] || 0) + q; } });
        });
        s.tutar = round2(s.tutar);
        s.plates = Array.from(byCar.values()).sort((a, b) => String(a.plaka).localeCompare(String(b.plaka), 'tr'));
        return s;
    }
    // Varsayılan kalemler: tek ve vardiya ayrı; farklı fiyatlar varsa fiyat başına bir satır
    function defaultLines(rows, donem, monthLabel) {
        const lines = [];
        const kalemler = [['tek', 'tek sefer servis hizmeti', 'Sefer'], ['vardiya', 'vardiya servis hizmeti', 'Vardiya']]
            .concat((core.EXTRA_KEYS || []).map(k => [k, core.EXTRA_LABEL[k], 'Adet']));
        // Her kalem, Fiyatlar'daki (ya da araca özel / hakediş) birim fiyatına göre gruplanır
        kalemler.forEach(([k, label, unit]) => {
            const byPrice = new Map();
            rows.forEach(r => { const q = r[k + '_top'] || 0; if (q > 0) { const p = r[k + '_fiyat'] == null ? 0 : round2(r[k + '_fiyat']); byPrice.set(p, (byPrice.get(p) || 0) + q); } });
            const list = Array.from(byPrice.entries()).sort((a, b) => b[1] - a[1]);
            list.forEach(([price, qty]) => lines.push({ aciklama: `${monthLabel(donem)} ${label}${list.length > 1 ? ` (₺${price.toLocaleString('tr-TR')})` : ''}`, miktar: qty, birim: unit, birim_fiyat: price }));
        });
        return lines;
    }
    // Fabrika fiyatı girilmemiş (hakediş fiyatı ya da hiç fiyatı olmayan) kalemler
    function priceGaps(rows) {
        const gap = { hakedis: new Set(), yok: new Set() };
        (rows || []).forEach(r => (core.KALEMLER || ['tek', 'vardiya']).forEach(k => {
            if (!(r[k + '_top'] > 0)) return;
            const src = r.fiyat_src ? r.fiyat_src[k] : null;
            if (r[k + '_fiyat'] == null) gap.yok.add(k); else if (src === 'hakedis') gap.hakedis.add(k);
        }));
        return gap;
    }

    // ---------------- Veri ----------------
    function onData(api) { S.loading = loadData(api); return S.loading; }
    async function loadData(api) {
        S.api = api;
        const my = S.token = (S.token || 0) + 1;
        const months = api.months(); if (!months.length) return;
        const first = core.prevMonth(months[0]), last = months[months.length - 1];
        const sb = api.sb();
        const [inv, lk] = await Promise.all([
            sb.from('dagitim_faturalari').select('*').gte('donem', first).lte('donem', last),
            sb.from('dagitim_fabrika_cari').select('*')
        ]);
        if (my !== S.token) return; // daha yeni bir yükleme başladı
        if (inv.error || lk.error) { S.ok = false; S.err = (inv.error || lk.error).message; return; }
        S.ok = true;
        S.invoices = new Map(); (inv.data || []).forEach(i => S.invoices.set(ikey(i.musteri_id, i.donem), i));
        S.links = new Map(); (lk.data || []).forEach(l => S.links.set(l.musteri_id, l));
    }
    async function loadCariler(api) {
        if (S.cariler) return S.cariler;
        const { data, error } = await api.sb().from('cariler').select('id, unvan').order('unvan', { ascending: true });
        if (error) { api.notify('Cari listesi okunamadı: ' + error.message, true); S.cariler = []; return S.cariler; }
        S.cariler = data || [];
        return S.cariler;
    }
    const factoryRows = (api, musteriId, donem) => api.rows().filter(r => r.musteri_id === musteriId && r.donem === donem && !r.gizli);
    const missingSql = api => `<div class="dg-empty is-error">Fatura tabloları henüz kurulmamış. Supabase'de <b>20261212140000_dagitim_faturalari.sql</b> dosyasını çalıştırın, sonra sayfayı yenileyin.<br><small>${api.esc(S.err)}</small></div>`;

    // ================= FATURALAR SEKMESİ =================
    function renderFatura(el, api) {
        if (!el) return;
        if (!S.ok) { el.innerHTML = missingSql(api); return; }
        const { esc, money, monthShort } = api;
        const months = api.months();
        const sel = api.selectedFabrika();
        const fabs = new Map();
        api.rows().forEach(r => { if (r.donem >= months[0] && !r.gizli && (!sel || r.musteri_id === sel)) fabs.set(r.musteri_id, r.fabrika); });
        S.invoices.forEach(i => { if (i.donem >= months[0] && (!sel || i.musteri_id === sel) && !fabs.has(i.musteri_id)) fabs.set(i.musteri_id, (api.customers()[i.musteri_id] || {}).ad || '?'); });
        const list = Array.from(fabs.entries()).sort((a, b) => api.trCmp(a[1], b[1]));
        const cnt = { yok: 0, taslak: 0, kesildi: 0, tahsil: 0 }, sum = { kesildi: 0, tahsil: 0, bekleyen: 0 };
        const cell = (id, m) => {
            const inv = S.invoices.get(ikey(id, m));
            const rows = factoryRows(api, id, m);
            if (inv) {
                cnt[inv.durum] += 1;
                if (inv.durum !== 'taslak') sum.kesildi += num(inv.tahsil_tutar);
                if (inv.durum === 'tahsil') sum.tahsil += num(inv.tahsil_tutar);
                if (inv.durum === 'kesildi') sum.bekleyen += num(inv.tahsil_tutar);
                return `<button type="button" class="df-cell is-${inv.durum}" data-df-open="${esc(id)}|${esc(m)}"><b>${DURUM[inv.durum]}</b><span>${money(inv.tahsil_tutar)}</span>${inv.fatura_no ? `<small>No ${esc(inv.fatura_no)}</small>` : ''}${inv.cari_fatura_id ? '<small>✓ Cari</small>' : ''}</button>`;
            }
            if (!rows.length) return '<span class="df-cell is-none">–</span>';
            cnt.yok += 1;
            const t = rows.reduce((a, r) => a + r.tutar, 0);
            return `<button type="button" class="df-cell is-yok" data-df-open="${esc(id)}|${esc(m)}"><b>Kesilmedi</b><span>${t ? money(t) + ' tahmini' : 'fiyat yok'}</span><small>+ Taslak oluştur</small></button>`;
        };
        const body = list.map(([id, ad]) => `<tr><td><b>${esc(ad)}</b></td>${months.map(m => `<td>${cell(id, m)}</td>`).join('')}</tr>`).join('');
        el.innerHTML = `
<div class="df-head">
  <div>
    <p class="dg-fp-lead">Her hücre bir fabrikanın o ayki faturası. Tıklayınca fatura açılır: kalemler dağıtımdan otomatik gelir, istediğin gibi düzenleyebilirsin.</p>
    <p class="dg-muted">Faturalar bu ekranda tutulur; Cari'ye sadece faturada “Cari'ye işle” dersen yazılır. Hariç tuttuğun satırlar faturaya girmez.</p>
  </div>
</div>
<div class="dg-kpis df-kpis">
  <div class="dg-kpi"><small>Kesilmemiş</small><strong>${cnt.yok}</strong><span class="dg-split"><i>dağıtımı olan fabrika-ay</i></span></div>
  <div class="dg-kpi"><small>Taslak</small><strong>${cnt.taslak}</strong></div>
  <div class="dg-kpi"><small>Kesildi, tahsil bekliyor</small><strong>${cnt.kesildi}</strong><span class="dg-split"><i><b>${money(sum.bekleyen)}</b></i></span></div>
  <div class="dg-kpi is-money"><small>Tahsil edildi</small><strong>${money(sum.tahsil)}</strong><span class="dg-split"><i>${cnt.tahsil} fatura</i></span></div>
</div>
<div class="dg-table-wrap"><table class="dg-table df-cal">
  <thead><tr><th>Fabrika</th>${months.map(m => `<th>${esc(monthShort(m))}</th>`).join('')}</tr></thead>
  <tbody>${body || `<tr><td colspan="${months.length + 1}" class="dg-empty">Bu dönemde dağıtım yok</td></tr>`}</tbody>
</table></div>`;
    }

    // ---------------- Fatura düzenleyici ----------------
    async function openEditor(api, musteriId, donem) {
        const rows = factoryRows(api, musteriId, donem);
        const snap = snapshotOf(rows);
        const link = S.links.get(musteriId) || {};
        const saved = S.invoices.get(ikey(musteriId, donem));
        const inv = saved ? JSON.parse(JSON.stringify(saved)) : {
            id: null, musteri_id: musteriId, donem, durum: 'taslak', fatura_no: '', fatura_tarihi: today(),
            kalemler: defaultLines(rows, donem, api.monthLabel), kdv_orani: link.kdv_orani != null ? num(link.kdv_orani) : 20,
            tevkifat: link.tevkifat || '', kaynak: snap, not_metni: '', cari_id: link.cari_id || null, cari_fatura_id: null
        };
        if (!Array.isArray(inv.kalemler)) inv.kalemler = [];
        S.ed = { api, inv, snap, dirty: !saved, fabrika: (api.customers()[musteriId] || {}).ad || '?' };
        loadCariler(api).then(() => { if (S.ed) renderEditor(); });
        renderEditor();
        doc.body.classList.add('dg-report-open');
    }
    function closeEditor(force) {
        if (!force && S.ed && S.ed.dirty && !window.confirm('Kaydedilmemiş değişiklikler var. Kapatılsın mı?')) return;
        const el = doc.getElementById('df-editor'); if (el) el.remove();
        S.ed = null; doc.body.classList.remove('dg-report-open');
        if (S.api) S.api.render();
    }
    function diffNote(ed) {
        const k = ed.inv.kaynak || {}, s = ed.snap;
        const dt = Math.round(s.tek - (k.tek || 0)), dv = Math.round(s.vardiya - (k.vardiya || 0));
        const sg = v => (v > 0 ? '+' : '') + v;
        const dex = (core.EXTRA_KEYS || []).map(x => [x, Math.round(((s.ek || {})[x] || 0) - ((k.ek || {})[x] || 0))]).filter(([, v]) => v && k.plates && k.ek);
        if (!ed.inv.id || (!dt && !dv && !dex.length)) return '';
        const part = [dt ? `${sg(dt)} tek` : '', dv ? `${sg(dv)} vardiya` : ''].concat(dex.map(([x, v]) => `${sg(v)} ${core.EXTRA_LABEL[x]}`)).filter(Boolean).join(', ');
        return `<div class="df-warn">Fatura hazırlandıktan sonra dağıtım değişmiş: <b>${part}</b>. ${ed.inv.durum === 'taslak' ? '<button type="button" class="dg-link" data-df="regen">Kalemleri analizden yeniden oluştur</button>' : 'Faturayı değiştirmek için önce taslağa geri al.'}</div>`;
    }
    function priceNote(ed) {
        if (ed.inv.durum !== 'taslak') return '';
        const g = priceGaps(factoryRows(ed.api, ed.inv.musteri_id, ed.inv.donem));
        const L = k => (core.EXTRA_LABEL && core.EXTRA_LABEL[k]) || (k === 'tek' ? 'Tek' : 'Vardiya');
        const parts = [];
        if (g.yok.size) parts.push(`<b>${Array.from(g.yok).map(L).join(', ')}</b> için fiyat yok (0 yazıldı)`);
        if (g.hakedis.size) parts.push(`<b>${Array.from(g.hakedis).map(L).join(', ')}</b> için fabrika fiyatı girilmemiş, taşerona ödenen hakediş fiyatı kullanıldı`);
        if (!parts.length) return '';
        return `<div class="df-warn">${parts.join('; ')}. <button type="button" class="dg-link" data-df="goto-prices">Fiyatlar'a git</button></div>`;
    }
    function renderEditor() {
        const ed = S.ed; if (!ed) return;
        const { api, inv } = ed; const { esc, money, fmt, monthLabel } = api;
        const locked = inv.durum !== 'taslak';
        const t = totalsOf(inv);
        const dis = locked ? 'disabled' : '';
        const cariList = S.cariler || [];
        const cari = cariList.find(c => String(c.id) === String(inv.cari_id));
        const fabUp = ed.fabrika.toLocaleUpperCase('tr');
        const suggest = !inv.cari_id && cariList.find(c => String(c.unvan || '').toLocaleUpperCase('tr').includes(fabUp));
        const post = inv.kaynak && inv.kaynak.cari_post;
        const postedStale = !!(inv.cari_fatura_id && post && (post.tutar !== t.tahsil_tutar || (post.fatura_no || '') !== (inv.fatura_no || '') || (post.tarih || '') !== (inv.fatura_tarihi || '')));
        const own = ed.snap.own;
        const lines = inv.kalemler.map((k, i) => `<tr>
  <td><input type="text" data-df-line="aciklama" data-i="${i}" value="${esc(k.aciklama)}" ${dis}></td>
  <td><input type="number" step="any" class="dg-num" data-df-line="miktar" data-i="${i}" value="${esc(k.miktar)}" ${dis}></td>
  <td><input type="text" class="df-unit" data-df-line="birim" data-i="${i}" value="${esc(k.birim || '')}" ${dis}></td>
  <td><input type="number" step="0.01" class="dg-num" data-df-line="birim_fiyat" data-i="${i}" value="${esc(k.birim_fiyat)}" ${dis}></td>
  <td class="num"><b data-df-linetot="${i}">${money(num(k.miktar) * num(k.birim_fiyat))}</b></td>
  <td>${locked ? '' : `<button type="button" class="dg-x" data-df="del-line" data-i="${i}" aria-label="Kalemi sil">×</button>`}</td>
</tr>`).join('');
        const html = `
<div id="df-editor" class="dg-report dagitim-panel df-editor" role="dialog" aria-modal="true" aria-label="Fatura">
  <div class="dg-report-bar">
    <div><h3>${esc(ed.fabrika)} · ${esc(monthLabel(inv.donem))} faturası <span class="df-pill is-${inv.durum}">${DURUM[inv.durum]}</span></h3>
      <span>${inv.id ? (ed.dirty ? 'Kaydedilmemiş değişiklik var' : 'Kayıtlı') : 'Yeni taslak — henüz kaydedilmedi'}</span></div>
    <div class="dg-report-actions">
      <button type="button" class="dg-btn" data-df="print">Yazdır / PDF</button>
      ${locked ? '' : '<button type="button" class="dg-btn is-primary" data-df="save">Kaydet</button>'}
      <button type="button" class="dg-x" data-df="close" aria-label="Kapat">×</button>
    </div>
  </div>
  <div class="df-body">
    <div class="df-main">
      ${diffNote(ed)}
      ${priceNote(ed)}
      ${locked ? `<div class="df-lock">Bu fatura <b>${DURUM[inv.durum].toLocaleLowerCase('tr')}</b> olarak işaretli ve kilitli. Değiştirmek için sağdan “Taslağa geri al”.</div>` : ''}
      <div class="df-fields">
        <label>Fatura no<input type="text" data-df-f="fatura_no" value="${esc(inv.fatura_no || '')}" placeholder="İsteğe bağlı" ${dis}></label>
        <label>Fatura tarihi<input type="date" data-df-f="fatura_tarihi" value="${esc(inv.fatura_tarihi || '')}" ${dis}></label>
        <label>KDV<select data-df-f="kdv_orani" ${dis}>${[...new Set(KDV_RATES.concat([num(inv.kdv_orani)]))].map(r => `<option value="${r}" ${num(inv.kdv_orani) === r ? 'selected' : ''}>%${r}</option>`).join('')}</select></label>
        <label>Tevkifat<select data-df-f="tevkifat" ${dis}>${TEVKIFAT.map(([v, l]) => `<option value="${v}" ${inv.tevkifat === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div class="dg-table-wrap"><table class="dg-table df-lines">
        <thead><tr><th>Açıklama</th><th class="num">Miktar</th><th>Birim</th><th class="num">Birim fiyat ₺</th><th class="num">Tutar</th><th></th></tr></thead>
        <tbody>${lines || '<tr><td colspan="6" class="dg-empty">Kalem yok</td></tr>'}</tbody>
      </table></div>
      ${locked ? '' : `<div class="df-line-actions"><button type="button" class="dg-btn" data-df="add-line">+ Kalem ekle</button><button type="button" class="dg-link" data-df="regen">Kalemleri analizden yeniden oluştur</button></div>`}
      <div class="df-totals">
        <div><span>Ara toplam</span><b>${money(t.ara_toplam)}</b></div>
        <div><span>KDV %${fmt(inv.kdv_orani)}</span><b>${money(t.kdv_tutar)}</b></div>
        <div><span>Genel toplam</span><b>${money(t.genel_toplam)}</b></div>
        ${t.tevkifat_tutar ? `<div><span>KDV tevkifatı (${esc(inv.tevkifat)})</span><b>−${money(t.tevkifat_tutar)}</b></div>` : ''}
        <div class="is-grand"><span>Tahsil edilecek</span><b>${money(t.tahsil_tutar)}</b></div>
      </div>
      <label class="df-note">Not (faturada görünür)<textarea rows="2" data-df-f="not_metni" ${dis}>${esc(inv.not_metni || '')}</textarea></label>
    </div>
    <aside class="df-side">
      <section><h4>Durum</h4>
        <div class="df-steps">${['taslak', 'kesildi', 'tahsil'].map(d => `<span class="${d === inv.durum ? 'is-on' : ''}">${DURUM[d]}</span>`).join('<i>→</i>')}</div>
        ${inv.durum === 'taslak' ? '<button type="button" class="dg-btn is-primary df-wide" data-df="mark-kesildi">Kesildi olarak işaretle</button>' : ''}
        ${inv.durum === 'kesildi' ? '<button type="button" class="dg-btn is-primary df-wide" data-df="mark-tahsil">Tahsil edildi</button>' : ''}
        ${inv.durum !== 'taslak' ? '<button type="button" class="dg-btn df-wide" data-df="mark-taslak">Taslağa geri al</button>' : ''}
      </section>
      <section><h4>Cari</h4>
        <select data-df-cari ${cariList.length ? '' : 'disabled'}><option value="">${S.cariler ? 'Cari seç…' : 'Yükleniyor…'}</option>${cariList.map(c => `<option value="${esc(c.id)}" ${String(c.id) === String(inv.cari_id) ? 'selected' : ''}>${esc(c.unvan)}</option>`).join('')}</select>
        ${suggest ? `<button type="button" class="dg-link" data-df="cari-suggest" data-id="${esc(suggest.id)}">Öneri: ${esc(suggest.unvan)}</button>` : ''}
        <p class="dg-muted">Seçim bu fabrika için hatırlanır.</p>
        ${inv.cari_fatura_id
            ? `<p class="df-ok">✓ Cari'ye işlendi${inv.cari_islendi_at ? ' · ' + esc(new Date(inv.cari_islendi_at).toLocaleDateString('tr-TR')) : ''}</p>${postedStale ? '<button type="button" class="dg-btn df-wide" data-df="cari-update">Cari kaydını güncelle</button><p class="dg-muted">Fatura cari\'ye işlendikten sonra değişti.</p>' : ''}`
            : `<button type="button" class="dg-btn df-wide" data-df="cari-post" ${inv.durum === 'taslak' || !inv.cari_id ? 'disabled' : ''}>Cari'ye işle</button><p class="dg-muted">${inv.durum === 'taslak' ? 'Önce “Kesildi” olarak işaretle.' : !inv.cari_id ? 'Önce cari seç.' : `${cari ? esc(cari.unvan) + ' carisine ' : ''}satış faturası olarak ${money(t.tahsil_tutar)} yazılır.`}</p>`}
      </section>
      <section><h4>Dağıtım özeti</h4>
        <div class="df-sum"><span>Tek</span><b>${fmt(ed.snap.tek)}</b><span>Vardiya</span><b>${fmt(ed.snap.vardiya)}</b>${Object.keys(ed.snap.ek || {}).map(k => `<span>${esc(core.EXTRA_LABEL[k] || k)}</span><b>${fmt(ed.snap.ek[k])}</b>`).join('')}</div>
        ${['taseron', 'ozmal', 'diger'].filter(o => own[o]).map(o => `<p class="dg-muted"><b class="own-${o}">${api.L[o]}</b>: ${fmt(own[o].tek)} tek · ${fmt(own[o].vardiya)} vardiya · ${own[o].arac} araç</p>`).join('')}
        <p class="dg-muted">Yazdırırken araç dökümü faturaya ek sayfa olarak eklenir.</p>
      </section>
      ${inv.id && inv.durum === 'taslak' ? '<button type="button" class="dg-link df-del" data-df="delete">Taslağı sil</button>' : ''}
    </aside>
  </div>
</div>`;
        const old = doc.getElementById('df-editor');
        if (old) old.outerHTML = html; else doc.body.insertAdjacentHTML('beforeend', html);
        const root = doc.getElementById('df-editor');
        root.addEventListener('click', onEditorClick);
        root.addEventListener('input', onEditorInput);
        root.addEventListener('change', onEditorChange);
    }
    function onEditorInput(e) {
        const ed = S.ed; if (!ed) return;
        const t = e.target, d = t.dataset;
        if (d.dfLine) {
            const k = ed.inv.kalemler[+d.i]; if (!k) return;
            k[d.dfLine] = (d.dfLine === 'miktar' || d.dfLine === 'birim_fiyat') ? (t.value === '' ? '' : num(t.value)) : t.value;
            ed.dirty = true;
            const cell = doc.querySelector(`[data-df-linetot="${d.i}"]`); if (cell) cell.textContent = ed.api.money(num(k.miktar) * num(k.birim_fiyat));
            updateTotals();
        } else if (d.dfF === 'fatura_no' || d.dfF === 'not_metni') { ed.inv[d.dfF] = t.value; ed.dirty = true; }
    }
    function updateTotals() {
        const ed = S.ed, box = doc.querySelector('#df-editor .df-totals'); if (!ed || !box) return;
        const t = totalsOf(ed.inv), m = ed.api.money;
        const vals = [t.ara_toplam, t.kdv_tutar, t.genel_toplam].concat(t.tevkifat_tutar ? [-t.tevkifat_tutar] : [], [t.tahsil_tutar]);
        box.querySelectorAll('b').forEach((b, i) => { if (vals[i] != null) b.textContent = vals[i] < 0 ? '−' + m(-vals[i]) : m(vals[i]); });
    }
    function onEditorChange(e) {
        const ed = S.ed; if (!ed) return;
        const t = e.target, d = t.dataset;
        if (d.dfF === 'fatura_tarihi') { ed.inv.fatura_tarihi = t.value || null; ed.dirty = true; return; }
        if (d.dfF === 'kdv_orani') { ed.inv.kdv_orani = num(t.value); ed.dirty = true; return renderEditor(); }
        if (d.dfF === 'tevkifat') { ed.inv.tevkifat = t.value; ed.dirty = true; return renderEditor(); }
        if (d.dfCari !== undefined) { setCari(t.value || null); }
    }
    async function setCari(id) {
        const ed = S.ed; if (!ed) return;
        ed.inv.cari_id = id;
        await saveLink(ed.inv.musteri_id, { cari_id: id });
        if (ed.inv.id) await persist(ed.inv, true); else renderEditor();
    }
    async function saveLink(musteriId, patch) {
        const api = S.ed ? S.ed.api : S.api;
        const cur = S.links.get(musteriId) || { musteri_id: musteriId, cari_id: null, kdv_orani: 20, tevkifat: '' };
        const rec = Object.assign({}, cur, patch, { musteri_id: musteriId, updated_at: new Date().toISOString() });
        const { data, error } = await api.sb().from('dagitim_fabrika_cari').upsert([rec], { onConflict: 'musteri_id' }).select();
        if (error) { api.notify('Cari eşleşmesi kaydedilemedi: ' + error.message, true); return; }
        S.links.set(musteriId, (data && data[0]) || rec);
    }
    // Faturayı kaydet (totals hesaplanır); quiet = bildirim gösterme
    async function persist(inv, quiet) {
        const api = S.ed ? S.ed.api : S.api;
        const kalemler = (inv.kalemler || []).map(k => ({ aciklama: String(k.aciklama || '').trim(), miktar: num(k.miktar), birim: String(k.birim || '').trim(), birim_fiyat: round2(num(k.birim_fiyat)) }))
            .filter(k => k.aciklama || k.birim_fiyat || k.miktar);
        const rec = Object.assign({
            musteri_id: inv.musteri_id, donem: inv.donem, durum: inv.durum, fatura_no: (inv.fatura_no || '').trim() || null,
            fatura_tarihi: inv.fatura_tarihi || null, kalemler, kdv_orani: num(inv.kdv_orani), tevkifat: inv.tevkifat || '',
            kaynak: inv.kaynak || null, not_metni: (inv.not_metni || '').trim() || null, cari_id: inv.cari_id || null,
            cari_fatura_id: inv.cari_fatura_id || null, cari_islendi_at: inv.cari_islendi_at || null, updated_at: new Date().toISOString()
        }, totalsOf({ kalemler, kdv_orani: inv.kdv_orani, tevkifat: inv.tevkifat }));
        const { data, error } = await api.sb().from('dagitim_faturalari').upsert([rec], { onConflict: 'musteri_id,donem' }).select();
        if (error) { api.notify('Fatura kaydedilemedi: ' + error.message, true); return false; }
        const saved = (data && data[0]) || rec;
        S.invoices.set(ikey(saved.musteri_id, saved.donem), saved);
        if (S.ed && S.ed.inv.musteri_id === saved.musteri_id && S.ed.inv.donem === saved.donem) {
            S.ed.inv = JSON.parse(JSON.stringify(saved)); S.ed.dirty = false; renderEditor();
        }
        // Fabrikanın vergi varsayılanı
        const link = S.links.get(saved.musteri_id) || {};
        if (num(link.kdv_orani) !== num(saved.kdv_orani) || (link.tevkifat || '') !== (saved.tevkifat || '') || link.kdv_orani == null) await saveLink(saved.musteri_id, { kdv_orani: num(saved.kdv_orani), tevkifat: saved.tevkifat || '' });
        if (!quiet) api.notify('Fatura kaydedildi');
        return true;
    }
    function cariPayload(inv) {
        const api = S.ed.api;
        const t = totalsOf(inv);
        const note = [`Dağıtım faturası · ${S.ed.fabrika} · ${api.monthLabel(inv.donem)}`];
        if (t.tevkifat_tutar) note.push(`KDV tevkifatı ${inv.tevkifat}: −${api.money(t.tevkifat_tutar)} düşüldü`);
        if (inv.not_metni) note.push(inv.not_metni);
        return {
            fatura_tarihi: inv.fatura_tarihi || today(), fatura_no: inv.fatura_no || '', aciklama: note.join(' · '),
            toplam_tutar: -round2(t.tahsil_tutar),   // satış faturası: cari bize borçlanır (eksi)
            kalemler: (inv.kalemler || []).map(k => ({ aciklama: k.aciklama, miktar: num(k.miktar), birim_fiyat: Math.abs(num(k.birim_fiyat)), kdv_orani: num(inv.kdv_orani) }))
        };
    }
    async function postToCari(update) {
        const ed = S.ed; if (!ed || S.posting) return;
        S.posting = true;
        try { await postToCariOnce(update); } finally { S.posting = false; }
    }
    async function postToCariOnce(update) {
        const ed = S.ed; if (!ed) return;
        const { api, inv } = ed;
        if (ed.dirty && !(await persist(inv, true))) return;
        const cur = S.ed.inv;
        const cari = (S.cariler || []).find(c => String(c.id) === String(cur.cari_id));
        const t = totalsOf(cur);
        if (!window.confirm(`${cari ? cari.unvan : 'Seçili cari'} carisine ${api.money(t.tahsil_tutar)} tutarında satış faturası ${update ? 'güncellenecek' : 'yazılacak'}. Onaylıyor musun?`)) return;
        const sb = api.sb(), payload = cariPayload(cur);
        let res;
        if (update) res = await sb.from('cari_faturalar').update(Object.assign({ cari_id: cur.cari_id }, payload)).eq('id', cur.cari_fatura_id).select();
        else res = await sb.from('cari_faturalar').insert([Object.assign({ cari_id: cur.cari_id }, payload)]).select();
        if (res.error && /kalemler/i.test(res.error.message || '')) {
            const { kalemler, ...rest } = payload;
            res = update ? await sb.from('cari_faturalar').update(Object.assign({ cari_id: cur.cari_id }, rest)).eq('id', cur.cari_fatura_id).select() : await sb.from('cari_faturalar').insert([Object.assign({ cari_id: cur.cari_id }, rest)]).select();
        }
        if (res.error) { api.notify('Cari\'ye yazılamadı: ' + res.error.message, true); return; }
        const row = (res.data && res.data[0]) || {};
        cur.cari_fatura_id = String(row.id || cur.cari_fatura_id || '');
        cur.cari_islendi_at = new Date().toISOString();
        cur.kaynak = Object.assign({}, cur.kaynak || {}, { cari_post: { tutar: round2(t.tahsil_tutar), fatura_no: cur.fatura_no || '', tarih: cur.fatura_tarihi || '' } });
        await persist(cur, true);
        api.notify(update ? 'Cari kaydı güncellendi' : 'Cari\'ye satış faturası olarak işlendi');
    }
    // Durum değişikliği: kayıt başarısız olursa eski duruma dön
    async function setDurum(inv, durum) {
        if (S.saving) return false;
        const prev = inv.durum;
        inv.durum = durum; S.saving = true;
        try {
            const ok = await persist(inv);
            if (!ok) { inv.durum = prev; renderEditor(); }
            return ok;
        } finally { S.saving = false; }
    }
    async function onEditorClick(e) {
        const b = e.target.closest('button'); if (!b || !S.ed) return;
        const ed = S.ed, inv = ed.inv, act = b.dataset.df;
        switch (act) {
            case 'close': return closeEditor();
            case 'goto-prices': { const api = ed.api; closeEditor(); if (!S.ed) api.setTab('fiyat'); return undefined; }
            case 'save': return persist(inv);
            case 'add-line': inv.kalemler.push({ aciklama: '', miktar: 1, birim: 'Adet', birim_fiyat: 0 }); ed.dirty = true; renderEditor();
                { const last = doc.querySelectorAll('#df-editor [data-df-line="aciklama"]'); if (last.length) last[last.length - 1].focus(); } return undefined;
            case 'del-line': inv.kalemler.splice(+b.dataset.i, 1); ed.dirty = true; return renderEditor();
            case 'regen':
                if (inv.kalemler.length && !window.confirm('Kalemler dağıtım analizine göre yeniden oluşturulacak; elle eklediğin kalemler silinir. Devam edilsin mi?')) return undefined;
                ed.snap = snapshotOf(factoryRows(ed.api, inv.musteri_id, inv.donem));
                inv.kalemler = defaultLines(factoryRows(ed.api, inv.musteri_id, inv.donem), inv.donem, ed.api.monthLabel); inv.kaynak = Object.assign({}, ed.snap, inv.kaynak && inv.kaynak.cari_post ? { cari_post: inv.kaynak.cari_post } : {}); ed.dirty = true; return renderEditor();
            case 'mark-kesildi':
                if (!inv.kalemler.length || !totalsOf(inv).ara_toplam) { ed.api.notify('Fatura tutarı sıfır. Önce kalem ve fiyat girin.', true); return undefined; }
                if (!inv.fatura_tarihi) inv.fatura_tarihi = today();
                return setDurum(inv, 'kesildi');
            case 'mark-tahsil': return setDurum(inv, 'tahsil');
            case 'mark-taslak':
                if (inv.cari_fatura_id && !window.confirm('Bu fatura Cari\'ye işlenmiş. Taslağa almak cari kaydını değiştirmez; değişiklikten sonra “Cari kaydını güncelle” ile güncelleyebilirsin. Devam edilsin mi?')) return undefined;
                return setDurum(inv, 'taslak');
            case 'cari-suggest': return setCari(b.dataset.id);
            case 'cari-post': return postToCari(false);
            case 'cari-update': return postToCari(true);
            case 'print': return ed.api.printHtml(invoiceHtml(ed));
            case 'delete': {
                if (!window.confirm(inv.cari_fatura_id
                    ? 'Bu fatura daha önce Cari\'ye işlenmiş. Taslak silinir ama carideki satış faturası kalır; gerekirse Cariler ekranından sil. Devam edilsin mi?'
                    : 'Bu taslak fatura silinsin mi? (Dağıtım verisi etkilenmez.)')) return undefined;
                const { error } = await ed.api.sb().from('dagitim_faturalari').delete().eq('id', inv.id);
                if (error) { ed.api.notify('Silinemedi: ' + error.message, true); return undefined; }
                S.invoices.delete(ikey(inv.musteri_id, inv.donem)); ed.api.notify('Taslak silindi'); return closeEditor(true);
            }
        }
        return undefined;
    }

    // ---------------- Fatura çıktısı ----------------
    function invoiceHtml(ed) {
        const { api, inv } = ed; const { esc, money, fmt, monthLabel } = api;
        const t = totalsOf(inv);
        const co = window.CompanyBranding && window.CompanyBranding.currentCompany;
        const cari = (S.cariler || []).find(c => String(c.id) === String(inv.cari_id));
        const snap = inv.kaynak && inv.kaynak.plates ? inv.kaynak : ed.snap;
        const exk = (core.EXTRA_KEYS || []).filter(k => snap && snap.ek && snap.ek[k]);
        const title = inv.durum === 'taslak' ? 'Fatura taslağı' : 'Fatura dökümü';
        return `<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8"><title>${esc(title)} — ${esc(ed.fabrika)} ${esc(monthLabel(inv.donem))}</title><style>
@page{size:A4 portrait;margin:14mm}*{box-sizing:border-box}
body{font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#0f172a;font-size:12px;line-height:1.45;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #0f172a;padding-bottom:12px;margin-bottom:16px}
h1{margin:0;font-size:22px;font-weight:800}.brand{font-size:16px;font-weight:800;color:#ff6b4a;text-align:right}
.brand small{display:block;color:#64748b;font-weight:500;font-size:11px}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px}
.box{background:#f1f5f9;border-radius:10px;padding:10px 12px}.box small{display:block;color:#64748b;font-size:10.5px;font-weight:600;text-transform:uppercase;letter-spacing:.04em}
.box b{font-size:14px}.box div{margin-top:2px}
table{width:100%;border-collapse:separate;border-spacing:0;font-variant-numeric:tabular-nums}
th,td{padding:7px 9px;border-bottom:1px solid #e2e8f0;text-align:right}th{background:#f1f5f9;color:#475569;font-size:10.5px;font-weight:700}
th:first-child,td:first-child{text-align:left}th:first-child{border-top-left-radius:8px}th:last-child{border-top-right-radius:8px}
.tot{margin-left:auto;width:320px;margin-top:12px}.tot div{display:flex;justify-content:space-between;padding:5px 9px}
.tot .g{background:#0f172a;color:#fff;border-radius:8px;font-size:14px;font-weight:800;margin-top:4px}
.note{margin-top:16px;padding:10px 12px;background:#f8fafc;border-left:3px solid #ff6b4a;border-radius:6px;white-space:pre-wrap}
.ek{break-before:page}.ek h2{font-size:16px;margin:0 0 4px}.ek p{margin:0 0 10px;color:#475569}
tfoot td{font-weight:800;background:#0f172a;color:#fff;border:none}tfoot{display:table-row-group}
.foot{margin-top:18px;color:#94a3b8;font-size:10px}
</style></head><body>
<div class="top"><div><h1>${esc(title)}</h1><div>${esc(monthLabel(inv.donem))} hizmet bedeli</div></div>
<div class="brand">${co ? esc(co.name || co.shortName || '') : ''}<small>${[inv.fatura_no ? 'Fatura no: ' + esc(inv.fatura_no) : '', inv.fatura_tarihi ? esc(new Date(inv.fatura_tarihi).toLocaleDateString('tr-TR')) : ''].filter(Boolean).join(' · ')}</small></div></div>
<div class="meta">
  <div class="box"><small>Müşteri</small><b>${esc(cari ? cari.unvan : ed.fabrika)}</b>${cari ? `<div>${esc(ed.fabrika)}</div>` : ''}</div>
  <div class="box"><small>Dönem</small><b>${esc(monthLabel(inv.donem))}</b><div>${fmt(snap.tek)} tek · ${fmt(snap.vardiya)} vardiya · ${snap.plates.length} araç</div></div>
</div>
<table><thead><tr><th>Açıklama</th><th>Miktar</th><th>Birim</th><th>Birim fiyat</th><th>Tutar</th></tr></thead>
<tbody>${(inv.kalemler || []).map(k => `<tr><td>${esc(k.aciklama)}</td><td>${fmt(k.miktar)}</td><td>${esc(k.birim || '')}</td><td>${money(k.birim_fiyat)}</td><td>${money(num(k.miktar) * num(k.birim_fiyat))}</td></tr>`).join('')}</tbody></table>
<div class="tot"><div><span>Ara toplam</span><b>${money(t.ara_toplam)}</b></div><div><span>KDV %${fmt(inv.kdv_orani)}</span><b>${money(t.kdv_tutar)}</b></div>
<div><span>Genel toplam</span><b>${money(t.genel_toplam)}</b></div>${t.tevkifat_tutar ? `<div><span>KDV tevkifatı (${esc(inv.tevkifat)})</span><b>−${money(t.tevkifat_tutar)}</b></div>` : ''}
<div class="g"><span>Ödenecek tutar</span><b>${money(t.tahsil_tutar)}</b></div></div>
${inv.not_metni ? `<div class="note">${esc(inv.not_metni)}</div>` : ''}
<div class="foot">Bu belge hizmet dökümüdür; resmi e-fatura yerine geçmez.</div>
<section class="ek"><h2>Ek: Araç dökümü</h2><p>${esc(ed.fabrika)} · ${esc(monthLabel(inv.donem))}</p>
<table><thead><tr><th>Plaka</th><th>Tek</th><th>Vardiya</th>${exk.map(k => `<th>${esc(core.EXTRA_LABEL[k])}</th>`).join('')}</tr></thead>
<tbody>${snap.plates.map(p => `<tr><td><b>${esc(p.plaka)}</b></td><td>${fmt(p.tek)}</td><td>${fmt(p.vardiya)}</td>${exk.map(k => `<td>${fmt((p.ek || {})[k] || 0)}</td>`).join('')}</tr>`).join('')}</tbody>
<tfoot><tr><td>Toplam · ${snap.plates.length} araç</td><td>${fmt(snap.tek)}</td><td>${fmt(snap.vardiya)}</td>${exk.map(k => `<td>${fmt(snap.ek[k])}</td>`).join('')}</tr></tfoot></table></section>
</body></html>`;
    }

    function mountFatura(el, api) {
        el.addEventListener('click', e => {
            const b = e.target.closest('[data-df-open]'); if (!b) return;
            const [m, d] = b.dataset.dfOpen.split('|');
            openEditor(api, m, d);
        });
    }

    UI.registerTab({ id: 'fatura', label: 'Faturalar', mount: mountFatura, render: renderFatura, onData });
    window.DagitimFatura = { priceGaps, totalsOf, snapshotOf, defaultLines, tevRate, invoices: () => S.invoices, whenLoaded: () => S.loading || Promise.resolve() };
}());
