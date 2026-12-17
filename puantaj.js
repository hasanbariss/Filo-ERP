const urlParams = new URLSearchParams(window.location.search);
const musteriId = urlParams.get('musteri_id');
const monthStr = urlParams.get('ay'); // 'YYYY-MM'
const urlBolge = urlParams.get('bolge') || ''; // opsiyonel bölge param

let isolatedGridData = [];
let isolatedAraclar = [];
let isolatedKayitlar = [];
let kayitlarMap = {}; // Global O(1) lookup: aracId_tarih_field -> value

async function initPuantaj() {
    try {
        if (!window.supabaseClient) throw new Error("SupabaseClient tanımsız! config.js yüklenemedi.");
        if (!musteriId || !monthStr) {
            const hTitle = document.getElementById('header-title');
            const hSub = document.getElementById('header-subtitle');
            if (hTitle) hTitle.textContent = "Hata: Eksik Parametre";
            if (hSub) hSub.textContent = "Lütfen pencereyi kapatıp tekrar açın.";
            return;
        }

        const [year, mStr] = monthStr.split('-');
        const ay = parseInt(mStr, 10);
        const months = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

        // 1. Parallelize data fetching for lightning fast initial load
        const [musteriRes, tanimRes] = await Promise.all([
            window.supabaseClient.from('musteriler').select('ad').eq('id', musteriId).single(),
            window.supabaseClient.from('musteri_arac_tanimlari')
                .select('*, araclar(id, plaka, mulkiyet_durumu)')
                .eq('musteri_id', musteriId)
        ]);

        const musteriAdi = musteriRes.data ? musteriRes.data.ad : 'Bilinmeyen Müşteri';
        document.getElementById('header-title').textContent = musteriAdi;
        document.title = `${musteriAdi} · ${months[ay - 1]} ${year} · Servis Puantajı`;
        document.getElementById('header-subtitle').textContent = `${months[ay - 1]} ${year} Dönemi`;

        if (document.getElementById('filter-donem')) {
            document.getElementById('filter-donem').value = monthStr;
        }

        await loadGridData(tanimRes.data, musteriAdi);
        
        if (typeof window.filterPuantaj === 'function') {
            window.filterPuantaj();
        }
    } catch (e) {
        alert("Init Hatası: " + e.message + "\nStack: " + e.stack);
    }
}

