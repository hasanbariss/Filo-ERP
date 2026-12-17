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
        document.getElementById('header-title').textContent = `${musteriAdi} - Servis Puantajı`;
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

        // Build THEAD
        let thHtml = `<tr>
            <th class="sticky left-0 bg-slate-100 z-30 border-r-2 border-slate-200 shadow-sm" style="width: 100px; min-width: 100px;">PLAKA</th>
            <th class="sticky left-[100px] bg-slate-50 z-30 border-r-2 border-slate-200 shadow-sm" style="width: 65px; min-width: 65px;">TÜR</th>`;
        for (let i = 1; i <= daysInMonth; i++) {
            thHtml += `<th style="width: 38px; min-width: 38px;">${i}</th>`;
        }
        thHtml += `<th class="sticky right-0 bg-slate-100 z-30 border-l-2 border-slate-200 shadow-sm" style="width: 50px; min-width: 50px;">TOP</th></tr>`;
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

        isolatedAraclar.forEach((arac, index) => {
            const rowClass = index % 2 === 0 ? 'bg-white' : 'bg-slate-50/30';
            const rowSpan = isDikkan ? 5 : 2;
            let rowVardiyaTotal = 0, rowTekTotal = 0, rowCikis8Total = 0, rowGiris2030Total = 0, rowMesaiTotal = 0;

            // Pre-calculate visibility and filter
            const hasDataInMonth = isolatedKayitlar.some(k => k.arac_id === arac.id && k.bolge === arac.bolge && (Boolean(k.vardiya) || Boolean(k.tek)));
            const dataStr = hasDataInMonth ? 'true' : 'false';
            const aracBolge = arac.bolge; // ⭐ Artık objeden geliyor

            // Bölge badge HTML
            const isIzmir = aracBolge === 'İzmir';
            const bolgeBadge = `<span style="display:block;font-size:8px;font-weight:900;letter-spacing:0.05em;margin-top:2px;padding:1px 4px;border-radius:4px;${
                isIzmir
                    ? 'background:rgba(59,130,246,0.15);color:#3b82f6;border:1px solid rgba(59,130,246,0.3)'
                    : 'background:rgba(249,115,22,0.15);color:#f97316;border:1px solid rgba(249,115,22,0.3)'
            }">${isIzmir ? '🔵' : '🟠'} ${aracBolge}</span>`;

            // --- VARDİYA ROW ---
            let vRow = `<tr class="${rowClass}" data-arac-id="${arac.id}" data-has-data="${dataStr}" data-bolge="${aracBolge}">
                <td class="sticky-col font-black text-slate-800 text-[11px] text-center brand-font" rowspan="${rowSpan}">${arac.plaka}${bolgeBadge}</td>
                <td class="sticky left-[100px] bg-inherit z-20 border-r-2 border-slate-200 text-[9px] font-bold text-slate-400 text-center uppercase">Vardiya</td>`;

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
                vRow += `<td class="${cellClass}"><input type="text" id="cell-${arac.id}-${aracBolge}-${dateCode}-vardiya" value="${safeVal}" class="puantaj-input uppercase" onchange="window.excelInputChanged('${arac.id}', 'vardiya', ${i}, '${aracBolge}')"></td>`;
            }
            vRow += `<td class="sticky right-0 bg-slate-50 z-20 border-l-2 border-slate-200 text-center text-xs font-black text-indigo-600 font-mono" id="total-${arac.id}-${aracBolge}-vardiya">${rowVardiyaTotal}</td></tr>`;
            tblHtml += vRow;

            // --- TEK ROW ---
            let tRow = `<tr class="${rowClass}" data-arac-id="${arac.id}" data-has-data="${dataStr}" data-bolge="${aracBolge}">
                <td class="sticky left-[100px] bg-inherit z-20 border-r-2 border-slate-200 text-[9px] font-bold text-slate-400 text-center uppercase">Tek Sefer</td>`;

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
                tRow += `<td class="${cellClass}"><input type="text" id="cell-${arac.id}-${aracBolge}-${dateCode}-tek" value="${safeVal}" class="puantaj-input uppercase" onchange="window.excelInputChanged('${arac.id}', 'tek', ${i}, '${aracBolge}')"></td>`;
            }
            tRow += `<td class="sticky right-0 bg-slate-50 z-20 border-l-2 border-slate-200 text-center text-xs font-black text-orange-600 font-mono" id="total-${arac.id}-${aracBolge}-tek">${rowTekTotal}</td></tr>`;
            tblHtml += tRow;

            if (isDikkan) {
                // --- 8 ÇIKIŞI ROW ---
                let c8Row = `<tr class="${rowClass}" data-arac-id="${arac.id}" data-has-data="${dataStr}" data-bolge="${aracBolge}">
                    <td class="sticky left-[100px] bg-inherit z-20 border-r-2 border-slate-200 text-[9px] font-bold text-amber-500 text-center uppercase">8 Çıkışı</td>`;
                for (let i = 1; i <= daysInMonth; i++) {
                    const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
                    const val = kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_cikis_8`];
                    const safeVal = (val === 0 || val === '0' || !val) ? '' : String(val);
                    if (safeVal !== '' && !isNaN(parseInt(safeVal))) { const n = parseInt(safeVal); rowCikis8Total += n; colC8[i] += n; }
                    isolatedGridData.push({ id: kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_id`], arac_id: arac.id, tarih: dateCode, field: 'cikis_8', bolge: aracBolge, val_original: safeVal, val_new: safeVal });
                    c8Row += `<td style="background:#fffbeb"><input type="text" id="cell-${arac.id}-${aracBolge}-${dateCode}-cikis_8" value="${safeVal}" class="puantaj-input uppercase" onchange="window.excelInputChanged('${arac.id}', 'cikis_8', ${i}, '${aracBolge}')"></td>`;
                }
                c8Row += `<td class="sticky right-0 bg-amber-50 z-20 border-l-2 border-slate-200 text-center text-xs font-black text-amber-600 font-mono" id="total-${arac.id}-${aracBolge}-cikis_8">${rowCikis8Total}</td></tr>`;
                tblHtml += c8Row;

                // --- 20:30 GİRİŞİ ROW ---
                let g2Row = `<tr class="${rowClass}" data-arac-id="${arac.id}" data-has-data="${dataStr}" data-bolge="${aracBolge}">
                    <td class="sticky left-[100px] bg-inherit z-20 border-r-2 border-slate-200 text-[9px] font-bold text-purple-500 text-center uppercase">20:30 Giriş</td>`;
                for (let i = 1; i <= daysInMonth; i++) {
                    const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
                    const val = kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_giris_2030`];
                    const safeVal = (val === 0 || val === '0' || !val) ? '' : String(val);
                    if (safeVal !== '' && !isNaN(parseInt(safeVal))) { const n = parseInt(safeVal); rowGiris2030Total += n; colG2[i] += n; }
                    isolatedGridData.push({ id: kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_id`], arac_id: arac.id, tarih: dateCode, field: 'giris_2030', bolge: aracBolge, val_original: safeVal, val_new: safeVal });
                    g2Row += `<td style="background:#faf5ff"><input type="text" id="cell-${arac.id}-${aracBolge}-${dateCode}-giris_2030" value="${safeVal}" class="puantaj-input uppercase" onchange="window.excelInputChanged('${arac.id}', 'giris_2030', ${i}, '${aracBolge}')"></td>`;
                }
                g2Row += `<td class="sticky right-0 bg-purple-50 z-20 border-l-2 border-slate-200 text-center text-xs font-black text-purple-600 font-mono" id="total-${arac.id}-${aracBolge}-giris_2030">${rowGiris2030Total}</td></tr>`;
                tblHtml += g2Row;

                // --- MESAİ ROW ---
                let mRow = `<tr class="${rowClass}" data-arac-id="${arac.id}" data-has-data="${dataStr}" data-bolge="${aracBolge}">
                    <td class="sticky left-[100px] bg-inherit z-20 border-r-2 border-slate-200 text-[9px] font-bold text-slate-400 text-center uppercase">Mesai</td>`;
                for (let i = 1; i <= daysInMonth; i++) {
                    const dateCode = `${year}-${String(ay).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
                    const val = kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_mesai`];
                    const safeVal = (val === 0 || val === '0' || !val) ? '' : String(val);
                    if (safeVal !== '' && !isNaN(parseInt(safeVal))) { const mNum = parseInt(safeVal); rowMesaiTotal += mNum; colM[i] += mNum; }
                    isolatedGridData.push({ id: kayitlarMap[`${arac.id}_${dateCode}_${aracBolge}_id`], arac_id: arac.id, tarih: dateCode, field: 'mesai', bolge: aracBolge, val_original: safeVal, val_new: safeVal });
                    mRow += `<td><input type="text" id="cell-${arac.id}-${aracBolge}-${dateCode}-mesai" value="${safeVal}" class="puantaj-input uppercase" onchange="window.excelInputChanged('${arac.id}', 'mesai', ${i}, '${aracBolge}')"></td>`;
                }
                mRow += `<td class="sticky right-0 bg-slate-50 z-20 border-l-2 border-slate-200 text-center text-xs font-black text-cyan-600 font-mono" id="total-${arac.id}-${aracBolge}-mesai">${rowMesaiTotal}</td></tr>`;
                tblHtml += mRow;
            }
        });

        // 4. Final Totals Generation (O(1) from arrays)
        let sumV = 0, sumT = 0, sumC8 = 0, sumG2 = 0, sumM = 0;
        let vSumRow = `<tr class="bg-slate-100 font-bold total-row"><td colspan="2" class="sticky left-0 bg-inherit z-20 border-r-2 border-slate-200 px-4 py-3 text-right text-[10px] text-slate-500 uppercase tracking-widest">Vardiya Top.:</td>`;
        for (let i = 1; i <= daysInMonth; i++) { vSumRow += `<td class="text-center text-xs text-slate-600" id="coltotal-vardiya-${i}">${colV[i]}</td>`; sumV += colV[i]; }
        vSumRow += `<td class="sticky right-0 bg-indigo-50 z-20 border-l-2 border-slate-200 text-center text-xs font-black text-indigo-700 font-mono" id="grandtotal-vardiya">${sumV}</td></tr>`;
        
        let tSumRow = `<tr class="bg-slate-100 font-bold total-row"><td colspan="2" class="sticky left-0 bg-inherit z-20 border-r-2 border-slate-200 px-4 py-3 text-right text-[10px] text-slate-500 uppercase tracking-widest">Tek Sefer Top.:</td>`;
        for (let i = 1; i <= daysInMonth; i++) { tSumRow += `<td class="text-center text-xs text-slate-600" id="coltotal-tek-${i}">${colT[i]}</td>`; sumT += colT[i]; }
        tSumRow += `<td class="sticky right-0 bg-orange-50 z-20 border-l-2 border-slate-200 text-center text-xs font-black text-orange-700 font-mono" id="grandtotal-tek">${sumT}</td></tr>`;

        // Dikkan'a özel Toplam satırları
        let c8SumRow = '';
        let g2SumRow = '';
        if (isDikkan) {
            c8SumRow = `<tr class="bg-amber-50 font-bold total-row"><td colspan="2" class="sticky left-0 bg-inherit z-20 border-r-2 border-slate-200 px-4 py-3 text-right text-[10px] text-amber-600 uppercase tracking-widest">8 Çıkışı Top.:</td>`;
            for (let i = 1; i <= daysInMonth; i++) { c8SumRow += `<td class="text-center text-xs text-amber-600" id="coltotal-cikis8-${i}">${colC8[i]}</td>`; sumC8 += colC8[i]; }
            c8SumRow += `<td class="sticky right-0 bg-amber-100 z-20 border-l-2 border-slate-200 text-center text-xs font-black text-amber-700 font-mono" id="grandtotal-cikis8">${sumC8}</td></tr>`;

            g2SumRow = `<tr class="bg-purple-50 font-bold total-row"><td colspan="2" class="sticky left-0 bg-inherit z-20 border-r-2 border-slate-200 px-4 py-3 text-right text-[10px] text-purple-600 uppercase tracking-widest">20:30 Giriş Top.:</td>`;
            for (let i = 1; i <= daysInMonth; i++) { g2SumRow += `<td class="text-center text-xs text-purple-600" id="coltotal-giris2030-${i}">${colG2[i]}</td>`; sumG2 += colG2[i]; }
            g2SumRow += `<td class="sticky right-0 bg-purple-100 z-20 border-l-2 border-slate-200 text-center text-xs font-black text-purple-700 font-mono" id="grandtotal-giris2030">${sumG2}</td></tr>`;
        }

        let gSumRow = `<tr class="bg-slate-800 text-white font-black total-row"><td colspan="2" class="sticky left-0 bg-inherit z-20 border-r-2 border-slate-200 px-4 py-4 text-right text-[10px] uppercase tracking-widest">Genel Toplam:</td>`;
        for (let i = 1; i <= daysInMonth; i++) { gSumRow += `<td class="text-center text-xs" id="geneltotal-col-${i}">${colV[i] + colT[i] + colC8[i] + colG2[i] + colM[i]}</td>`; sumM += colM[i]; }
        gSumRow += `<td class="sticky right-0 bg-slate-900 z-20 border-l-2 border-slate-700 text-center text-sm font-mono" id="geneltotal-grand">${sumV + sumT + sumC8 + sumG2 + sumM}</td></tr>`;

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
    td.className = "";
    const uv = val.toUpperCase();
    if (uv === 'X') td.classList.add('cell-x'); else if (uv === 'R') td.classList.add('cell-r'); else if (uv === 'İ' || uv === 'I') td.classList.add('cell-i');
    const daysInMonth = new Date(year, ay, 0).getDate();
    recalcAllTotals(daysInMonth);
}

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
// Başlıkta fabrika, dönem ve filtreler; her araç bloğu sayfa arasında bölünmez; tablo başlığı her sayfada tekrar eder.
window.handlePrint = function() {
    const branding = window.CompanyBranding;
    const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const num = v => { const x = parseInt(v, 10); return isNaN(x) ? 0 : x; };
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
        { f: 'cikis_8', label: '8 Çıkışı', cls: 'k-c8' },
        { f: 'giris_2030', label: '20:30 Giriş', cls: 'k-g2' },
        { f: 'mesai', label: 'Mesai', cls: 'k-m' },
    ] : []);
    const STATUS = { X: 'Tatil', R: 'Rapor', 'İ': 'İzin', I: 'İzin' };

    // Filtreye uyan araçlar (plakaya göre sıralı)
    const vehicles = isolatedAraclar.filter(a => {
        const mV = (sId === 'ALL' || a.id.toString() === sId);
        const mO = (sOwner === 'TÜMÜ' || (a.mulkiyet || 'Diğer').toUpperCase() === sOwner);
        const mB = (!sBolge || a.bolge === sBolge);
        return mV && mO && mB;
    }).slice().sort((a, b) => String(a.plaka).localeCompare(String(b.plaka), 'tr'));
    const filtered = sId !== 'ALL' || sOwner !== 'TÜMÜ' || sBolge;

    const colTot = {}; KINDS.forEach(k => { colTot[k.f] = new Array(dim + 1).fill(0); });
    const grand = {}; KINDS.forEach(k => { grand[k.f] = 0; });
    const statusCount = {}, statusSeen = new Set(); // araç-gün başına bir kez sayılır
    const workDays = new Set();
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
        KINDS.forEach(k => {
            vals[k.f].forEach((v, idx) => {
                const n = num(v);
                colTot[k.f][idx + 1] += n; grand[k.f] += n;
                if (n) workDays.add(idx);
                const st = STATUS[v.toLocaleUpperCase('tr-TR')];
                const sk = `${arac.id}|${b}|${idx}|${st}`;
                if (st && !statusSeen.has(sk)) { statusSeen.add(sk); statusCount[st] = (statusCount[st] || 0) + 1; }
            });
        });
        blocks.push({ arac, vals, rowTot });
    });

    const regions = new Set(blocks.map(x => x.arac.bolge));
    const showRegion = regions.size > 1;
    const cell = (v, d) => {
        const u = v.toLocaleUpperCase('tr-TR');
        const st = u === 'X' ? ' s-x' : u === 'R' ? ' s-r' : (u === 'İ' || u === 'I') ? ' s-i' : '';
        return `<td class="d${d.we ? ' we' : ''}${st}">${esc(v)}</td>`;
    };

    let body = '';
    blocks.forEach((blk, bi) => {
        const { arac, vals, rowTot } = blk;
        // Dikkan ek kalemleri yalnızca o araçta değer varsa basılır (kâğıt tasarrufu)
        const kinds = KINDS.filter(k => k.always || vals[k.f].some(Boolean));
        const mk = String(arac.mulkiyet || '').toLocaleLowerCase('tr-TR');
        const sub = [showRegion ? arac.bolge : '', mk ? mk.charAt(0).toLocaleUpperCase('tr-TR') + mk.slice(1) : ''].filter(Boolean).join(' · ');
        body += `<tbody class="veh${bi % 2 ? ' alt' : ''}">` + kinds.map((k, ki) => `<tr class="${k.cls}">`
            + (ki === 0 ? `<td class="plate" rowspan="${kinds.length}"><b>${esc(arac.plaka)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</td>` : '')
            + `<td class="kind">${k.label}</td>`
            + days.map((d, idx) => cell(vals[k.f][idx], d)).join('')
            + `<td class="tot">${rowTot[k.f] || ''}</td></tr>`).join('') + '</tbody>';
    });

    // Gün toplamları
    const totKinds = KINDS.filter(k => k.always || grand[k.f]);
    let foot = '<tbody class="sum">' + totKinds.map(k => `<tr class="${k.cls}"><td colspan="2" class="sum-l">${k.label} toplamı</td>`
        + days.map(d => `<td class="d${d.we ? ' we' : ''}">${colTot[k.f][d.i] || ''}</td>`).join('')
        + `<td class="tot">${grand[k.f]}</td></tr>`).join('');
    if (totKinds.length > 1) {
        let g = 0;
        foot += '<tr class="grand"><td colspan="2" class="sum-l">Günlük toplam</td>' + days.map(d => {
            const t = totKinds.reduce((s, k) => s + colTot[k.f][d.i], 0); g += t;
            return `<td class="d">${t || ''}</td>`;
        }).join('') + `<td class="tot">${g}</td></tr>`;
    }
    foot += '</tbody>';

    const filters = [sBolge ? `Bölge: ${sBolge}` : '', sOwner !== 'TÜMÜ' ? `Mülkiyet: ${sOwnerRaw}` : '', sId !== 'ALL' ? `Plaka: ${vehicles[0]?.plaka || ''}` : ''].filter(Boolean);
    const first = `01.${mStr}.${y}`, last = `${String(dim).padStart(2, '0')}.${mStr}.${y}`;
    const chips = [
        ['Araç', blocks.length],
        ...totKinds.map(k => [k.label, grand[k.f]]),
        ['Çalışılan gün', workDays.size],
        ...Object.entries(statusCount).map(([k, v]) => [k, v]),
    ].map(([l, v]) => `<div class="chip"><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join('');
    const legend = Object.keys(statusCount).length
        ? `<span><i class="sw s-x"></i>X Tatil</span><span><i class="sw s-r"></i>R Rapor</span><span><i class="sw s-i"></i>İ İzin</span>` : '';
    const ncol = dim + 3;

    const css = `
.pz{font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#0f172a;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pz .company-print-header{margin:0 0 6px;padding:0 0 6px;border-bottom:2px solid #0f172a}
.pz .company-print-heading h1{font-size:17px}
.pz .company-print-heading p{font-size:9.5px;color:#334155;margin-top:3px}
.pz .eyebrow{font:800 8px/1 Inter,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#64748b;margin:0 0 3px}
.pz .chips{display:flex;flex-wrap:wrap;gap:4px;margin:0 0 6px}
.pz .chip{display:flex;align-items:baseline;gap:5px;border:1px solid #cbd5e1;border-radius:4px;padding:2px 7px;font-size:8.5px;color:#475569}
.pz .chip b{font-size:11px;color:#0f172a}
.pz table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:8px}
.pz th,.pz td{border:1px solid #cbd5e1;padding:0;height:13px;text-align:center;vertical-align:middle;overflow:hidden;white-space:nowrap}
.pz thead th{background:#0f172a;color:#fff;font-weight:700;font-size:7.5px;line-height:1.05;padding:2px 0}
.pz thead th small{display:block;font-weight:500;font-size:6px;opacity:.75}
.pz thead th.we{background:#334155}
.pz thead tr.cap th{background:#fff;color:#64748b;border:0;text-align:right;font-weight:600;font-size:7px;padding:0 0 2px}
.pz col.c-plate{width:21mm}.pz col.c-kind{width:12mm}.pz col.c-tot{width:9mm}
.pz tbody.veh{break-inside:avoid;page-break-inside:avoid}
.pz tbody.veh tr:first-child td{border-top:1.2px solid #64748b}
.pz tbody.alt td{background:#f8fafc}
.pz td.plate{text-align:left;padding:0 3px;white-space:normal;line-height:1.15}
.pz td.plate b{display:block;font-size:8.5px;letter-spacing:.02em}
.pz td.plate small{display:block;font-size:6.2px;color:#64748b}
.pz td.kind{text-align:left;padding:0 3px;font-size:6.8px;font-weight:700;color:#475569;text-transform:uppercase}
.pz td.we{background:#eef2f7}
.pz tbody.alt td.we{background:#e7ecf3}
.pz td.tot{font-weight:800;background:#f1f5f9;font-size:8.5px}
.pz tr.k-v td.tot{color:#3730a3}.pz tr.k-t td.tot{color:#c2410c}
.pz tr.k-c8 td.kind{color:#b45309}.pz tr.k-g2 td.kind{color:#7c3aed}
.pz td.s-x,.pz i.s-x{background:#fee2e2!important;color:#991b1b;font-weight:800}
.pz td.s-r,.pz i.s-r{background:#fef3c7!important;color:#92400e;font-weight:800}
.pz td.s-i,.pz i.s-i{background:#f3e8ff!important;color:#6b21a8;font-weight:800}
.pz tbody.sum{break-inside:avoid;page-break-inside:avoid}
.pz tbody.sum tr:first-child td{border-top:2px solid #0f172a}
.pz tbody.sum td{font-weight:700;background:#f8fafc}
.pz td.sum-l{text-align:right;padding:0 4px;font-size:7px;text-transform:uppercase;color:#334155}
.pz tr.grand td{background:#0f172a!important;color:#fff;font-weight:800;border-color:#0f172a}
.pz .after{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-top:6px;break-inside:avoid;page-break-inside:avoid}
.pz .legend{display:flex;gap:10px;font-size:7.5px;color:#475569;align-items:center}
.pz .legend .sw{display:inline-block;width:9px;height:9px;border:1px solid #cbd5e1;margin-right:3px;vertical-align:-1px}
.pz .sign{display:flex;gap:10px}
.pz .sign div{width:44mm;border-top:1px solid #64748b;padding-top:2px;margin-top:14px;font-size:7.5px;color:#475569;text-align:center}
.pz .platform-print-footer{margin-top:6px;padding-top:4px}`;

    const head = `<thead>
<tr class="cap"><th colspan="${ncol}">${esc(fabrika)} · ${esc(donem)} servis puantajı</th></tr>
<tr><th>Plaka</th><th>Tür</th>${days.map(d => `<th class="${d.we ? 'we' : ''}">${d.i}<small>${GUN[d.wd]}</small></th>`).join('')}<th>Top.</th></tr></thead>`;

    const subtitle = `${donem} dönemi · ${first} – ${last}` + (filters.length ? ' · ' + filters.join(' · ') : ' · Tüm araçlar');
    const empty = blocks.length ? '' : `<p style="font-size:10px;color:#64748b;margin:10px 0">Bu dönem ve filtre için yazdırılacak puantaj yok.</p>`;
    const h = `<div class="pz"><style>${branding.getPrintStyles()}${css}</style>
<p class="eyebrow">Servis puantajı</p>
${branding.getPrintHeader({ title: fabrika, subtitle })}
<div class="chips">${chips}</div>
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
