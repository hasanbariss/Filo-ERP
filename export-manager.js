/**
 * export-manager.js
 * Utilty functions for exporting data to Excel and PDF formats.
 */

window.exportTableToExcel = async function (tableId, filename) {
    const table = document.getElementById(tableId);
    if (!table) {
        console.error("Table not found:", tableId);
        return;
    }
    await window.ensureXLSX?.();

    // Create worksheet
    const wb = XLSX.utils.table_to_book(table, { sheet: "Data" });

    // Download
    XLSX.writeFile(wb, `${filename || 'export'}.xlsx`);
};

window.exportTableToPDF = async function (tableId, title) {
    await window.ensureJsPDF?.();
    if (!window.jspdf) { alert('PDF kütüphanesi yüklenemedi.'); return; }
    if (typeof window.loadPDFFont === 'function') await window.loadPDFFont();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('p', 'pt', 'a4');

    // Register fonts if available (Turkish support)
    let pdfFont = false;
    if (typeof window.registerPdfFonts === 'function') {
        pdfFont = window.registerPdfFonts(doc);
    }

    const table = document.getElementById(tableId);
    if (!table) {
        console.error("Table not found:", tableId);
        return;
    }

    window.CompanyBranding.addPdfBranding(doc, { title: title || 'Rapor' });

    // AutoTable plugin
    doc.autoTable({
        html: `#${tableId}`,
        startY: 68,
        styles: {
            fontSize: 8,
            cellPadding: 3,
            font: 'helvetica', // Fallback, will be overridden if custom font set
        },
        headStyles: {
            fillColor: [13, 15, 17], // Baris.Flow dark theme
            textColor: [255, 255, 255]
        },
        alternateRowStyles: {
            fillColor: [245, 245, 245]
        },
        margin: { top: 68 },
        // Use custom font for Turkish
        didParseCell: function (data) {
            if (pdfFont) {
                data.cell.styles.font = pdfFont;
            }
        }
    });

    doc.save(`${title || 'export'}.pdf`);
};

window.exportTaseronData = function () {
    const activeTab = document.querySelector('[id^="taseron-content-"]:not(.hidden)');
    if (!activeTab) return;

    const id = activeTab.id.replace('taseron-content-', '');
    if (id === 'liste') window.exportFleetScope('TAŞERON');
    if (id === 'hakedis') window.exportTableToExcel('taseron-hakedis-table', 'Taseron_Hakedis');
    if (id === 'sefer') window.exportTableToExcel('taseron-sefer-table', 'Taseron_Seferler');
};

// Global format currency for exports/ui
window.formatCurrency = function (value) {
    return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(value);
};