async function loadGridData(tanimlar, musteriAdi) {
    const thead = document.getElementById('excel-thead');
    const tbody = document.getElementById('excel-tbody');

    try {
        const [year, mStr] = monthStr.split('-');
        const ay = parseInt(mStr, 10);
        const daysInMonth = new Date(year, ay, 0).getDate();
        const startDate = `${year}-${String(ay).padStart(2, '0')}-01`;
        const endDate = `${year}-${String(ay).padStart(2, '0')}-${daysInMonth}`;

        if (!tanimlar || tanimlar.length === 0) {
            tbody.innerHTML = '<tr><td colspan="33" class="p-8 text-center text-slate-500 font-medium">Bu müşteriye tanımlı araç bulunamadı.</td></tr>';
            return;
        }

        // Tüm kayıtları çek — bölge filtresi DB seviyesinde değil, client-side yapılır
        // Böylece dropdown değişince yeni sorgu atmadan anında filtrele
        const { data: qKayitlar, error: kayitErr } = await window.supabaseClient
            .from('musteri_servis_puantaj')
            .select('*')
            .eq('musteri_id', musteriId)
            .gte('tarih', startDate)
            .lte('tarih', endDate);

        if (kayitErr) throw kayitErr;
        isolatedKayitlar = qKayitlar || [];

        const isDikkan = musteriAdi.toLowerCase().includes('dikkan');

        // 2. O(1) Indexing for records
        kayitlarMap = {};
        isolatedKayitlar.forEach(k => {
            let b = k.bolge || (isDikkan ? 'İzmir' : 'Manisa');
            if (isDikkan) b = 'İzmir';
            kayitlarMap[`${k.arac_id}_${k.tarih}_${b}_vardiya`]    = (k.vardiya === 0 || k.vardiya === '0') ? '' : (k.vardiya || '');
            kayitlarMap[`${k.arac_id}_${k.tarih}_${b}_tek`]        = (k.tek === 0 || k.tek === '0') ? '' : (k.tek || '');
            kayitlarMap[`${k.arac_id}_${k.tarih}_${b}_cikis_8`]   = (k.cikis_8 === 0 || k.cikis_8 === '0') ? '' : (k.cikis_8 || '');
            kayitlarMap[`${k.arac_id}_${k.tarih}_${b}_giris_2030`] = (k.giris_2030 === 0 || k.giris_2030 === '0') ? '' : (k.giris_2030 || '');
            kayitlarMap[`${k.arac_id}_${k.tarih}_${b}_mesai`]      = (k.mesai === 0 || k.mesai === '0') ? '' : (k.mesai || '');
            kayitlarMap[`${k.arac_id}_${k.tarih}_${b}_id`]         = k.id;
            kayitlarMap[`${k.arac_id}_${k.tarih}_${b}_bolge`]      = b;
            
            if (isDikkan) k.bolge = 'İzmir';
        });

        // ⭐ Gruplama: arac_id + bolge kombinasyonu — aynı plaka İzmir ve Manisa için ayrı satır
        const seenKeys = new Set();
        isolatedAraclar = [];
        for (const t of tanimlar) {
            // Supabase object or array normalization handling
            const aracObj = Array.isArray(t.araclar) ? t.araclar[0] : t.araclar;
            
            if (aracObj && aracObj.id) {
                // Bu araç için kac farkli bolge var?
                const aracBolgeler = [...new Set(
                    isolatedKayitlar
                        .filter(k => k.arac_id === aracObj.id)
                        .map(k => k.bolge || (isDikkan ? 'İzmir' : 'Manisa'))
                )];
                // Kaydı olmayan ama tanimda olan araçlar için en az bir satır goster
                if (aracBolgeler.length === 0) aracBolgeler.push(isDikkan ? 'İzmir' : 'Manisa');
                for (const bolge of aracBolgeler) {
                    const key = `${aracObj.id}|${bolge}`;
                    if (!seenKeys.has(key)) {
                        seenKeys.add(key);
                        isolatedAraclar.push({
                            id:      aracObj.id,
                            plaka:   aracObj.plaka,
                            mulkiyet: aracObj.mulkiyet_durumu,
                            bolge:   bolge
                        });
                    }
                }
            }
        }

        // Araçlar plakaya göre sıralı gösterilir
        isolatedAraclar.sort((x, y) => String(x.plaka).localeCompare(String(y.plaka), 'tr') || String(x.bolge).localeCompare(String(y.bolge), 'tr'));

        // Build THEAD — gün numarası + haftanın günü; hafta sonu ve bugün işaretli
        const GUN_KISA = ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'];
        const now = new Date();
        const dayCls = [''];
        let thHtml = `<tr>
            <th class="pe-h-plate">Plaka</th>
            <th class="pe-h-kind">Tür</th>`;
        for (let i = 1; i <= daysInMonth; i++) {
            const d = new Date(year, ay - 1, i);
            const we = d.getDay() === 0 || d.getDay() === 6;
            const today = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
            dayCls[i] = (we ? ' we' : '') + (today ? ' today' : '');
            thHtml += `<th class="pe-h-day${dayCls[i]}"><span>${i}</span><small>${GUN_KISA[d.getDay()]}</small></th>`;
        }
        thHtml += `<th class="pe-h-tot">Top.</th></tr>`;
        thead.innerHTML = thHtml;

        let tblHtml = '';
        isolatedGridData = [];
        
        // 3. Performance Optimization: Inline Calculations
        // Using arrays for column totals (Day 1 to 31)
        const colV  = new Array(daysInMonth + 1).fill(0);
        const colT  = new Array(daysInMonth + 1).fill(0);
        const colC8 = new Array(daysInMonth + 1).fill(0); // 8 Çıkışı
        const colG2 = new Array(daysInMonth + 1).fill(0); // 20:30 Girişi
        const colM  = new Array(daysInMonth + 1).fill(0);

        const multiRegion = new Set(isolatedAraclar.map(a => a.bolge)).size > 1;
        isolatedAraclar.forEach((arac, index) => {
            const rowClass = 'pe-veh' + (index % 2 ? ' pe-alt' : '');
            const rowSpan = isDikkan ? 5 : 2;
            let rowVardiyaTotal = 0, rowTekTotal = 0, rowCikis8Total = 0, rowGiris2030Total = 0, rowMesaiTotal = 0;

            // Pre-calculate visibility and filter
            const hasDataInMonth = isolatedKayitlar.some(k => k.arac_id === arac.id && k.bolge === arac.bolge && (Boolean(k.vardiya) || Boolean(k.tek)));
            const dataStr = hasDataInMonth ? 'true' : 'false';
            const aracBolge = arac.bolge; // ⭐ Artık objeden geliyor

            // Plaka altı: mülkiyet ve (birden çok bölge varsa) bölge
            const mk = String(arac.mulkiyet || '').toLocaleLowerCase('tr-TR');
            const metaTxt = [mk ? mk.charAt(0).toLocaleUpperCase('tr-TR') + mk.slice(1) : '', multiRegion ? aracBolge : ''].filter(Boolean).join(' · ');
            const bolgeBadge = metaTxt ? `<small class="pe-plate-meta">${metaTxt}</small>` : '';

            // --- VARDİYA ROW ---
            let vRow = `<tr class="${rowClass} pe-first" data-arac-id="${arac.id}" data-has-data="${dataStr}" data-bolge="${aracBolge}">
                <td class="sticky-col pe-plate" rowspan="${rowSpan}"><b>${arac.plaka}</b>${bolgeBadge}</td>
                <td class="pe-kind pe-k-n">Vardiya</td>`;

            for (let i = 1; i <= daysInMonth; i++) {
                const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
                const tempVal = kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_vardiya`];
                const safeVal = (tempVal === 0 || tempVal === '0' || !tempVal) ? '' : String(tempVal);
                if (safeVal !== '' && !isNaN(parseInt(safeVal))) {
                    const vNum = parseInt(safeVal);
                    rowVardiyaTotal += vNum;
                    colV[i] += vNum;
                }

                isolatedGridData.push({ id: kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_id`], arac_id: arac.id, tarih: dateCode, field: 'vardiya', bolge: aracBolge, val_original: safeVal, val_new: safeVal });

                const uv = safeVal.toUpperCase();
                let cellClass = (uv === 'X') ? 'cell-x' : (uv === 'R' ? 'cell-r' : ((uv === 'İ' || uv === 'I') ? 'cell-i' : ''));
                vRow += `<td class="${cellClass}${dayCls[i]}"><input type="text" id="cell-${arac.id}-${aracBolge}-${dateCode}-vardiya" value="${safeVal}" class="puantaj-input uppercase" onchange="window.excelInputChanged('${arac.id}', 'vardiya', ${i}, '${aracBolge}')"></td>`;
            }
            vRow += `<td class="pe-rtot pe-c-indigo" id="total-${arac.id}-${aracBolge}-vardiya">${rowVardiyaTotal}</td></tr>`;
            tblHtml += vRow;

            // --- TEK ROW ---
            let tRow = `<tr class="${rowClass}" data-arac-id="${arac.id}" data-has-data="${dataStr}" data-bolge="${aracBolge}">
                <td class="pe-kind pe-k-n">Tek Sefer</td>`;

            for (let i = 1; i <= daysInMonth; i++) {
                const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
                const tempVal = kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_tek`];
                const safeVal = (tempVal === 0 || tempVal === '0' || !tempVal) ? '' : String(tempVal);
                if (safeVal !== '' && !isNaN(parseInt(safeVal))) {
                    const tNum = parseInt(safeVal);
                    rowTekTotal += tNum;
                    colT[i] += tNum;
                }

                isolatedGridData.push({ id: kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_id`], arac_id: arac.id, tarih: dateCode, field: 'tek', bolge: aracBolge, val_original: safeVal, val_new: safeVal });

                const uv = safeVal.toUpperCase();
                let cellClass = (uv === 'X') ? 'cell-x' : (uv === 'R' ? 'cell-r' : ((uv === 'İ' || uv === 'I') ? 'cell-i' : ''));
                tRow += `<td class="${cellClass}${dayCls[i]}"><input type="text" id="cell-${arac.id}-${aracBolge}-${dateCode}-tek" value="${safeVal}" class="puantaj-input uppercase" onchange="window.excelInputChanged('${arac.id}', 'tek', ${i}, '${aracBolge}')"></td>`;
            }
            tRow += `<td class="pe-rtot pe-c-orange" id="total-${arac.id}-${aracBolge}-tek">${rowTekTotal}</td></tr>`;
            tblHtml += tRow;

            if (isDikkan) {
                // --- 8 ÇIKIŞI ROW ---
                let c8Row = `<tr class="${rowClass}" data-arac-id="${arac.id}" data-has-data="${dataStr}" data-bolge="${aracBolge}">
                    <td class="pe-kind pe-k-c8">8 Çıkışı</td>`;
                for (let i = 1; i <= daysInMonth; i++) {
                    const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
                    const val = kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_cikis_8`];
                    const safeVal = (val === 0 || val === '0' || !val) ? '' : String(val);
                    if (safeVal !== '' && !isNaN(parseInt(safeVal))) { const n = parseInt(safeVal); rowCikis8Total += n; colC8[i] += n; }
                    isolatedGridData.push({ id: kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_id`], arac_id: arac.id, tarih: dateCode, field: 'cikis_8', bolge: aracBolge, val_original: safeVal, val_new: safeVal });
                    c8Row += `<td class="pe-x${dayCls[i]}"><input type="text" id="cell-${arac.id}-${aracBolge}-${dateCode}-cikis_8" value="${safeVal}" class="puantaj-input uppercase" onchange="window.excelInputChanged('${arac.id}', 'cikis_8', ${i}, '${aracBolge}')"></td>`;
                }
                c8Row += `<td class="pe-rtot pe-c-amber" id="total-${arac.id}-${aracBolge}-cikis_8">${rowCikis8Total}</td></tr>`;
                tblHtml += c8Row;

                // --- 20:30 GİRİŞİ ROW ---
                let g2Row = `<tr class="${rowClass}" data-arac-id="${arac.id}" data-has-data="${dataStr}" data-bolge="${aracBolge}">
                    <td class="pe-kind pe-k-g2">20:30 Giriş</td>`;
                for (let i = 1; i <= daysInMonth; i++) {
                    const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
                    const val = kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_giris_2030`];
                    const safeVal = (val === 0 || val === '0' || !val) ? '' : String(val);
                    if (safeVal !== '' && !isNaN(parseInt(safeVal))) { const n = parseInt(safeVal); rowGiris2030Total += n; colG2[i] += n; }
                    isolatedGridData.push({ id: kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_id`], arac_id: arac.id, tarih: dateCode, field: 'giris_2030', bolge: aracBolge, val_original: safeVal, val_new: safeVal });
                    g2Row += `<td class="pe-x${dayCls[i]}"><input type="text" id="cell-${arac.id}-${aracBolge}-${dateCode}-giris_2030" value="${safeVal}" class="puantaj-input uppercase" onchange="window.excelInputChanged('${arac.id}', 'giris_2030', ${i}, '${aracBolge}')"></td>`;
                }
                g2Row += `<td class="pe-rtot pe-c-purple" id="total-${arac.id}-${aracBolge}-giris_2030">${rowGiris2030Total}</td></tr>`;
                tblHtml += g2Row;

                // --- MESAİ ROW ---
                let mRow = `<tr class="${rowClass}" data-arac-id="${arac.id}" data-has-data="${dataStr}" data-bolge="${aracBolge}">
                    <td class="pe-kind pe-k-n">Mesai</td>`;
                for (let i = 1; i <= daysInMonth; i++) {
                    const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
                    const val = kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_mesai`];
                    const safeVal = (val === 0 || val === '0' || !val) ? '' : String(val);
                    if (safeVal !== '' && !isNaN(parseInt(safeVal))) { const mNum = parseInt(safeVal); rowMesaiTotal += mNum; colM[i] += mNum; }
                    isolatedGridData.push({ id: kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_id`], arac_id: arac.id, tarih: dateCode, field: 'mesai', bolge: aracBolge, val_original: safeVal, val_new: safeVal });
                    mRow += `<td class="pe-x${dayCls[i]}"><input type="text" id="cell-${arac.id}-${aracBolge}-${dateCode}-mesai" value="${safeVal}" class="puantaj-input uppercase" onchange="window.excelInputChanged('${arac.id}', 'mesai', ${i}, '${aracBolge}')"></td>`;
                }
                mRow += `<td class="pe-rtot pe-c-cyan" id="total-${arac.id}-${aracBolge}-mesai">${rowMesaiTotal}</td></tr>`;
                tblHtml += mRow;
            }
        });

        // 4. Final Totals Generation (O(1) from arrays)
        let sumV = 0, sumT = 0, sumC8 = 0, sumG2 = 0, sumM = 0;
        let vSumRow = `<tr class="total-row pe-sum"><td colspan="2" class="pe-sum-l">Vardiya Top.:</td>`;
        for (let i = 1; i <= daysInMonth; i++) { vSumRow += `<td class="pe-sum-d${dayCls[i]}" id="coltotal-vardiya-${i}">${colV[i]}</td>`; sumV += colV[i]; }
        vSumRow += `<td class="pe-rtot pe-c-indigo" id="grandtotal-vardiya">${sumV}</td></tr>`;
        
        let tSumRow = `<tr class="total-row pe-sum"><td colspan="2" class="pe-sum-l">Tek Sefer Top.:</td>`;
        for (let i = 1; i <= daysInMonth; i++) { tSumRow += `<td class="pe-sum-d${dayCls[i]}" id="coltotal-tek-${i}">${colT[i]}</td>`; sumT += colT[i]; }
        tSumRow += `<td class="pe-rtot pe-c-orange" id="grandtotal-tek">${sumT}</td></tr>`;

        // Dikkan'a özel Toplam satırları
        let c8SumRow = '';
        let g2SumRow = '';
        if (isDikkan) {
            c8SumRow = `<tr class="total-row pe-sum"><td colspan="2" class="pe-sum-l">8 Çıkışı Top.:</td>`;
            for (let i = 1; i <= daysInMonth; i++) { c8SumRow += `<td class="pe-sum-d${dayCls[i]}" id="coltotal-cikis8-${i}">${colC8[i]}</td>`; sumC8 += colC8[i]; }
            c8SumRow += `<td class="pe-rtot pe-c-amber" id="grandtotal-cikis8">${sumC8}</td></tr>`;

            g2SumRow = `<tr class="total-row pe-sum"><td colspan="2" class="pe-sum-l">20:30 Giriş Top.:</td>`;
            for (let i = 1; i <= daysInMonth; i++) { g2SumRow += `<td class="pe-sum-d${dayCls[i]}" id="coltotal-giris2030-${i}">${colG2[i]}</td>`; sumG2 += colG2[i]; }
            g2SumRow += `<td class="pe-rtot pe-c-purple" id="grandtotal-giris2030">${sumG2}</td></tr>`;
        }

        let gSumRow = `<tr class="total-row pe-grand"><td colspan="2" class="pe-sum-l">Genel Toplam:</td>`;
        for (let i = 1; i <= daysInMonth; i++) { gSumRow += `<td class="pe-sum-d${dayCls[i]}" id="geneltotal-col-${i}">${colV[i] + colT[i] + colC8[i] + colG2[i] + colM[i]}</td>`; sumM += colM[i]; }
        gSumRow += `<td class="pe-rtot" id="geneltotal-grand">${sumV + sumT + sumC8 + sumG2 + sumM}</td></tr>`;

        tbody.innerHTML = tblHtml + vSumRow + tSumRow + c8SumRow + g2SumRow + gSumRow;

        // ⭐ Plaka Filtresi: filter-arac dropdown'ını doldur
        const filterAracDropdown = document.getElementById('filter-arac-dropdown');
        if (filterAracDropdown) {
            const hiddenInput = document.getElementById('filter-arac');
            const searchInput = document.getElementById('filter-arac-input');
            const currentVal = hiddenInput ? hiddenInput.value : 'ALL';

            let htmlStr = `<div class="arac-option px-4 py-2.5 text-[10px] font-black text-indigo-600 uppercase tracking-widest cursor-pointer hover:bg-slate-50 border-b border-slate-100 transition-colors" data-plaka="" onclick="window.selectAracFilter('ALL', '')">TÜM ARAÇLAR</div>`;
            const seenPlates = new Set();
            isolatedAraclar.forEach(arac => {
                if (!seenPlates.has(arac.id)) {
                    seenPlates.add(arac.id);
                    htmlStr += `<div class="arac-option px-4 py-2 text-[10px] font-bold text-slate-600 uppercase cursor-pointer hover:bg-slate-50 hover:text-indigo-600 border-b border-slate-50 transition-colors" data-plaka="${arac.plaka}" onclick="window.selectAracFilter('${arac.id}', '${arac.plaka}')">${arac.plaka}</div>`;
                }
            });
            filterAracDropdown.innerHTML = htmlStr;

            // Eski seçimi geri yazdırma / input update
            if (currentVal && currentVal !== 'ALL') {
                const ar = isolatedAraclar.find(a => a.id.toString() === currentVal);
                if (ar && searchInput) {
                    searchInput.value = ar.plaka;
                }
            }
        }

        // Final Top Summary
        if (document.getElementById('summary-vardiya')) document.getElementById('summary-vardiya').textContent = sumV;
        if (document.getElementById('summary-tek'))     document.getElementById('summary-tek').textContent = sumT;
        if (document.getElementById('summary-genel'))   document.getElementById('summary-genel').textContent = sumV + sumT + sumC8 + sumG2 + sumM;
        if (document.getElementById('summary-arac'))    document.getElementById('summary-arac').textContent = new Set(isolatedKayitlar.map(k => k.arac_id)).size;
        updateDirtyBadge();

        if(window.lucide) window.lucide.createIcons();
    } catch (e) {
        console.error("GRID LOAD ERROR:", e);
        tbody.innerHTML = `<tr><td colspan="33" class="p-8 text-center text-red-500 font-bold">Veri Çekme Hatası: ${e.message}</td></tr>`;
    }
}

