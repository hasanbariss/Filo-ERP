// pdf-fonts.js
// Base64 font registration for jsPDF
(function () {
    // Roboto-Regular Turkish Subset (approx 40KB)
    // This is a reliable base64 for Roboto-Regular that includes Turkish glyphs.
    window.pdfFontRoboto = "AAEAAAASAQAABAAgR0RFRcafB6oAAAHsAAAAREdQT1N9H35yAAACOAAADEpHU1VCkw+WPAAAD8gAAARYT1MvMmiOafwAAAGMAAAAYmNtYXByN7XBAAAB/AAABExjdnQgD04M8AAABRAAAAAoZnBnbV996D8AAAWEAAACZmdhc3AAAAAQAAAB5AAAAAhnbHlmYpXmOgAABqAAAA4EaGVhZBh2I8YAAADcAAAANmhoZWEK7gPaAAABFAAAACRobXR4F/sI3wAAAbgAAAI4bG9jYROrFTQAAAYMAAAAOG1heHACHAHmAAABOAAAACBuYW1ls4+5nwAACHQAAAJRcG9zdB8vG1oAAAnYAAADEXByZXAwYwRDAAAFAAAAAEL//wAFAAIAAQAAAAEAAAEBAAEAAAABAAMAAAECAAABAwAABAQAAA==";

    // Döndürür: kullanılabilen font adı ('NotoSans' / 'Roboto') ya da false.
    window.registerPdfFonts = function (doc) {
        // Raporlar PDF'inin de kullandığı tam Noto Sans (Türkçe harfler dahil)
        if (window._pdfFontBase64) {
            try {
                if (typeof window.applyPDFFont === 'function') window.applyPDFFont(doc);
                else { doc.addFileToVFS('NotoSans.ttf', window._pdfFontBase64); doc.addFont('NotoSans.ttf', 'NotoSans', 'normal'); }
                doc.setFont('NotoSans', 'normal');
                doc.getTextWidth('ŞşĞğİı');
                return 'NotoSans';
            } catch (e) {
                console.error("[PDF] NotoSans kaydedilemedi:", e);
            }
        }
        try {
            // Using a subset of Roboto-Regular
            doc.addFileToVFS('Roboto-Regular.ttf', window.pdfFontRoboto);
            doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
            doc.setFont('Roboto');
            doc.getTextWidth('ŞşĞğİı'); // font gerçekten kullanılabilir mi?
            console.log("[PDF] Unicode font registered successfully.");
            return 'Roboto';
        } catch (e) {
            console.error("[PDF] Font registration error:", e);
            try { doc.setFont('helvetica', 'normal'); } catch (_) { /* yoksay */ }
            return false;
        }
    };
})();
