// Fabrikalar > Puantaj sil
// Bir fabrikanın puantaj kayıtlarını tarih aralığına göre listeler; tek tek ya da seçilenleri toplu siler.
// Yalnızca musteri_servis_puantaj tablosundan silinir; araç, fabrika, hakediş fiyatı ve cari kayıtlarına dokunulmaz.
(function () {
    'use strict';
    if (typeof window === 'undefined') return;
    const doc = document;
    const ID = 'ps-modal';
    const EK = [['cikis_8', '8 Çık.'], ['giris_2030', '20:30'], ['mesai', 'Mesai']];
    const GUN = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
    const S = { musteriler: [], musteriId: '', from: '', to: '', bolge: '', q: '', rows: [], plates: new Map(), selected: new Set(), loading: false, busy: false, backup: true, confirm: null, token: 0, err: '' };

    const sb = () => window.supabaseClient;
    const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const n = v => { const x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(x) ? x : 0; };
    const trDate = iso => { const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}.${m}.${y}`; };
    const weekday = iso => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return GUN[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };
    const ym = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const monthRange = key => { const [y, m] = key.split('-').map(Number); return [`${key}-01`, `${key}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`]; };
    const plateOf = r => S.plates.get(r.arac_id) || '(araç silinmiş)';
    function notify(msg, type) {
        try { if (window.Toast && window.Toast.show) { window.Toast.show(msg, type || 'info'); return; } } catch (e) { /* yoksay */ }
        if (type === 'error') window.alert(msg);
    }

    // Ekranda görünen (bölge + plaka aramasına uyan) kayıtlar
    function visible() {
        const q = S.q.trim().toLocaleUpperCase('tr-TR').replace(/\s+/g, '');
        return S.rows.filter(r => (!S.bolge || (r.bolge || '') === S.bolge) && (!q || plateOf(r).toLocaleUpperCase('tr-TR').replace(/\s+/g, '').includes(q)));
    }
    function totals(list) {
        const t = { kayit: list.length, gun: new Set(), arac: new Set(), vardiya: 0, tek: 0, ek: 0 };
        list.forEach(r => { t.gun.add(r.tarih); t.arac.add(r.arac_id); t.vardiya += n(r.vardiya); t.tek += n(r.tek); EK.forEach(([k]) => { t.ek += n(r[k]); }); });
        return t;
    }

    async function fetchAll(build) {
        const SIZE = 1000, out = [];
        for (let i = 0; ; i += SIZE) {
            const { data, error } = await build().range(i, i + SIZE - 1);
            if (error) throw error;
            out.push(...(data || []));
            if (!data || data.length < SIZE) return out;
        }
    }

    async function load() {
        const my = ++S.token;
        S.selected.clear(); S.confirm = null; S.err = '';
        if (!S.musteriId || !S.from || !S.to) { S.rows = []; render(); return; }
        if (S.to < S.from) { const t = S.to; S.to = S.from; S.from = t; }
        S.loading = true; render();
        try {
            const [rows, araclar] = await Promise.all([
                fetchAll(() => sb().from('musteri_servis_puantaj').select('*').eq('musteri_id', S.musteriId).gte('tarih', S.from).lte('tarih', S.to).order('tarih', { ascending: true }).order('id', { ascending: true })),
                S.plates.size ? Promise.resolve(null) : fetchAll(() => sb().from('araclar').select('id, plaka').order('id', { ascending: true }))
            ]);
            if (my !== S.token) return;
            if (araclar) araclar.forEach(a => S.plates.set(a.id, a.plaka));
            S.rows = rows.sort((a, b) => String(a.tarih).localeCompare(String(b.tarih)) || plateOf(a).localeCompare(plateOf(b), 'tr'));
            const bolgeler = new Set(S.rows.map(r => r.bolge || ''));
            if (S.bolge && !bolgeler.has(S.bolge)) S.bolge = '';
        } catch (e) {
            if (my !== S.token) return;
            S.rows = []; S.err = e.message || String(e);
        } finally {
            if (my === S.token) { S.loading = false; render(); }
        }
    }

    // ---------------- Görünüm ----------------
    // withFilters=false: filtre alanları yeniden çizilmez (plaka ararken yazılan kutu bozulmaz, seçimde gereksiz çizim olmaz)
    function render(withFilters = true) {
        const el = doc.getElementById(ID); if (!el) return;
        const body = el.querySelector('.ps-body');
        const vis = visible();
        const T = totals(vis);
        const sel = S.rows.filter(r => S.selected.has(r.id));
        const allOn = vis.length > 0 && vis.every(r => S.selected.has(r.id));
        const bolgeler = Array.from(new Set(S.rows.map(r => r.bolge || ''))).sort((a, b) => a.localeCompare(b, 'tr'));
        const fab = (S.musteriler.find(m => String(m.id) === String(S.musteriId)) || {}).ad || '';
        const now = new Date(), prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);

        if (withFilters) el.querySelector('.ps-filters').innerHTML = `
  <label class="ps-f ps-f-wide"><span>Fabrika</span><select data-ps="musteri">${S.musteriler.length ? '' : '<option>Yükleniyor…</option>'}${!S.musteriId ? '<option value="">— Fabrika seçin —</option>' : ''}${S.musteriler.map(m => `<option value="${esc(m.id)}" ${String(m.id) === String(S.musteriId) ? 'selected' : ''}>${esc(m.ad)}</option>`).join('')}</select></label>
  <label class="ps-f"><span>Başlangıç</span><input type="date" data-ps="from" value="${esc(S.from)}"></label>
  <label class="ps-f"><span>Bitiş</span><input type="date" data-ps="to" value="${esc(S.to)}"></label>
  <div class="ps-f"><span>Hızlı</span><div class="ps-quick"><button type="button" data-ps-month="${ym(prev)}">Geçen ay</button><button type="button" data-ps-month="${ym(now)}">Bu ay</button></div></div>
  <label class="ps-f"><span>Bölge</span><select data-ps="bolge"><option value="">Tümü</option>${bolgeler.map(b => `<option value="${esc(b)}" ${b === S.bolge ? 'selected' : ''}>${esc(b || '(boş)')}</option>`).join('')}</select></label>
  <label class="ps-f"><span>Plaka ara</span><input type="search" data-ps="q" value="${esc(S.q)}" placeholder="45 J…"></label>`;

        if (S.err) { body.innerHTML = `<div class="ps-empty is-error">Kayıtlar okunamadı: ${esc(S.err)}</div>`; footer(sel, fab); return; }
        if (!S.musteriId) { body.innerHTML = '<div class="ps-empty">Önce fabrika seçin.</div>'; footer(sel, fab); return; }
        if (S.loading) { body.innerHTML = '<div class="ps-empty">Kayıtlar yükleniyor…</div>'; footer(sel, fab); return; }
        if (!S.rows.length) { body.innerHTML = `<div class="ps-empty">${esc(fab)} için ${esc(trDate(S.from))} – ${esc(trDate(S.to))} arasında puantaj kaydı yok.</div>`; footer(sel, fab); return; }

        let lastDay = '';
        const rows = vis.map(r => {
            const first = r.tarih !== lastDay; lastDay = r.tarih;
            const ek = EK.map(([k]) => `<td class="num">${n(r[k]) ? n(r[k]) : '<span class="ps-z">–</span>'}</td>`).join('');
            return `<tr class="${S.selected.has(r.id) ? 'is-sel' : ''}${first ? ' is-first' : ''}">
  <td class="ps-ck"><input type="checkbox" data-ps-row="${esc(r.id)}" ${S.selected.has(r.id) ? 'checked' : ''} aria-label="${esc(plateOf(r))} ${esc(trDate(r.tarih))} seç"></td>
  <td>${first ? `<button type="button" class="ps-day" data-ps-day="${esc(r.tarih)}" title="Bu günün bütün kayıtlarını seç">${esc(trDate(r.tarih))} <small>${weekday(r.tarih)}</small></button>` : ''}</td>
  <td><b>${esc(plateOf(r))}</b></td>
  <td>${esc(r.bolge || '')}</td>
  <td class="num">${n(r.vardiya) || '<span class="ps-z">–</span>'}</td>
  <td class="num">${n(r.tek) || '<span class="ps-z">–</span>'}</td>
  ${ek}
  <td class="ps-act"><button type="button" class="ps-del1" data-ps-del="${esc(r.id)}" title="Bu kaydı sil" aria-label="${esc(plateOf(r))} ${esc(trDate(r.tarih))} kaydını sil">Sil</button></td>
</tr>`;
        }).join('');
        body.innerHTML = `
<div class="ps-sum"><span><b>${T.kayit}</b> kayıt</span><span><b>${T.gun.size}</b> gün</span><span><b>${T.arac.size}</b> araç</span><span><b>${T.vardiya}</b> vardiya</span><span><b>${T.tek}</b> tek</span>${T.ek ? `<span><b>${T.ek}</b> ek kalem</span>` : ''}${vis.length !== S.rows.length ? `<span class="ps-muted">(${S.rows.length} kayıttan filtreli)</span>` : ''}</div>
<div class="ps-table-wrap"><table class="ps-table">
  <thead><tr><th class="ps-ck"><input type="checkbox" data-ps-all ${allOn ? 'checked' : ''} aria-label="Listedekilerin hepsini seç"></th><th>Tarih</th><th>Plaka</th><th>Bölge</th><th class="num">Vardiya</th><th class="num">Tek</th>${EK.map(([, l]) => `<th class="num">${l}</th>`).join('')}<th></th></tr></thead>
  <tbody>${rows || `<tr><td colspan="${7 + EK.length}" class="ps-empty">Filtreye uyan kayıt yok.</td></tr>`}</tbody>
</table></div>`;
        const all = body.querySelector('[data-ps-all]');
        if (all && !allOn && vis.some(r => S.selected.has(r.id))) all.indeterminate = true;
        footer(sel, fab);
    }

    function footer(sel, fab) {
        const f = doc.querySelector(`#${ID} .ps-foot`); if (!f) return;
        const T = totals(sel);
        const big = sel.length >= 20;
        const visIds = new Set(visible().map(r => r.id));
        const hidden = sel.filter(r => !visIds.has(r.id)).length;
        if (S.confirm) {
            f.innerHTML = `<div class="ps-confirm" role="alert">
  <p><b>${T.kayit} kayıt silinecek</b> — ${esc(fab)} · ${T.gun.size} gün · ${T.arac.size} araç · ${T.vardiya} vardiya · ${T.tek} tek. ${hidden ? ` <b>${hidden} tanesi şu anki filtrede görünmüyor.</b>` : ''} Bu işlem geri alınamaz${S.backup ? '; silmeden önce CSV yedeği indirilecek' : ''}.</p>
  ${big ? '<label class="ps-type">Onaylamak için <b>SİL</b> yazın <input type="text" data-ps="confirm-text" autocomplete="off"></label>' : ''}
  <div class="ps-foot-btns"><button type="button" class="ps-btn" data-ps-act="cancel">Vazgeç</button><button type="button" class="ps-btn is-danger" data-ps-act="do-delete" ${big ? 'disabled' : ''}>${S.busy ? 'Siliniyor…' : 'Evet, sil'}</button></div>
</div>`;
            return;
        }
        f.innerHTML = `
  <label class="ps-backup"><input type="checkbox" data-ps="backup" ${S.backup ? 'checked' : ''}>Silmeden önce CSV yedeği indir</label>
  <div class="ps-foot-btns">
    ${sel.length ? `<button type="button" class="ps-btn" data-ps-act="clear">Seçimi temizle</button>` : ''}
    <button type="button" class="ps-btn is-danger" data-ps-act="ask" ${sel.length && !S.busy ? '' : 'disabled'}>${sel.length ? `Seçilen ${sel.length} kaydı sil` : 'Silmek için kayıt seçin'}</button>
  </div>`;
    }

    // ---------------- Silme ----------------
    function downloadBackup(list) {
        const fab = (S.musteriler.find(m => String(m.id) === String(S.musteriId)) || {}).ad || '';
        const cols = ['id', 'tarih', 'plaka', 'fabrika', 'bolge', 'vardiya', 'tek', 'cikis_8', 'giris_2030', 'mesai', 'gunluk_ucret', 'arac_id', 'musteri_id'];
        const cell = v => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
        const lines = [cols.join(';')].concat(list.map(r => cols.map(c => cell(c === 'plaka' ? plateOf(r) : c === 'fabrika' ? fab : r[c])).join(';')));
        const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const a = doc.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `puantaj-yedek-${fab.replace(/[^\wçğıöşüÇĞİÖŞÜ]+/g, '-').replace(/^-|-$/g, '')}-${S.from}_${S.to}.csv`;
        doc.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    async function remove(ids) {
        if (S.busy || !ids.length) return;
        const want = new Set(ids);
        const list = S.rows.filter(r => want.has(r.id));
        S.busy = true; render();
        let deleted = 0;
        try {
            if (S.backup) downloadBackup(list);
            // 100'lük paketler: uzun kimlik listeleri istek adresini aşmasın
            for (let i = 0; i < ids.length; i += 100) {
                const chunk = ids.slice(i, i + 100);
                const { data, error } = await sb().from('musteri_servis_puantaj').delete().in('id', chunk).select('id');
                if (error) throw error;
                const gone = new Set((data || []).map(x => x.id));
                deleted += gone.size;
                S.rows = S.rows.filter(r => !gone.has(r.id));
                gone.forEach(id => S.selected.delete(id));
            }
            const left = ids.length - deleted;
            if (left) notify(`${deleted} kayıt silindi, ${left} kayıt silinemedi (yetki ya da kayıt zaten yok). Liste yenilendi.`, 'error');
            else notify(`${deleted} puantaj kaydı silindi.`, 'success');
        } catch (e) {
            notify(`Silme yarıda kaldı: ${e.message || e}. ${deleted} kayıt silindi; liste yenileniyor.`, 'error');
        } finally {
            S.busy = false; S.confirm = null;
            if (deleted && typeof window.refreshAllModules === 'function') { try { window.refreshAllModules(); } catch (e) { /* yoksay */ } }
            await load();
        }
    }

    // ---------------- Olaylar ----------------
    function onClick(e) {
        const t = e.target;
        if (t.closest('[data-ps-close]') || t === doc.getElementById(ID)) { close(); return; }
        const b = t.closest('button'); if (!b) return;
        const d = b.dataset;
        if (d.psMonth) { [S.from, S.to] = monthRange(d.psMonth); load(); return; }
        if (d.psDay) {
            const day = visible().filter(r => r.tarih === d.psDay);
            const on = day.every(r => S.selected.has(r.id));
            day.forEach(r => (on ? S.selected.delete(r.id) : S.selected.add(r.id)));
            render(false); return;
        }
        if (d.psDel) {
            const r = S.rows.find(x => String(x.id) === d.psDel); if (!r) return;
            if (!window.confirm(`${plateOf(r)} · ${trDate(r.tarih)} puantaj kaydı silinsin mi?\n(Vardiya ${n(r.vardiya)}, Tek ${n(r.tek)})`)) return;
            remove([r.id]); return;
        }
        if (d.psAct === 'clear') { S.selected.clear(); render(false); return; }
        if (d.psAct === 'ask') { S.confirm = true; render(false); const i = doc.querySelector(`#${ID} [data-ps="confirm-text"]`); if (i) i.focus(); return; }
        if (d.psAct === 'cancel') { S.confirm = null; render(false); return; }
        if (d.psAct === 'do-delete') { remove(S.rows.filter(r => S.selected.has(r.id)).map(r => r.id)); }
    }
    function onChange(e) {
        const t = e.target, k = t.dataset.ps;
        if (t.dataset.psRow) { const r = S.rows.find(x => String(x.id) === t.dataset.psRow); if (r) { t.checked ? S.selected.add(r.id) : S.selected.delete(r.id); render(false); } return; }
        if (t.dataset.psAll !== undefined) { visible().forEach(r => (t.checked ? S.selected.add(r.id) : S.selected.delete(r.id))); render(false); return; }
        if (k === 'musteri') { S.musteriId = t.value; S.bolge = ''; load(); }
        else if (k === 'from' || k === 'to') { S[k] = t.value; load(); }
        else if (k === 'bolge') { S.bolge = t.value; render(false); }
        else if (k === 'backup') { S.backup = t.checked; }
    }
    function onInput(e) {
        const t = e.target;
        if (t.dataset.ps === 'q') {
            S.q = t.value; render(false);
        } else if (t.dataset.ps === 'confirm-text') {
            const btn = doc.querySelector(`#${ID} [data-ps-act="do-delete"]`);
            if (btn) btn.disabled = t.value.trim().toLocaleUpperCase('tr-TR') !== 'SİL';
        }
    }
    function onKey(e) { if (e.key === 'Escape' && !S.busy) close(); }

    function close() {
        if (S.busy) return;
        const el = doc.getElementById(ID); if (el) el.remove();
        doc.removeEventListener('keydown', onKey);
        S.token++;
    }

    window.openPuantajSil = async function (musteriId) {
        close();
        const el = doc.createElement('div');
        el.id = ID; el.className = 'ps-overlay';
        el.innerHTML = `<div class="ps-sheet" role="dialog" aria-modal="true" aria-labelledby="ps-title">
  <header class="ps-head"><div><h2 id="ps-title">Puantaj sil</h2><p>Fabrika ve tarih aralığı seçin; kayıtları tek tek ya da seçerek toplu silin. Araç, fabrika ve fiyat kayıtları değişmez.</p></div><button type="button" class="ps-x" data-ps-close aria-label="Kapat">×</button></header>
  <div class="ps-filters"></div>
  <div class="ps-body"></div>
  <footer class="ps-foot"></footer>
</div>`;
        doc.body.appendChild(el);
        el.addEventListener('click', onClick);
        el.addEventListener('change', onChange);
        el.addEventListener('input', onInput);
        doc.addEventListener('keydown', onKey);
        S.rows = []; S.selected.clear(); S.confirm = null; S.q = ''; S.bolge = ''; S.err = '';
        if (musteriId) S.musteriId = String(musteriId);
        if (!S.from || !S.to) { const p = new Date(); [S.from, S.to] = monthRange(ym(new Date(p.getFullYear(), p.getMonth() - 1, 1))); }
        render();
        try {
            const { data, error } = await sb().from('musteriler').select('id, ad').order('ad', { ascending: true });
            if (error) throw error;
            S.musteriler = (data || []).slice().sort((a, b) => String(a.ad).localeCompare(String(b.ad), 'tr'));
        } catch (e) { S.err = 'Fabrikalar okunamadı: ' + (e.message || e); render(); return; }
        if (doc.getElementById(ID)) load();
    };
}());