window.excelInputChanged = function (aracId, type, day, bolge) {
    const [year, mStr] = monthStr.split('-');
    const ay = parseInt(mStr, 10);
    const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const inp = document.getElementById(`cell-${aracId}-${bolge}-${dateCode}-${type}`);
    if (!inp) return;
    let val = String(inp.value).trim().toUpperCase();
    inp.value = val;
    const dataObj = isolatedGridData.find(d => d.arac_id === aracId && d.tarih === dateCode && d.field === type && d.bolge === bolge);
    if (dataObj) dataObj.val_new = val;
    const td = inp.parentElement;
    td.classList.remove('cell-x', 'cell-r', 'cell-i');
    const uv = val.toUpperCase();
    if (uv === 'X') td.classList.add('cell-x'); else if (uv === 'R') td.classList.add('cell-r'); else if (uv === 'İ' || uv === 'I') td.classList.add('cell-i');
    const daysInMonth = new Date(year, ay, 0).getDate();
    recalcAllTotals(daysInMonth);
    updateDirtyBadge();
}

// Kaydedilmemiş değişiklik sayısı (Kaydet düğmesinin yanında) ve sayfadan çıkarken uyarı
let puantajSaving = false;
function dirtyCount() { return isolatedGridData.filter(d => d.val_new !== d.val_original).length; }
function updateDirtyBadge() {
    const el = document.getElementById('pe-dirty');
    if (!el) return;
    const n = dirtyCount();
    el.hidden = !n;
    el.textContent = `${n} kaydedilmemiş değişiklik`;
}
window.addEventListener('beforeunload', e => {
    if (puantajSaving || !dirtyCount()) return;
    e.preventDefault(); e.returnValue = '';
});

