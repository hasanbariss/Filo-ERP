/*
 * Baris.Flow — Sekme / özet kutucuğu yerleşimi (yalnızca görünüm)
 * Sekmeli menülerde özet kutucuklarını sekmelerin altına taşır ve yalnızca
 * ilgili sekme açıkken gösterir. Veri, id ve iş mantığı değişmez.
 */
(function () {
    'use strict';
    // show: kutucukların görüneceği sekme içerikleri; hide: gizleneceği içerikler
    var CFG = [
        { mod: 'module-finans', nav: '#finans-tabs-nav', kpi: '.progress-kpi-grid', hide: ['content-dagitim'] },
        { mod: 'module-cari', nav: '#cari-tabs-nav', kpi: '.receivables-kpi-grid', show: ['content-cariler'] },
        { mod: 'module-personel', nav: '.personnel-tabs', kpi: '.personnel-kpi-grid', show: ['per-content-kadro'] },
        { mod: 'module-raporlar', nav: '.report-tabs', kpi: '.report-summary-band, .report-operations-band, #report-consumption-segments', show: ['rapor-content-genel'] }
    ];
    function kpis(mod, sel) { return Array.prototype.slice.call(mod.querySelectorAll(sel)); }
    function visible(id) {
        var el = document.getElementById(id);
        return !!el && !el.classList.contains('hidden');
    }
    function apply(c) {
        var mod = document.getElementById(c.mod); if (!mod) return;
        var on = c.show ? c.show.some(visible) : !(c.hide || []).some(visible);
        kpis(mod, c.kpi).forEach(function (k) { k.classList.toggle('bf-kpi-off', !on); });
    }
    function setup(c) {
        var mod = document.getElementById(c.mod); if (!mod) return;
        var nav = mod.querySelector(c.nav), list = kpis(mod, c.kpi);
        if (!nav || !list.length || list[0].dataset.bfMoved) return;
        // Sekmeler üstte, kutucuklar sekmenin hemen altında (sıra korunur)
        var after = nav;
        list.forEach(function (k) { after.insertAdjacentElement('afterend', k); after = k; k.dataset.bfMoved = '1'; k.classList.add('bf-kpi-moved'); });
        var ids = (c.show || []).concat(c.hide || []);
        var obs = new MutationObserver(function () { apply(c); });
        ids.forEach(function (id) { var el = document.getElementById(id); if (el) obs.observe(el, { attributes: true, attributeFilter: ['class'] }); });
        apply(c);
    }
    function init() { CFG.forEach(function (c) { try { setup(c); } catch (e) { console.error('[bf-layout]', e); } }); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
    window.BarisFlowLayout = { refresh: function () { CFG.forEach(apply); } };
})();
