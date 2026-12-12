// Hakediş > Dağıtım Analizi > Kârlılık — rapor çıktısı (Yazdır, PDF, Excel)
// Model DagitimKarlilik.core.report() ile hazırlanır; bu dosya yalnızca biçimlendirir. Hiçbir kayda yazmaz.
(function () {
    'use strict';
    if (typeof window === 'undefined') return;
    const win = window;
    const KALEM_LABEL = { tek: 'Tek', vardiya: 'Vardiya', cikis_8: '8 Çıkışı', giris_2030: '20:30 Giriş', mesai: 'Mesai' };
    const KALEMLER = Object.keys(KALEM_LABEL);
    const OWNER = { taseron: 'Taşeron', ozmal: 'Özmal', diger: 'Diğer' };
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const r2 = v => Math.round((v || 0) * 100) / 100;
    const n2 = v => r2(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const n0 = v => (v || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
    // Yazıcı/PDF için: eksi işareti ASCII (PDF yazı tipinde U+2212 olmayabilir)
    const tl = v => (v < 0 ? '-' : '') + n2(Math.abs(v));
    const tlHtml = v => (v < 0 ? '−₺' : '₺') + n2(Math.abs(v));
    const pct = v => (v == null ? '–' : (v < 0 ? '-%' : '%') + (Math.round(Math.abs(v) * 10) / 10).toLocaleString('tr-TR'));
    const chgTxt = (cur, old) => { if (!old && !cur) return '–'; if (!old) return 'yeni'; const v = ((cur - old) / Math.abs(old)) * 100; return Math.abs(v) < 0.05 ? 'aynı' : (v > 0 ? '+' : '-') + '%' + (Math.round(Math.abs(v) * 10) / 10).toLocaleString('tr-TR'); };
    const chg = chgTxt;
    const qtyText = q => KALEMLER.filter(k => q[k] > 0).map(k => `${KALEM_LABEL[k]} ${n0(q[k])}`).join(', ') || '–';
    const kalemList = a => a.map(k => KALEM_LABEL[k] || k).join(', ');
    const HOW = [
        ['Gelir', 'Fabrikaya fatura kesildiyse faturanın KDV hariç tutarı; kesilmediyse adet × fabrika fiyatı (tahmini).'],
        ['Taşerona ödenen', 'Hakediş adetleri × taşeron fiyatı (Fiyatlar sekmesinde girilmediyse hakedişteki araç fiyatı). "Ödeme yok" işaretli aracın ödemesi 0 sayılır.'],
        ['Özmal yakıt', 'Aracın o ayki yakıtı, çalıştığı fabrikalara adet payına göre bölünür. Bakım, sigorta ve personel giderleri dahil değildir.']
    ];
    const fileName = (meta, ext) => `karlilik-raporu-${meta.from}_${meta.to}.${ext}`;

    // Fabrika satırı: [ad, kaynak, gelir, taşeron ödemesi, komisyon, yakıt, özmal kârı, net kâr, marj]
    const fabLine = f => ({ ad: f.ad, kaynak: f.kaynak, gelir: f.t.gelir, tas: f.t.tasMaliyet, kom: f.t.taseron.kar, yakit: f.t.yakit, ozk: f.t.ozmal.kar, kar: f.t.kar, marj: f.t.marj, hasTas: f.t.taseron.arac.size > 0, hasOz: f.t.ozmal.arac.size > 0 });

    // =================== Yazdır (HTML) ===================
    function html(model, meta, o) {
        const T = model.T;
        let sec = 0; const h2 = t => `<h2><span class="n">${++sec}</span>${esc(t)}</h2>`;
        const cls = v => (v < 0 ? 'neg' : '');
        const pct = v => (v == null ? '–' : (v < 0 ? '−%' : '%') + (Math.round(Math.abs(v) * 10) / 10).toLocaleString('tr-TR'));
        const chg = (cur, old) => chgTxt(cur, old).replace(/^-/, '−');
        const fabH = h2('Fabrika özeti');
        const fabRows = model.fabs.map(fabLine);
        const fabTable = `<table><thead><tr><th class="l">Fabrika</th><th>Gelir</th><th>Taşerona ödenen</th><th>Komisyon</th><th>Özmal yakıt</th><th>Özmal kârı</th><th>Net kâr</th><th>Marj</th></tr></thead><tbody>
${fabRows.map(f => `<tr><td class="l">${esc(f.ad)}<span class="sub">${esc(f.kaynak)}</span></td><td>${tlHtml(f.gelir)}</td><td>${f.tas ? tlHtml(-f.tas) : '–'}</td><td class="${cls(f.kom)}">${f.hasTas ? tlHtml(f.kom) : '–'}</td><td>${f.yakit ? tlHtml(-f.yakit) : '–'}</td><td class="${cls(f.ozk)}">${f.hasOz ? tlHtml(f.ozk) : '–'}</td><td class="b ${cls(f.kar)}">${tlHtml(f.kar)}</td><td class="${cls(f.marj)}">${pct(f.marj)}</td></tr>`).join('') || '<tr><td colspan="8" class="none">Kayıt yok</td></tr>'}
</tbody><tfoot><tr><td class="l">Toplam</td><td>${tlHtml(T.gelir)}</td><td>${T.tasMaliyet ? tlHtml(-T.tasMaliyet) : '–'}</td><td>${tlHtml(T.taseron.kar)}</td><td>${T.yakit ? tlHtml(-T.yakit) : '–'}</td><td>${tlHtml(T.ozmal.kar)}</td><td>${tlHtml(T.kar)}</td><td>${pct(T.marj)}</td></tr></tfoot></table>`;
        const monthly = o.aylik && model.monthly.length > 1 ? `${h2('Ay ay kârlılık')}<table><thead><tr><th class="l">Ay</th><th>Gelir</th><th>Taşerona ödenen</th><th>Özmal yakıt</th><th>Net kâr</th><th>Marj</th></tr></thead><tbody>
${model.monthly.map(m => `<tr><td class="l">${esc(meta.monthLabel(m.donem))}</td><td>${tlHtml(m.t.gelir)}</td><td>${tlHtml(-m.t.tasMaliyet)}</td><td>${tlHtml(-m.t.yakit)}</td><td class="b ${cls(m.t.kar)}">${tlHtml(m.t.kar)}</td><td>${pct(m.t.marj)}</td></tr>`).join('')}
</tbody></table>` : '';
        const c = model.cmp;
        const karsi = o.karsi && c ? `${h2(`Önceki ayla karşılaştırma (${meta.monthLabel(c.prev)} → ${meta.monthLabel(c.last)})`)}<table><thead><tr><th class="l">Fabrika</th><th>Gelir ${esc(meta.monthShort(c.prev))}</th><th>Gelir ${esc(meta.monthShort(c.last))}</th><th>Değişim</th><th>Net kâr ${esc(meta.monthShort(c.prev))}</th><th>Net kâr ${esc(meta.monthShort(c.last))}</th><th>Değişim</th></tr></thead><tbody>
${c.fabs.map(f => `<tr><td class="l">${esc(f.ad)}</td><td>${tlHtml(f.o.gelir)}</td><td>${tlHtml(f.c.gelir)}</td><td>${chg(f.c.gelir, f.o.gelir)}</td><td class="${cls(f.o.kar)}">${tlHtml(f.o.kar)}</td><td class="b ${cls(f.c.kar)}">${tlHtml(f.c.kar)}</td><td>${chg(f.c.kar, f.o.kar)}</td></tr>`).join('')}
</tbody><tfoot><tr><td class="l">Toplam</td><td>${tlHtml(c.O.gelir)}</td><td>${tlHtml(c.C.gelir)}</td><td>${chg(c.C.gelir, c.O.gelir)}</td><td>${tlHtml(c.O.kar)}</td><td>${tlHtml(c.C.kar)}</td><td>${chg(c.C.kar, c.O.kar)}</td></tr></tfoot></table>` : '';
        const cars = o.araclar && model.fabs.length ? `${h2('Fabrika bazında araçlar')}${model.fabs.map(f => `<div class="fab">
<div class="fabhead"><h3>${esc(f.ad)}</h3><div class="fabtot"><span><small>Gelir</small><b>${tlHtml(f.t.gelir)}</b></span><span><small>Net kâr</small><b class="${cls(f.t.kar)}">${tlHtml(f.t.kar)}</b></span><span><small>Marj</small><b>${pct(f.t.marj)}</b></span></div></div>
<table class="cars"><thead><tr><th class="l">Plaka</th><th class="l">Tür</th><th class="l">Adet</th><th>Gelir</th><th>Gider</th><th>Kâr</th><th>Marj</th></tr></thead><tbody>
${f.cars.map(x => `<tr class="${x.odemeYok ? 'np' : ''}"><td class="l b">${esc(x.plaka)}${x.sahip ? `<span class="sub">${esc(x.sahip)}</span>` : ''}</td><td class="l"><span class="own own-${x.owner}">${OWNER[x.owner] || ''}</span></td><td class="l q">${esc(qtyText(x.q))}</td><td>${tlHtml(x.gelir)}</td><td>${x.gider ? tlHtml(-x.gider) : '₺0,00'}<span class="sub">${esc(x.giderTuru)}</span></td><td class="b ${cls(x.kar)}">${tlHtml(x.kar)}</td><td>${pct(x.marj)}</td></tr>`).join('')}
</tbody></table></div>`).join('')}` : '';
        const warn = model.warnings.length ? `<div class="warn"><b>Eksik fiyat:</b> ${model.warnings.map(w => `${esc(w.fabrika)} (${[w.satis.length ? 'fabrika fiyatı: ' + kalemList(w.satis) : '', w.tas.length ? 'taşeron fiyatı: ' + kalemList(w.tas) : ''].filter(Boolean).join('; ')})`).join(' · ')}. Bu adetler hesaba girmedi.</div>` : '';
        const css = `
@page{size:A4 ${o.orient === 'landscape' ? 'landscape' : 'portrait'};margin:12mm}
*{box-sizing:border-box}body{margin:0;font-family:Inter,"Segoe UI",Arial,sans-serif;color:#0f172a;font-size:11px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:14px}
h1{margin:0 0 6px;font-size:20px}.brand{font-weight:800;color:#ff6b4a;font-size:15px}
.meta{display:flex;flex-wrap:wrap;gap:4px 18px}.meta span{display:flex;gap:6px}.meta i{font-style:normal;color:#64748b}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px}
.kpi{border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px}.kpi small{display:block;color:#64748b;font-weight:600}.kpi b{display:block;font-size:16px;margin:2px 0}.kpi span{color:#64748b;font-size:10px}
.kpi.main{background:#0f172a;color:#fff;border-color:#0f172a}.kpi.main small,.kpi.main span{color:#cbd5e1}
h2{font-size:13px;margin:16px 0 8px;display:flex;align-items:center;gap:8px;break-after:avoid}
.n{display:inline-flex;width:20px;height:20px;border-radius:50%;background:#0f172a;color:#fff;align-items:center;justify-content:center;font-size:11px}
table{width:100%;border-collapse:separate;border-spacing:0;font-variant-numeric:tabular-nums}
th,td{padding:5px 7px;text-align:right;border-bottom:1px solid #e2e8f0;vertical-align:top}
thead th{background:#f1f5f9;color:#475569;font-weight:700;font-size:10px}
thead th:first-child{border-top-left-radius:8px}thead th:last-child{border-top-right-radius:8px}
.l{text-align:left}.b{font-weight:800}.neg{color:#dc2626}
.sub{display:block;font-size:9px;color:#64748b;font-weight:400}
tfoot td{font-weight:800;background:#0f172a;color:#fff;border:none}
tfoot td:first-child{border-bottom-left-radius:8px}tfoot td:last-child{border-bottom-right-radius:8px}
thead{display:table-header-group}tr{break-inside:avoid}
.fab{margin-top:12px;break-inside:avoid-page}
.fabhead{display:flex;justify-content:space-between;align-items:center;gap:10px;background:#0f172a;color:#fff;border-radius:10px;padding:6px 6px 6px 12px;margin-bottom:6px;break-after:avoid}
.fabhead h3{margin:0;font-size:13px}.fabtot{display:flex;gap:5px}
.fabtot span{display:flex;align-items:baseline;gap:6px;background:#fff;color:#0f172a;border-radius:6px;padding:3px 9px}.fabtot small{font-size:9px;color:#64748b;font-weight:600}.fabtot b{font-size:12px}
.cars .q{font-size:10px;color:#334155}
.own{font-size:9px;font-weight:700;padding:1px 6px;border-radius:999px;background:#e2e8f0}.own-taseron{background:#ede9fe;color:#6d28d9}.own-ozmal{background:#d1fae5;color:#047857}
tr.np td{background:#fffbeb}
.warn{margin-top:12px;padding:8px 10px;border-radius:8px;background:#fffbeb;border:1px solid #fcd34d;color:#92400e}
.how{margin-top:14px;padding:8px 10px;border-left:3px solid #ff6b4a;background:#f8fafc;border-radius:6px}.how p{margin:2px 0}
.none{text-align:center;color:#94a3b8}
.foot{margin-top:14px;color:#94a3b8;font-size:9px;display:flex;justify-content:space-between}
@media screen{body{background:#e2e8f0;padding:20px 0}.sheet{width:${o.orient === 'landscape' ? '297mm' : '210mm'};margin:0 auto;background:#fff;padding:12mm;border-radius:6px}}`;
        const body = `<div class="top"><div><h1>${esc(meta.title)}</h1><div class="meta"><span><i>Dönem</i><b>${esc(meta.period)}</b></span><span><i>Fabrikalar</i><b>${esc(meta.fabrikalar)}</b></span><span><i>Araçlar</i><b>${esc(meta.araclar)}</b></span></div></div>${meta.company ? `<div class="brand">${esc(meta.company)}</div>` : ''}</div>
<div class="kpis">
  <div class="kpi"><small>Gelir</small><b>${tlHtml(T.gelir)}</b><span>${esc(model.kaynak === 'Fatura' ? 'Kesilen faturalardan (KDV hariç)' : model.kaynak || '')}</span></div>
  <div class="kpi"><small>Taşerona ödenen</small><b>${tlHtml(T.tasMaliyet)}</b><span>Komisyon ${tlHtml(T.taseron.kar)} · ${pct(T.taseron.marj)}</span></div>
  <div class="kpi"><small>Özmal yakıt</small><b>${tlHtml(T.yakit)}</b><span>Özmal kârı ${tlHtml(T.ozmal.kar)} · ${pct(T.ozmal.marj)}</span></div>
  <div class="kpi main"><small>Net kâr</small><b>${tlHtml(T.kar)}</b><span>Marj ${pct(T.marj)} · ${model.fabs.length} fabrika · ${T.arac.size} araç</span></div>
</div>
${fabH}${fabTable}
${monthly}${karsi}${cars}${warn}
<div class="how">${HOW.map(([a, b]) => `<p><b>${esc(a)}:</b> ${esc(b)}</p>`).join('')}</div>
<div class="foot"><span>Hazırlanma: ${esc(new Date().toLocaleString('tr-TR'))}</span><span>${esc(meta.company || '')}</span></div>`;
        return `<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8"><title>${esc(meta.title)} — ${esc(meta.period)}</title><style>${css}</style></head><body><div class="sheet">${body}</div></body></html>`;
    }

    // =================== PDF ===================
    async function pdf(model, meta, o) {
        if (typeof win.ensureJsPDF === 'function') await win.ensureJsPDF();
        if (!win.jspdf || !win.jspdf.jsPDF || typeof win.jspdf.jsPDF.API.autoTable !== 'function') throw new Error('PDF kütüphanesi yüklenemedi.');
        if (typeof win.loadPDFFont === 'function') { try { await win.loadPDFFont(); } catch (e) { /* yedek yazı tipi */ } }
        const land = o.orient === 'landscape';
        const doc = new win.jspdf.jsPDF(land ? 'l' : 'p', 'pt', 'a4');
        const font = typeof win.registerPdfFonts === 'function' ? win.registerPdfFonts(doc) : false;
        const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
        const TOP = 50, SIDE = 30, BOTTOM = 34, fs = 8.5;
        const setF = () => doc.setFont(font || 'helvetica', 'normal');
        const T = model.T;
        const pageHeader = () => {
            setF(); doc.setFontSize(13); doc.setTextColor(17, 24, 39); doc.text(meta.title, SIDE, 22);
            doc.setFontSize(8.5); doc.setTextColor(90, 98, 110);
            doc.text(doc.splitTextToSize(`Dönem: ${meta.period}    Fabrikalar: ${meta.fabrikalar}    Araçlar: ${meta.araclar}    Tutarlar TL`, W - SIDE * 2 - 90)[0], SIDE, 35);
            if (meta.company) { doc.setFontSize(11); doc.setTextColor(255, 107, 74); doc.text(meta.company, W - SIDE, 22, { align: 'right' }); }
            doc.setDrawColor(17, 24, 39); doc.setLineWidth(0.8); doc.line(SIDE, 41, W - SIDE, 41);
        };
        let y = TOP + 4;
        const ensure = need => { if (y + need > H - BOTTOM) { doc.addPage(); y = TOP + 4; } };
        const heading = (txt, size) => { ensure(44); setF(); doc.setFontSize(size || 11); doc.setTextColor(17, 24, 39); doc.text(txt, SIDE, y + 8); y += (size || 11) + 8; };
        const NEG = [220, 38, 38];
        const base = {
            margin: { top: TOP + 4, left: SIDE, right: SIDE, bottom: BOTTOM }, theme: 'grid',
            styles: { font: font || 'helvetica', fontStyle: 'normal', fontSize: fs, cellPadding: { top: 3, bottom: 3, left: 4, right: 4 }, lineColor: [226, 232, 240], lineWidth: 0.5, textColor: [17, 24, 39], halign: 'right', valign: 'middle', overflow: 'linebreak' },
            headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'normal', halign: 'center', fontSize: fs - 0.5 },
            footStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'normal' },
            columnStyles: { 0: { halign: 'left' } }, didDrawPage: pageHeader, showFoot: 'lastPage', showHead: 'everyPage'
        };
        // negCols: bu sütunlardaki eksi değerler kırmızı
        const table = (opts, negCols) => {
            const cs = opts.columnStyles || base.columnStyles;
            doc.autoTable(Object.assign({}, base, { startY: y }, opts, {
                didParseCell: d => {
                    if (d.section === 'foot' && cs[d.column.index] && cs[d.column.index].halign) d.cell.styles.halign = cs[d.column.index].halign;
                    if (d.section === 'body' && negCols && negCols.includes(d.column.index) && /^-\d/.test(String(d.cell.raw))) d.cell.styles.textColor = NEG;
                    if (opts.rowFill && d.section === 'body' && opts.rowFill(d.row.index)) d.cell.styles.fillColor = [255, 251, 235];
                    if (opts.cell) opts.cell(d);
                }
            }));
            y = doc.lastAutoTable.finalY + 14;
        };
        pageHeader();
        // Özet kutuları
        table({ body: [['Gelir', 'Taşerona ödenen', 'Özmal yakıt', 'Net kâr'], [tl(T.gelir), tl(T.tasMaliyet), tl(T.yakit), tl(T.kar)],
            [model.kaynak || '', `Komisyon ${tl(T.taseron.kar)} · ${pct(T.taseron.marj)}`, `Özmal kârı ${tl(T.ozmal.kar)} · ${pct(T.ozmal.marj)}`, `Marj ${pct(T.marj)} · ${model.fabs.length} fabrika · ${T.arac.size} araç`]],
            styles: Object.assign({}, base.styles, { halign: 'center' }), columnStyles: {},
            cell: d => {
                if (d.row.index === 0) { d.cell.styles.textColor = [100, 116, 139]; d.cell.styles.fontSize = fs - 0.5; }
                if (d.row.index === 1) { d.cell.styles.fontSize = fs + 4; if (/^-/.test(String(d.cell.raw))) d.cell.styles.textColor = NEG; }
                if (d.row.index === 2) { d.cell.styles.textColor = [100, 116, 139]; d.cell.styles.fontSize = fs - 1; }
                if (d.column.index === 3) { d.cell.styles.fillColor = [15, 23, 42]; if (d.row.index !== 1 || !/^-/.test(String(d.cell.raw))) d.cell.styles.textColor = d.row.index === 1 ? [255, 255, 255] : [203, 213, 225]; }
            } }, null);
        heading('1  Fabrika özeti');
        const fl = model.fabs.map(fabLine);
        table({ head: [['Fabrika', 'Gelir kaynağı', 'Gelir', 'Taşerona ödenen', 'Komisyon', 'Özmal yakıt', 'Özmal kârı', 'Net kâr', 'Marj']],
            body: fl.map(f => [f.ad, f.kaynak, tl(f.gelir), f.tas ? tl(-f.tas) : '–', f.hasTas ? tl(f.kom) : '–', f.yakit ? tl(-f.yakit) : '–', f.hasOz ? tl(f.ozk) : '–', tl(f.kar), pct(f.marj)]),
            foot: [['Toplam', '', tl(T.gelir), tl(-T.tasMaliyet), tl(T.taseron.kar), tl(-T.yakit), tl(T.ozmal.kar), tl(T.kar), pct(T.marj)]],
            columnStyles: { 0: { halign: 'left' }, 1: { halign: 'left' } } }, [4, 6, 7, 8]);
        let n = 1;
        if (o.aylik && model.monthly.length > 1) {
            heading(`${++n}  Ay ay kârlılık`);
            table({ head: [['Ay', 'Gelir', 'Taşerona ödenen', 'Özmal yakıt', 'Net kâr', 'Marj']],
                body: model.monthly.map(m => [meta.monthLabel(m.donem), tl(m.t.gelir), tl(-m.t.tasMaliyet), tl(-m.t.yakit), tl(m.t.kar), pct(m.t.marj)]) }, [4, 5]);
        }
        const c = model.cmp;
        if (o.karsi && c) {
            heading(`${++n}  Önceki ayla karşılaştırma (${meta.monthLabel(c.prev)} → ${meta.monthLabel(c.last)})`);
            table({ head: [['Fabrika', `Gelir ${meta.monthShort(c.prev)}`, `Gelir ${meta.monthShort(c.last)}`, 'Değişim', `Net kâr ${meta.monthShort(c.prev)}`, `Net kâr ${meta.monthShort(c.last)}`, 'Değişim']],
                body: c.fabs.map(f => [f.ad, tl(f.o.gelir), tl(f.c.gelir), chg(f.c.gelir, f.o.gelir), tl(f.o.kar), tl(f.c.kar), chg(f.c.kar, f.o.kar)]),
                foot: [['Toplam', tl(c.O.gelir), tl(c.C.gelir), chg(c.C.gelir, c.O.gelir), tl(c.O.kar), tl(c.C.kar), chg(c.C.kar, c.O.kar)]] }, [4, 5]);
        }
        if (o.araclar && model.fabs.length) {
            heading(`${++n}  Fabrika bazında araçlar`);
            model.fabs.forEach(f => {
                ensure(70);
                doc.setFillColor(15, 23, 42); doc.roundedRect(SIDE, y, W - SIDE * 2, 20, 4, 4, 'F');
                setF(); doc.setFontSize(10.5); doc.setTextColor(255, 255, 255); doc.text(String(f.ad), SIDE + 8, y + 13.5);
                doc.setFontSize(8.5); doc.text(`Gelir ${tl(f.t.gelir)}    Net kâr ${tl(f.t.kar)}    Marj ${pct(f.t.marj)}`, W - SIDE - 8, y + 13.5, { align: 'right' });
                y += 26;
                table({ head: [['Plaka', 'Tür', 'Firma', 'Adet', 'Gelir', 'Gider', 'Gider türü', 'Kâr', 'Marj']],
                    body: f.cars.map(x => [x.plaka, OWNER[x.owner] || '', x.sahip, qtyText(x.q), tl(x.gelir), tl(-x.gider), x.giderTuru, tl(x.kar), pct(x.marj)]),
                    columnStyles: { 0: { halign: 'left' }, 1: { halign: 'left' }, 2: { halign: 'left' }, 3: { halign: 'left', cellWidth: land ? 150 : 95 }, 6: { halign: 'left' } },
                    rowFill: i => !!f.cars[i].odemeYok }, [7, 8]);
            });
        }
        if (model.warnings.length) {
            heading('Eksik fiyat', 10); setF(); doc.setFontSize(fs); doc.setTextColor(146, 64, 14);
            const t = model.warnings.map(w => `${w.fabrika}: ${[w.satis.length ? 'fabrika fiyatı ' + kalemList(w.satis) : '', w.tas.length ? 'taşeron fiyatı ' + kalemList(w.tas) : ''].filter(Boolean).join('; ')}`).join('\n') + '\nBu adetler hesaba girmedi.';
            const lines = doc.splitTextToSize(t, W - SIDE * 2); ensure(lines.length * 11); doc.text(lines, SIDE, y); y += lines.length * 11 + 8;
        }
        heading('Nasıl hesaplanıyor?', 10); setF(); doc.setFontSize(fs - 0.5); doc.setTextColor(55, 65, 81);
        HOW.forEach(([a, b]) => { const lines = doc.splitTextToSize(`${a}: ${b}`, W - SIDE * 2); ensure(lines.length * 10.5); doc.text(lines, SIDE, y); y += lines.length * 10.5 + 2; });
        const pages = doc.internal.getNumberOfPages();
        for (let i = 1; i <= pages; i++) {
            doc.setPage(i); setF(); doc.setFontSize(7.5); doc.setTextColor(120, 120, 120);
            doc.text(`Sayfa ${i} / ${pages}`, W - SIDE, H - 14, { align: 'right' });
            doc.text(`Hazırlanma: ${new Date().toLocaleString('tr-TR')}`, SIDE, H - 14);
        }
        doc.save(fileName(meta, 'pdf'));
    }

    // =================== Excel ===================
    async function excel(model, meta, o) {
        if (typeof win.ensureXLSX === 'function') await win.ensureXLSX();
        if (!win.XLSX) throw new Error('Excel kütüphanesi yüklenemedi.');
        const X = win.XLSX, wb = X.utils.book_new();
        const MONEY = '#,##0.00;[Red]-#,##0.00', PCT = '0.0"%";[Red]-0.0"%"';
        // fmts: sütun indeksi -> sayı biçimi (başlık satırından sonraki sayısal hücrelere uygulanır)
        const sheet = (name, aoa, fmts, widths) => {
            const head = [[meta.title], [`Dönem: ${meta.period}`], [`Fabrikalar: ${meta.fabrikalar}   Araçlar: ${meta.araclar}`], []];
            const ws = X.utils.aoa_to_sheet(head.concat(aoa));
            const range = X.utils.decode_range(ws['!ref']);
            for (let R = head.length + 1; R <= range.e.r; R++) {
                Object.keys(fmts || {}).forEach(C => { const a = X.utils.encode_cell({ r: R, c: +C }); if (ws[a] && ws[a].t === 'n') ws[a].z = fmts[C]; });
            }
            ws['!cols'] = (widths || (aoa[0] || []).map(() => 14)).map(w => ({ wch: w }));
            X.utils.book_append_sheet(wb, ws, name);
        };
        const T = model.T;
        {
            const aoa = [['Özet', 'Tutar (TL)', 'Not'],
                ['Gelir', r2(T.gelir), model.kaynak],
                ['Taşerona ödenen', r2(T.tasMaliyet), ''],
                ['Taşeron komisyonu', r2(T.taseron.kar), `Marj %${(Math.round(T.taseron.marj * 10) / 10).toLocaleString('tr-TR')}`],
                ['Özmal yakıt', r2(T.yakit), ''],
                ['Özmal kârı', r2(T.ozmal.kar), `Marj %${(Math.round(T.ozmal.marj * 10) / 10).toLocaleString('tr-TR')}`],
                ['Net kâr', r2(T.kar), `Marj %${(Math.round(T.marj * 10) / 10).toLocaleString('tr-TR')}`],
                [],
                ['Fabrika', 'Gelir kaynağı', 'Gelir', 'Taşerona ödenen', 'Komisyon', 'Özmal yakıt', 'Özmal kârı', 'Net kâr', 'Marj %']];
            model.fabs.map(fabLine).forEach(f => aoa.push([f.ad, f.kaynak, r2(f.gelir), r2(f.tas), r2(f.kom), r2(f.yakit), r2(f.ozk), r2(f.kar), Math.round(f.marj * 10) / 10]));
            aoa.push(['TOPLAM', '', r2(T.gelir), r2(T.tasMaliyet), r2(T.taseron.kar), r2(T.yakit), r2(T.ozmal.kar), r2(T.kar), Math.round(T.marj * 10) / 10]);
            if (model.warnings.length) { aoa.push([]); model.warnings.forEach(w => aoa.push(['Eksik fiyat', w.fabrika, [w.satis.length ? 'fabrika fiyatı: ' + kalemList(w.satis) : '', w.tas.length ? 'taşeron fiyatı: ' + kalemList(w.tas) : ''].filter(Boolean).join('; ')])); }
            aoa.push([]); HOW.forEach(([a, b]) => aoa.push([a, b]));
            sheet('Özet', aoa, { 1: MONEY, 2: MONEY, 3: MONEY, 4: MONEY, 5: MONEY, 6: MONEY, 7: MONEY, 8: PCT }, [28, 18, 16, 16, 16, 16, 16, 16, 10]);
        }
        if (model.monthly.length > 1) {
            const aoa = [['Ay', 'Gelir', 'Taşerona ödenen', 'Özmal yakıt', 'Net kâr', 'Marj %']];
            model.monthly.forEach(m => aoa.push([meta.monthLabel(m.donem), r2(m.t.gelir), r2(m.t.tasMaliyet), r2(m.t.yakit), r2(m.t.kar), Math.round(m.t.marj * 10) / 10]));
            sheet('Aylık', aoa, { 1: MONEY, 2: MONEY, 3: MONEY, 4: MONEY, 5: PCT }, [18, 16, 16, 16, 16, 10]);
        }
        const c = model.cmp;
        if (c) {
            const pc = (cur, old) => (old ? Math.round(((cur - old) / Math.abs(old)) * 1000) / 10 : '');
            const aoa = [['Fabrika', `Gelir ${meta.monthShort(c.prev)}`, `Gelir ${meta.monthShort(c.last)}`, 'Gelir değişim %', `Net kâr ${meta.monthShort(c.prev)}`, `Net kâr ${meta.monthShort(c.last)}`, 'Kâr değişim %']];
            c.fabs.forEach(f => aoa.push([f.ad, r2(f.o.gelir), r2(f.c.gelir), pc(f.c.gelir, f.o.gelir), r2(f.o.kar), r2(f.c.kar), pc(f.c.kar, f.o.kar)]));
            aoa.push(['TOPLAM', r2(c.O.gelir), r2(c.C.gelir), pc(c.C.gelir, c.O.gelir), r2(c.O.kar), r2(c.C.kar), pc(c.C.kar, c.O.kar)]);
            sheet('Karşılaştırma', aoa, { 1: MONEY, 2: MONEY, 3: PCT, 4: MONEY, 5: MONEY, 6: PCT }, [28, 16, 16, 14, 16, 16, 14]);
        }
        {
            const aoa = [['Fabrika', 'Plaka', 'Tür', 'Firma'].concat(KALEMLER.map(k => KALEM_LABEL[k]), ['Gelir', 'Gider', 'Gider türü', 'Kâr', 'Marj %', 'Ödeme yok', 'Eksik fiyat'])];
            model.fabs.forEach(f => f.cars.forEach(x => aoa.push([f.ad, x.plaka, OWNER[x.owner] || '', x.sahip].concat(KALEMLER.map(k => x.q[k] || 0),
                [r2(x.gelir), r2(x.gider), x.giderTuru, r2(x.kar), Math.round(x.marj * 10) / 10, x.odemeYok, kalemList(Array.from(x.eksik))]))));
            const b = 4 + KALEMLER.length;
            sheet('Araçlar', aoa, { [b]: MONEY, [b + 1]: MONEY, [b + 3]: MONEY, [b + 4]: PCT }, [24, 12, 10, 22, 8, 9, 10, 12, 8, 14, 14, 16, 14, 9, 11, 18]);
        }
        X.writeFile(wb, fileName(meta, 'xlsx'));
    }

    win.DagitimKarlilikRapor = { html, pdf, excel };
}());