function recalcAllTotals(daysInMonth) {
    // Only used for live cell updates (incremental)
    const [year, mStr] = monthStr.split('-');
    const ay = parseInt(mStr, 10);
    let gV = 0, gT = 0, gC8 = 0, gG2 = 0, gM = 0;
    
    // Day Totals (Columns)
    for (let i = 1; i <= daysInMonth; i++) {
        let colV = 0, colT = 0, colC8 = 0, colG2 = 0, colM = 0;
        const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
        isolatedAraclar.forEach(arac => {
            const b = arac.bolge;
            const vInp  = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-vardiya`);
            const tInp  = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-tek`);
            const c8Inp = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-cikis_8`);
            const g2Inp = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-giris_2030`);
            const mInp  = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-mesai`);
            if (vInp  && !isNaN(parseInt(vInp.value)))  colV  += parseInt(vInp.value);
            if (tInp  && !isNaN(parseInt(tInp.value)))  colT  += parseInt(tInp.value);
            if (c8Inp && !isNaN(parseInt(c8Inp.value))) colC8 += parseInt(c8Inp.value);
            if (g2Inp && !isNaN(parseInt(g2Inp.value))) colG2 += parseInt(g2Inp.value);
            if (mInp  && !isNaN(parseInt(mInp.value)))  colM  += parseInt(mInp.value);
        });
        const vEl   = document.getElementById(`coltotal-vardiya-${i}`);
        const tEl   = document.getElementById(`coltotal-tek-${i}`);
        const c8El  = document.getElementById(`coltotal-cikis8-${i}`);
        const g2El  = document.getElementById(`coltotal-giris2030-${i}`);
        const gEl   = document.getElementById(`geneltotal-col-${i}`);
        if(vEl)  vEl.textContent  = colV;
        if(tEl)  tEl.textContent  = colT;
        if(c8El) c8El.textContent = colC8;
        if(g2El) g2El.textContent = colG2;
        if(gEl)  gEl.textContent  = colV + colT + colC8 + colG2 + colM;
        gV += colV; gT += colT; gC8 += colC8; gG2 += colG2; gM += colM;
    }
    
    // Vehicle Totals (Rows)
    isolatedAraclar.forEach(arac => {
        let rV = 0, rT = 0, rC8 = 0, rG2 = 0, rM = 0;
        for (let i = 1; i <= daysInMonth; i++) {
            const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
            const b = arac.bolge;
            const vVal  = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-vardiya`)?.value;
            const tVal  = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-tek`)?.value;
            const c8Val = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-cikis_8`)?.value;
            const g2Val = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-giris_2030`)?.value;
            const mVal  = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-mesai`)?.value;
            if(!isNaN(parseInt(vVal)))  rV  += parseInt(vVal);
            if(!isNaN(parseInt(tVal)))  rT  += parseInt(tVal);
            if(!isNaN(parseInt(c8Val))) rC8 += parseInt(c8Val);
            if(!isNaN(parseInt(g2Val))) rG2 += parseInt(g2Val);
            if(!isNaN(parseInt(mVal)))  rM  += parseInt(mVal);
        }
        const vT  = document.getElementById(`total-${arac.id}-${arac.bolge}-vardiya`);
        const tT  = document.getElementById(`total-${arac.id}-${arac.bolge}-tek`);
        const c8T = document.getElementById(`total-${arac.id}-${arac.bolge}-cikis_8`);
        const g2T = document.getElementById(`total-${arac.id}-${arac.bolge}-giris_2030`);
        const mT  = document.getElementById(`total-${arac.id}-${arac.bolge}-mesai`);
        if(vT)  vT.textContent  = rV;
        if(tT)  tT.textContent  = rT;
        if(c8T) c8T.textContent = rC8;
        if(g2T) g2T.textContent = rG2;
        if(mT)  mT.textContent  = rM;
    });

    if (document.getElementById('summary-vardiya')) document.getElementById('summary-vardiya').textContent = gV;
    if (document.getElementById('summary-tek'))     document.getElementById('summary-tek').textContent     = gT;
    if (document.getElementById('summary-genel'))   document.getElementById('summary-genel').textContent   = gV + gT + gC8 + gG2 + gM;
    if (document.getElementById('grandtotal-vardiya')) document.getElementById('grandtotal-vardiya').textContent = gV;
    if (document.getElementById('grandtotal-tek'))     document.getElementById('grandtotal-tek').textContent     = gT;
    if (document.getElementById('grandtotal-cikis8'))  document.getElementById('grandtotal-cikis8').textContent  = gC8;
    if (document.getElementById('grandtotal-giris2030')) document.getElementById('grandtotal-giris2030').textContent = gG2;
    if (document.getElementById('geneltotal-grand'))   document.getElementById('geneltotal-grand').textContent   = gV + gT + gC8 + gG2 + gM;
}

