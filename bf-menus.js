// Baris.Flow — Açılır menüler ve kısa yollar (yalnızca görünüm)
// <details class="bf-menu"> menüleri: dışarı tıklayınca, Esc'te veya bir
// seçenek seçilince kapanır. Seçeneklerin kendi onclick'leri aynen çalışır.
(function () {
    'use strict';

    function closeAll(except) {
        document.querySelectorAll('details.bf-menu[open]').forEach(function (menu) {
            if (menu !== except) menu.open = false;
        });
    }

    document.addEventListener('click', function (event) {
        var menu = event.target.closest('details.bf-menu');
        if (!menu) { closeAll(null); return; }
        if (event.target.closest('.bf-menu-panel button, .bf-menu-panel a')) menu.open = false;
        else closeAll(menu);
    });
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') closeAll(null);
    });

    // Fabrikalar: "Puantaj yükle" — içe aktarma bölümünü açar ve oraya kayar.
    window.openFactoryImport = function () {
        var details = document.getElementById('factory-import-details');
        if (!details) return;
        details.open = true;
        setTimeout(function () { details.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30);
    };
})();