window.autoFillWeekdays = function () {
    if (!confirm('Hafta içi günlere 1 vardiya eklenecek. Onaylıyor musunuz?')) return;
    const [year, mStr] = monthStr.split('-');
    const ay = parseInt(mStr, 10);
    const daysInMonth = new Date(year, ay, 0).getDate();
    for (let i = 1; i <= daysInMonth; i++) {
        const d = new Date(year, ay - 1, i);
        if (d.getDay() !== 0 && d.getDay() !== 6) { 
            isolatedAraclar.forEach(arac => {
                const b = arac.bolge;
                const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
                const inp = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-vardiya`);
                if (inp && !inp.value) { inp.value = '1'; window.excelInputChanged(arac.id, 'vardiya', i, b); }
            });
        }
    }
}

window.bulkFillAll = function () {
    const fillVal = document.getElementById('bulk-fill-value')?.value || '1';
    if (!confirm(`Tüm araçların boş hücrelerine '${fillVal}' eklenecek. Onaylıyor musunuz?`)) return;
    const [year, mStr] = monthStr.split('-');
    const ay = parseInt(mStr, 10);
    const daysInMonth = new Date(year, ay, 0).getDate();
    for (let i = 1; i <= daysInMonth; i++) {
        isolatedAraclar.forEach(arac => {
            const b = arac.bolge;
            const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
            const inp = document.getElementById(`cell-${arac.id}-${b}-${dateCode}-vardiya`);
            if (inp && !inp.value) { inp.value = fillVal; window.excelInputChanged(arac.id, 'vardiya', i, b); }
        });
    }
}

window.saveExcelGrid = async function () {
    const btn = document.querySelector('button[onclick="saveExcelGrid()"]');
    const ogHtml = btn.innerHTML;
    btn.innerHTML = `Kaydediliyor...`;
    try {
        const toSaveOrUpdate = isolatedGridData.filter(d => d.val_new !== d.val_original);
        if (toSaveOrUpdate.length === 0) { alert('Değişiklik bulunamadı.'); btn.innerHTML = ogHtml; return; }
        
        const updatesByKey = {};
        const kayitlarMapDB = {};
        isolatedKayitlar.forEach(k => { kayitlarMapDB[`${k.arac_id}_${k.tarih}_${k.bolge || ''}`] = k; });
        
        toSaveOrUpdate.forEach(item => {
            const key = `${item.arac_id}_${item.tarih}_${item.bolge || ''}`;
            if (!updatesByKey[key]) {
                updatesByKey[key] = { ...(kayitlarMapDB[key] || {
                    musteri_id: musteriId, arac_id: item.arac_id, tarih: item.tarih, bolge: item.bolge,
                    vardiya: '', tek: '', cikis_8: 0, giris_2030: 0, mesai: 0
                }) };
            }
            if (item.field === 'vardiya')    updatesByKey[key].vardiya    = item.val_new;
            if (item.field === 'tek')        updatesByKey[key].tek        = item.val_new;
            if (item.field === 'cikis_8')    updatesByKey[key].cikis_8   = !item.val_new ? 0 : (parseInt(item.val_new) || 0);
            if (item.field === 'giris_2030') updatesByKey[key].giris_2030 = !item.val_new ? 0 : (parseInt(item.val_new) || 0);
            if (item.field === 'mesai')      updatesByKey[key].mesai      = !item.val_new ? 0 : (parseInt(item.val_new) || 0);
        });
        
        const upsertArray = [], deleteIds = [];
        Object.values(updatesByKey).forEach(item => {
            if (!item.vardiya && !item.tek && !item.cikis_8 && !item.giris_2030 && !item.mesai && item.id) {
                deleteIds.push(item.id);
            } else { 
                // ⭐ bolge kesinlikle null olmamalı — unique constraint bolge sütununu da içeriyor
                if (!item.bolge) {
                    const aracInfo = isolatedAraclar.find(a => a.id === item.arac_id);
                    item.bolge = aracInfo ? aracInfo.bolge : 'İzmir';
                }
                if (!item.id) delete item.id; 
                upsertArray.push(item); 
            }
        });
        
        // ⭐ onConflict: DB'nin gerçek unique constraint'ini kullan (bolge dahil)
        if (upsertArray.length > 0) { 
            const { error: ue } = await window.supabaseClient
                .from('musteri_servis_puantaj')
                .upsert(upsertArray, { onConflict: 'musteri_id,arac_id,tarih,bolge' }); 
            if (ue) throw ue; 
        }
        if (deleteIds.length > 0) { const { error: de } = await window.supabaseClient.from('musteri_servis_puantaj').delete().in('id', deleteIds); if (de) throw de; }
        
        puantajSaving = true;
        alert(`Mükemmel! Kaydedildi.`); window.location.reload();
    } catch (e) { alert('Hata: ' + e.message); btn.innerHTML = ogHtml; }
}

window.filterPuantaj = function() {
    const filterAracEl = document.getElementById('filter-arac');
    const sId    = filterAracEl?.value || 'ALL';
    const sOwner = (document.getElementById('filter-owner')?.value || 'Tümü').toUpperCase();
    const sBolge = document.getElementById('filter-bolge')?.value || '';

    document.querySelectorAll('#excel-tbody tr[data-arac-id]').forEach(tr => {
        const aId     = tr.getAttribute('data-arac-id');
        const trBolge = tr.getAttribute('data-bolge') || '';
        const hasData = tr.getAttribute('data-has-data') === 'true';

        const arac = isolatedAraclar.find(a => a.id.toString() === aId && a.bolge === trBolge);
        const aMulkiyet = (arac?.mulkiyet || 'Diğer').toUpperCase();

        // Plaka filtresi: sadece arac_id eşleşmesi (bölge farkı gözetmez)
        const mV = (sId === 'ALL' || aId === sId);
        const mO = (sOwner === 'TÜMÜ' || aMulkiyet === sOwner);
        // Bölge filtresi: üstteki dropdown'dan ayrı kontrol edilir
        const mB = (!sBolge || trBolge === sBolge);

        // Varsayılan görünüm: veri olan satırlar gösterilir
        const show = mV && mO && mB && (sId !== 'ALL' || sOwner !== 'TÜMÜ' || sBolge || hasData);
        tr.style.display = show ? '' : 'none';
    });

    const [y, m] = monthStr.split('-');
    recalcAllTotals(new Date(y, parseInt(m), 0).getDate());
}

// ── Yazdırma ─────────────────────────────────────────────────────────────
// Ekrandaki (kaydedilmemiş düzeltmeler dahil) puantajı A4 yatay, az kâğıt harcayan bir çıktıya çevirir.
// Siyah-beyaz yazıcıda da okunur: koyu dolgu yok, durumlar (X/R/İ) kalın harfle; renkler yalnızca yardımcı.
window.handlePrint = function() {
    const branding = window.CompanyBranding;
    const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const num = v => { const x = parseInt(v, 10); return isNaN(x) ? 0 : x; };
    const fmt = n => Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
    const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const GUN = ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'];

    const sId = document.getElementById('filter-arac')?.value || 'ALL';
    const sOwnerRaw = document.getElementById('filter-owner')?.value || 'Tümü';
    const sOwner = sOwnerRaw.toUpperCase();
    const sBolge = document.getElementById('filter-bolge')?.value || '';
    const [y, mStr] = monthStr.split('-');
    const m = parseInt(mStr, 10), dim = new Date(y, m, 0).getDate();
    const fabrika = (document.getElementById('header-title').textContent || '').replace(/\s*-\s*Servis Puantajı\s*$/i, '').trim() || 'Fabrika';
    const donem = `${AYLAR[m - 1]} ${y}`;
    // Ek kalemler (8 Çıkışı / 20:30 / Mesai) ekranda varsa basılır; ad karşılaştırmasına bağlı kalmaz
    const isD = Boolean(document.querySelector('[id$="-cikis_8"], [id$="-giris_2030"], [id$="-mesai"]'));

    const days = [];
    for (let i = 1; i <= dim; i++) {
        const wd = new Date(Date.UTC(+y, m - 1, i)).getUTCDay();
        days.push({ i, code: `${y}-${mStr}-${String(i).padStart(2, '0')}`, wd, we: wd === 0 || wd === 6 });
    }
    const KINDS = [
        { f: 'vardiya', label: 'Vardiya', always: true, cls: 'k-v' },
        { f: 'tek', label: 'Tek', always: true, cls: 'k-t' },
    ].concat(isD ? [
        { f: 'cikis_8', label: '8 Çıkışı', cls: 'k-x' },
        { f: 'giris_2030', label: '20:30 Giriş', cls: 'k-x' },
        { f: 'mesai', label: 'Mesai', cls: 'k-x' },
    ] : []);
    // Durum harfleri: araç-gün başına bir kez sayılır
    const STATUS = { X: 'tatil', R: 'rapor', 'İ': 'izin', I: 'izin' };
    const STATUS_LABEL = { tatil: 'Tatil', rapor: 'Rapor', izin: 'İzin' };

    const vehicles = isolatedAraclar.filter(a => {
        const mV = (sId === 'ALL' || a.id.toString() === sId);
        const mO = (sOwner === 'TÜMÜ' || (a.mulkiyet || 'Diğer').toUpperCase() === sOwner);
        const mB = (!sBolge || a.bolge === sBolge);
        return mV && mO && mB;
    }).slice().sort((a, b) => String(a.plaka).localeCompare(String(b.plaka), 'tr'));
    const filtered = sId !== 'ALL' || sOwner !== 'TÜMÜ' || sBolge;

    const colTot = {}; KINDS.forEach(k => { colTot[k.f] = new Array(dim + 1).fill(0); });
    const grand = {}; KINDS.forEach(k => { grand[k.f] = 0; });
    const workDays = new Set();                                 // en az bir aracın sefer yaptığı takvim günleri
    const statusDays = { tatil: new Set(), rapor: new Set(), izin: new Set() }; // durumun görüldüğü takvim günleri
    const blocks = [];

    vehicles.forEach(arac => {
        const b = arac.bolge;
        const vals = {}, rowTot = {};
        let hasData = false;
        KINDS.forEach(k => {
            vals[k.f] = days.map(d => (document.getElementById(`cell-${arac.id}-${b}-${d.code}-${k.f}`)?.value || '').trim());
            rowTot[k.f] = vals[k.f].reduce((s, v) => s + num(v), 0);
            if (vals[k.f].some(Boolean)) hasData = true;
        });
        if (!hasData && !filtered) return;
        const vWork = new Set(), vStatus = { tatil: new Set(), rapor: new Set(), izin: new Set() };
        KINDS.forEach(k => {
            vals[k.f].forEach((v, idx) => {
                const n = num(v);
                colTot[k.f][idx + 1] += n; grand[k.f] += n;
                if (n) { workDays.add(idx); vWork.add(idx); }
                const st = STATUS[v.toLocaleUpperCase('tr-TR')];
                if (st) { vStatus[st].add(idx); statusDays[st].add(idx); }
            });
        });
        blocks.push({ arac, vals, rowTot, work: vWork.size, status: vStatus });
    });

    const regions = new Set(blocks.map(x => x.arac.bolge));
    const showRegion = regions.size > 1;
    const cap = t => { const s = String(t || '').toLocaleLowerCase('tr-TR'); return s ? s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1) : ''; };
    const cell = (v, d) => {
        const u = v.toLocaleUpperCase('tr-TR');
        const st = u === 'X' ? ' st s-x' : u === 'R' ? ' st s-r' : (u === 'İ' || u === 'I') ? ' st s-i' : '';
        return `<td class="d${d.we ? ' we' : ''}${st}">${esc(u === 'I' ? 'İ' : v)}</td>`;
    };

    let body = '';
    blocks.forEach((blk, bi) => {
        const { arac, vals, rowTot } = blk;
        // Ek kalem satırları yalnızca o araçta değer varsa basılır (kâğıt tasarrufu)
        const kinds = KINDS.filter(k => k.always || vals[k.f].some(Boolean));
        const meta = [showRegion ? arac.bolge : '', cap(arac.mulkiyet)].filter(Boolean).join(' · ');
        const stat = [`${blk.work} gün`].concat(Object.keys(blk.status).filter(k => blk.status[k].size).map(k => `${blk.status[k].size} ${k}`)).join(' · ');
        body += `<tbody class="veh${bi % 2 ? ' alt' : ''}">` + kinds.map((k, ki) => `<tr class="${k.cls}">`
            + (ki === 0 ? `<td class="plate" rowspan="${kinds.length}"><b>${esc(arac.plaka)}</b>${meta ? `<small>${esc(meta)}</small>` : ''}<small class="stat">${esc(stat)}</small></td>` : '')
            + `<td class="kind">${k.label}</td>`
            + days.map((d, idx) => cell(vals[k.f][idx], d)).join('')
            + `<td class="tot">${rowTot[k.f] || '–'}</td></tr>`).join('') + '</tbody>';
    });

    // Gün toplamları
    const totKinds = KINDS.filter(k => k.always || grand[k.f]);
    let foot = '<tbody class="sum">' + totKinds.map(k => `<tr class="${k.cls}"><td colspan="2" class="sum-l">${k.label} toplamı</td>`
        + days.map(d => `<td class="d${d.we ? ' we' : ''}">${colTot[k.f][d.i] || ''}</td>`).join('')
        + `<td class="tot">${grand[k.f]}</td></tr>`).join('');
    if (totKinds.length > 1) {
        let g = 0;
        foot += '<tr class="grand"><td colspan="2" class="sum-l">Günlük sefer toplamı</td>' + days.map(d => {
            const t = totKinds.reduce((s, k) => s + colTot[k.f][d.i], 0); g += t;
            return `<td class="d${d.we ? ' we' : ''}">${t || ''}</td>`;
        }).join('') + `<td class="tot">${g}</td></tr>`;
    }
    foot += '</tbody>';

    const filters = [sBolge ? `Bölge: ${sBolge}` : '', sOwner !== 'TÜMÜ' ? `Mülkiyet: ${sOwnerRaw}` : '', sId !== 'ALL' ? `Plaka: ${vehicles[0]?.plaka || ''}` : ''].filter(Boolean);
    const first = `01.${mStr}.${y}`, last = `${String(dim).padStart(2, '0')}.${mStr}.${y}`;
    const avg = workDays.size ? grand.vardiya / workDays.size : 0;
    const statusText = Object.keys(statusDays).filter(k => statusDays[k].size).map(k => `${STATUS_LABEL[k]} ${statusDays[k].size} gün`).join(' · ');
    const kpis = [
        ['Araç', blocks.length, ''],
        ...totKinds.map(k => [k.label, fmt(grand[k.f]), k.f === 'vardiya' && avg ? `günde ort. ${fmt(avg)}` : '']),
        ['Çalışılan gün', `${workDays.size}`, `${dim} günün`],
        ...(statusText ? [['Tatil / rapor / izin', statusText, 'işaretli takvim günü']] : []),
    ].map(([l, v, n]) => `<div class="kpi"><span>${esc(l)}</span><b>${esc(v)}</b>${n ? `<em>${esc(n)}</em>` : ''}</div>`).join('');
    const ncol = dim + 3;

    const css = `
.pz{font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#0f172a;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pz .company-print-header{margin:0 0 7px;padding:0 0 7px;border-bottom:1.5px solid #0f172a}
.pz .company-print-heading h1{font-size:18px;letter-spacing:-.01em}
.pz .company-print-heading p{font-size:9.5px;color:#334155;margin-top:3px}
.pz .eyebrow{font:700 7.5px/1 Inter,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#64748b;margin:0 0 4px}
.pz .kpis{display:flex;gap:0;margin:0 0 7px;border:1px solid #cbd5e1;border-radius:6px;overflow:hidden}
.pz .kpi{flex:1 1 0;padding:4px 9px;border-left:1px solid #e2e8f0;min-width:0}
.pz .kpi:first-child{border-left:0}
.pz .kpi span{display:block;font-size:6.8px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#64748b}
.pz .kpi b{display:block;font-size:13px;font-weight:800;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pz .kpi em{display:block;font-style:normal;font-size:6.8px;color:#64748b}
.pz table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:8px}
.pz th,.pz td{border:1px solid #d5dbe3;padding:0;height:13px;text-align:center;vertical-align:middle;overflow:hidden;white-space:nowrap}
.pz thead th{background:#eef1f5;color:#0f172a;font-weight:800;font-size:7.5px;line-height:1.05;padding:2px 0;border-bottom:1.5px solid #0f172a}
.pz thead th small{display:block;font-weight:500;font-size:6px;color:#475569}
.pz thead th.we{background:#dfe4ea}
.pz thead tr.cap th{background:#fff;color:#64748b;border:0;text-align:right;font-weight:600;font-size:7px;padding:0 0 2px}
.pz col.c-plate{width:25mm}.pz col.c-kind{width:12mm}.pz col.c-tot{width:9mm}
.pz tbody.veh{break-inside:avoid;page-break-inside:avoid}
.pz tbody.veh tr:first-child td{border-top:1.2px solid #64748b}
.pz tbody.alt td{background:#fafbfc}
.pz td.plate{text-align:left;padding:1px 3px;white-space:normal;line-height:1.15}
.pz td.plate b{display:block;font-size:8.5px;letter-spacing:.02em}
.pz td.plate small{display:block;font-size:6.1px;color:#64748b}
.pz td.plate small.stat{color:#334155;font-weight:600}
.pz td.kind{text-align:left;padding:0 3px;font-size:6.6px;font-weight:700;color:#475569;text-transform:uppercase}
.pz tr.k-x td.kind{font-style:italic}
.pz td.we{background:#f1f3f6}
.pz tbody.alt td.we{background:#eceff3}
.pz td.tot{font-weight:800;background:#f4f6f8;font-size:8.5px}
.pz td.st{font-weight:900;font-size:8.5px;color:#0f172a}
.pz td.s-x{background:#fde8e8!important}.pz td.s-r{background:#fdf3d7!important}.pz td.s-i{background:#efe7fb!important}
.pz tbody.sum{break-inside:avoid;page-break-inside:avoid}
.pz tbody.sum tr:first-child td{border-top:1.5px solid #0f172a}
.pz tbody.sum td{font-weight:700;background:#fff}
.pz td.sum-l{text-align:right;padding:0 4px;font-size:6.8px;text-transform:uppercase;color:#334155}
.pz tr.grand td{font-weight:900;border-top:1.5px double #0f172a;background:#eef1f5}
.pz tr.grand td.tot{font-size:9.5px}
.pz .after{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-top:6px;break-inside:avoid;page-break-inside:avoid}
.pz .legend{font-size:7px;color:#475569;line-height:1.5}
.pz .legend b{color:#0f172a}
.pz .sign{display:flex;gap:10px}
.pz .sign div{width:44mm;border-top:1px solid #64748b;padding-top:2px;margin-top:16px;font-size:7.5px;color:#475569;text-align:center}
.pz .platform-print-footer{margin-top:6px;padding-top:4px}`;

    const head = `<thead>
<tr class="cap"><th colspan="${ncol}">${esc(fabrika)} · ${esc(donem)} servis puantajı</th></tr>
<tr><th>Plaka</th><th>Tür</th>${days.map(d => `<th class="${d.we ? 'we' : ''}">${d.i}<small>${GUN[d.wd]}</small></th>`).join('')}<th>Top.</th></tr></thead>`;

    const subtitle = `${donem} dönemi · ${first} – ${last}` + (filters.length ? ' · ' + filters.join(' · ') : ' · Tüm araçlar');
    const empty = blocks.length ? '' : `<p style="font-size:10px;color:#64748b;margin:10px 0">Bu dönem ve filtre için yazdırılacak puantaj yok.</p>`;
    const legend = `<b>Okuma:</b> Sayı = sefer adedi · <b>X</b> tatil · <b>R</b> rapor · <b>İ</b> izin · gri sütun = hafta sonu`
        + (isD ? ' · ek kalem satırları yalnızca kaydı olan araçlarda' : '')
        + '<br>Plaka altındaki "22 gün · 3 tatil": aracın sefer yaptığı gün ve X/R/İ işaretli gün sayısı. Üstteki "Tatil N gün": tatil işaretlenen farklı takvim günü.';
    const h = `<div class="pz"><style>${branding.getPrintStyles()}${css}</style>
<p class="eyebrow">Servis puantajı</p>
${branding.getPrintHeader({ title: fabrika, subtitle })}
<div class="kpis">${kpis}</div>
${empty || `<table><colgroup><col class="c-plate"><col class="c-kind">${days.map(() => '<col>').join('')}<col class="c-tot"></colgroup>${head}${body}${foot}</table>`}
<div class="after"><div class="legend">${legend}</div><div class="sign"><div>Hazırlayan</div><div>Kontrol eden</div><div>Fabrika onayı</div></div></div>
${branding.getPrintFooter(`Yazdırma: ${new Date().toLocaleString('tr-TR')}`)}</div>`;

    const ps = document.getElementById('print-section');
    if (!ps) return;
    ps.innerHTML = h;
    // PDF olarak kaydederken dosya adı anlamlı olsun
    const oldTitle = document.title;
    document.title = `Puantaj - ${fabrika} - ${donem}`;
    window.addEventListener('afterprint', function restore() { document.title = oldTitle; window.removeEventListener('afterprint', restore); });
    setTimeout(() => { window.print(); }, 300);
}

window.changeDonem = function() {
    const nd = document.getElementById('filter-donem').value;
    if (nd) { urlParams.set('ay', nd); window.location.search = urlParams.toString(); }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPuantaj);
else initPuantaj();

// Araca Özel Custom Dropdown Event'leri
window.openAracDropdown = function() {
    const el = document.getElementById('filter-arac-dropdown');
    if(el) {
        el.classList.remove('hidden', 'scale-95', 'opacity-0');
        el.classList.add('flex', 'scale-100', 'opacity-100');
    }
}
window.closeAracDropdown = function() {
    const el = document.getElementById('filter-arac-dropdown');
    if(!el) return;
    el.classList.remove('flex', 'scale-100', 'opacity-100');
    el.classList.add('hidden', 'scale-95', 'opacity-0');
    
    // Eğer Input'ta yazılı olan metin silinmiş ama hidden value hala id ise metni geri getir
    const hi = document.getElementById('filter-arac');
    const input = document.getElementById('filter-arac-input');
    if (hi && input) {
        if (hi.value === 'ALL') {
            input.value = '';
        } else {
            const ar = isolatedAraclar.find(a => a.id.toString() === hi.value);
            if (ar) input.value = ar.plaka;
        }
    }
}
window.filterAracOptions = function() {
    const search = document.getElementById('filter-arac-input').value.toUpperCase();
    document.querySelectorAll('#filter-arac-dropdown .arac-option').forEach(opt => {
        const plaka = opt.getAttribute('data-plaka') || '';
        if (plaka === '') {
            opt.style.display = search === '' ? 'block' : 'none';
        } else {
            opt.style.display = plaka.includes(search) ? 'block' : 'none';
        }
    });
}
window.selectAracFilter = function(id, plaka) {
    document.getElementById('filter-arac').value = id;
    document.getElementById('filter-arac-input').value = plaka;
    document.getElementById('filter-arac').dispatchEvent(new Event('change'));
}
