/*
 * Baris.Flow — iPhone uygulama kabuğu (yalnızca ≤768px ekranlarda devrede; masaüstü değişmez).
 * - Üst çubuk: geri tuşu (önceki ekranın adıyla), kaydırınca beliren küçük başlık
 * - Geri: uygulama içi geçmiş tarayıcı geçmişine bağlıdır; iOS'ta kenardan kaydırma ve Android geri tuşu da çalışır
 * - Alt sekmeler: Genel · Filo · Fabrikalar · Hakediş · Diğer; etkin sekmeye tekrar dokunmak sayfayı başa sarar
 * - "Diğer": alttan açılan menü (aşağı kaydırarak kapanır), tema ve çıkış dahil
 * - Ekran geçişlerinde iOS benzeri kayma
 * Modül/sekme açma işini her zaman mevcut düğmelere tıklayarak yapar; veri ve iş mantığına dokunmaz.
 */
(function () {
    'use strict';
    if (typeof window === 'undefined' || !window.matchMedia) return;

    var MQ = window.matchMedia('(max-width: 768px)');
    var root = document.documentElement;
    var TAB_MODULES = ['module-dashboard', 'module-filo', 'module-musteri', 'module-finans'];
    // Modül içi sekme çubukları (geri tuşu bunlar arasında da gezinir)
    var TAB_NAVS = '#finans-tabs-nav, #cari-tabs-nav, .bf-fleet-tabs, .contractor-tabs, .fuel-tabs, .personnel-tabs, .progress-tabs, .receivables-tabs, .report-tabs';
    var ICON_TINT = {
        'module-dashboard': '#4f46e5', 'module-filo': '#0ea5e9', 'module-taseron': '#8b5cf6', 'module-musteri': '#10b981',
        'module-personel': '#ec4899', 'module-yakit-km': '#f59e0b', 'module-cari': '#14b8a6', 'module-finans': '#6366f1',
        'module-raporlar': '#0891b2', 'module-fiyat-analizi': '#f43f5e', 'module-teklifler': '#64748b'
    };
    var SVG = {
        back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        chev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
        out: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    };

    var stack = [];      // ziyaret edilen ekranlar: { m, tab: {nav, i, label} | null }
    var idx = -1;        // stack içindeki konum (history.state.bfm ile aynı)
    var restoring = false, fromTabBar = false, started = false;
    var sheet = null;

    var on = function () { return MQ.matches; };
    var haptic = function (n) { try { if (window.triggerHaptic) window.triggerHaptic(n || 10); } catch (e) { /* yoksay */ } };
    var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

    function navButton(m) { return document.querySelector('#main-nav-buttons [data-target="' + m + '"]'); }
    function moduleTitle(m) {
        var b = navButton(m), s = b && b.querySelector('span');
        return ((s || b) ? (s || b).textContent : '').trim() || 'Geri';
    }
    function currentModule() {
        var el = document.querySelector('.main-module:not(.hidden)');
        return el ? el.id : 'module-dashboard';
    }
    function labelOf(s) { return s ? (s.tab && s.tab.label) || moduleTitle(s.m) : ''; }
    function same(a, b) {
        return a && b && a.m === b.m && ((!a.tab && !b.tab) || (a.tab && b.tab && a.tab.nav === b.tab.nav && a.tab.i === b.tab.i));
    }
    function navKey(nav) {
        if (nav.id) return '#' + nav.id;
        var c = Array.prototype.find.call(nav.classList, function (x) { return /tabs/.test(x); });
        return c ? '.' + c : null;
    }

    // ── Geçmiş ─────────────────────────────────────────────────────────
    function push(s) {
        if (restoring || !on() || same(stack[idx], s)) return;
        stack = stack.slice(0, idx + 1);
        stack.push(s); idx = stack.length - 1;
        try { history.pushState({ bfm: idx, s: s }, ''); } catch (e) { /* yoksay */ }
        remember();
        updateBar();
    }
    function remember() { try { sessionStorage.setItem('bfm-last', JSON.stringify(stack[idx] || null)); } catch (e) { /* yoksay */ } }

    function restore(s, dir) {
        if (!s) return;
        restoring = true;
        try {
            if (currentModule() !== s.m) { var b = navButton(s.m); if (b) b.click(); }
            if (s.tab) {
                var mod = document.getElementById(s.m);
                var nav = mod && mod.querySelector(s.tab.nav);
                var btn = nav && nav.querySelectorAll('button')[s.tab.i];
                if (btn && !btn.classList.contains('active')) btn.click();
            }
        } finally { restoring = false; }
        animate(dir);
        remember();
        updateBar();
    }

    function onPop(e) {
        if (!on()) return;
        if (sheet && sheet.classList.contains('is-open')) closeSheet(true);
        var st = e.state;
        if (!st || typeof st.bfm !== 'number') return;
        var dir = st.bfm < idx ? 'pop' : 'push';
        idx = st.bfm;
        if (!stack[idx] && st.s) stack[idx] = st.s;
        restore(stack[idx], dir);
    }

    // Tıklamalardan geçmiş kaydı (mevcut düğmeler kendi işini yaptıktan sonra)
    // Kayan sekme çubuğunda seçilen sekme görünür alana gelsin
    function revealTab(nav, btn) {
        setTimeout(function () {
            var nr = nav.getBoundingClientRect(), br = btn.getBoundingClientRect();
            if (br.left < nr.left || br.right > nr.right) nav.scrollLeft += (br.left - nr.left) - (nr.width - br.width) / 2;
        }, 0);
    }
    function onClick(e) {
        if (!on()) return;
        var t = e.target;
        var mod = t.closest && t.closest('#main-nav-buttons [data-target]');
        if (mod) {
            var dir = fromTabBar ? 'fade' : 'push';
            fromTabBar = false;
            // Alt sekme çubuğundan açılan ekran köktür (iOS'taki gibi geri tuşu göstermez)
            if (!restoring) { push({ m: mod.getAttribute('data-target'), tab: null, root: dir === 'fade' }); animate(dir); }
            syncTabBar();
            return;
        }
        var btn = t.closest && t.closest('button');
        var nav = btn && btn.closest(TAB_NAVS);
        if (nav) revealTab(nav, btn);
        if (nav && !restoring) {
            var key = navKey(nav), m = currentModule();
            // Yalnızca görünen ekrandaki sekmeler (açılışta kodla yapılan tıklamalar geçmişe yazılmaz)
            var host = document.getElementById(m);
            if (!host || !host.contains(nav) || !nav.getClientRects().length) return;
            var list = Array.prototype.slice.call(nav.querySelectorAll('button'));
            var i = list.indexOf(btn);
            if (key && i >= 0) {
                var label = (btn.textContent || '').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
                // Modülün ilk sekmesi, modülün kendisiyle aynı ekran sayılır
                push(i === 0 && stack[idx] && stack[idx].m === m && !stack[idx].tab ? stack[idx] : { m: m, tab: { nav: key, i: i, label: label } });
            }
        }
    }
    function onCaptureClick(e) {
        if (!on()) return;
        var item = e.target.closest && e.target.closest('#mobile-nav .nav-item');
        if (!item) return;
        fromTabBar = true;
        // Etkin sekmeye tekrar dokunma: başa sar
        if (item.dataset.module && item.dataset.module === currentModule() && !(stack[idx] && stack[idx].tab)) {
            e.preventDefault(); e.stopImmediatePropagation(); fromTabBar = false;
            window.scrollTo({ top: 0, behavior: 'smooth' });
            haptic(8);
        }
        setTimeout(function () { fromTabBar = false; }, 0);
    }

    // ── Görünüm ────────────────────────────────────────────────────────
    function animate(dir) {
        if (!on() || !dir) return;
        var el = document.getElementById(currentModule());
        if (!el) return;
        el.classList.remove('bfm-in-push', 'bfm-in-pop', 'bfm-in-fade');
        void el.offsetWidth;
        el.classList.add('bfm-in-' + dir);
        setTimeout(function () { el.classList.remove('bfm-in-' + dir); }, 420);
    }

    function setupBar() {
        var bar = document.querySelector('.bf-topbar');
        if (!bar || bar.querySelector('.bfm-back')) return;
        var back = document.createElement('button');
        back.type = 'button'; back.className = 'bfm-back'; back.hidden = true;
        back.innerHTML = SVG.back + '<span></span>';
        back.addEventListener('click', function () { haptic(8); goBack(); });
        var title = document.createElement('div');
        title.className = 'bfm-title'; title.setAttribute('aria-hidden', 'true');
        bar.insertBefore(back, bar.firstChild);
        bar.appendChild(title);
    }
    function goBack() {
        if (idx > 0) history.back();
        else if (stack[idx] && stack[idx].tab) restore({ m: stack[idx].m, tab: null, root: true }, 'pop');
    }
    function updateBar() {
        var bar = document.querySelector('.bf-topbar'); if (!bar) return;
        var back = bar.querySelector('.bfm-back'), title = bar.querySelector('.bfm-title');
        var cur = stack[idx];
        var canBack = Boolean(cur && (cur.tab || (idx > 0 && !cur.root)));
        if (back) {
            back.hidden = !canBack;
            var prev = idx > 0 ? (stack[idx - 1] ? labelOf(stack[idx - 1]) : 'Geri') : moduleTitle(stack[idx] && stack[idx].m);
            back.querySelector('span').textContent = prev.length > 14 ? 'Geri' : prev;
            back.setAttribute('aria-label', 'Geri: ' + prev);
        }
        root.classList.toggle('bfm-can-back', canBack);
        if (title) title.textContent = labelOf(stack[idx]) || moduleTitle(currentModule());
        syncTabBar();
    }
    function syncTabBar() {
        var m = currentModule(), inTabs = TAB_MODULES.indexOf(m) >= 0;
        document.querySelectorAll('#mobile-nav .nav-item').forEach(function (item) {
            var act = item.dataset.module ? item.dataset.module === m : (item.classList.contains('nav-item-menu') && !inTabs);
            item.classList.toggle('active', act);
            item.setAttribute('aria-current', act ? 'page' : 'false');
        });
    }
    function onScroll() { root.classList.toggle('bfm-scrolled', window.scrollY > 36); }

    // "Küçült" kartı ve katlanmış modüller iPhone kabuğunda kullanılmaz (başlık üst çubukta)
    function unfoldModules() {
        if (!on()) return;
        document.querySelectorAll('.main-module.ios-module-collapsed').forEach(function (m) { m.classList.remove('ios-module-collapsed'); });
    }

    // ── "Diğer" menüsü ─────────────────────────────────────────────────
    function buildSheet() {
        if (sheet) return sheet;
        sheet = document.createElement('div');
        sheet.className = 'bfm-sheet-wrap';
        sheet.innerHTML = '<div class="bfm-backdrop" data-bfm-close></div>'
            + '<section class="bfm-sheet" role="dialog" aria-modal="true" aria-label="Tüm bölümler">'
            + '<div class="bfm-grab" data-bfm-drag><span></span></div>'
            + '<header class="bfm-sheet-head" data-bfm-drag><div><small>Aktif şirket</small><strong data-bfm-company></strong></div><button type="button" class="bfm-done" data-bfm-close>Bitti</button></header>'
            + '<div class="bfm-sheet-body"></div></section>';
        document.body.appendChild(sheet);
        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-bfm-close]')) { closeSheet(); return; }
            var it = e.target.closest('[data-bfm-go]');
            if (it) {
                var target = it.getAttribute('data-bfm-go');
                closeSheet();
                setTimeout(function () { var b = navButton(target); if (b) b.click(); }, 60);
                return;
            }
            if (e.target.closest('[data-bfm-theme]')) { if (typeof window.toggleDarkMode === 'function') window.toggleDarkMode(); fillSheet(); haptic(10); return; }
            if (e.target.closest('[data-bfm-logout]')) { closeSheet(); if (typeof window.doLogout === 'function') window.doLogout(); }
        });
        // Aşağı çekerek kapatma
        var panel = sheet.querySelector('.bfm-sheet'), y0 = null, dy = 0;
        panel.addEventListener('touchstart', function (e) {
            if (!e.target.closest('[data-bfm-drag]') && panel.querySelector('.bfm-sheet-body').scrollTop > 0) return;
            y0 = e.touches[0].clientY; dy = 0; panel.style.transition = 'none';
        }, { passive: true });
        panel.addEventListener('touchmove', function (e) {
            if (y0 == null) return;
            dy = Math.max(0, e.touches[0].clientY - y0);
            panel.style.transform = 'translateY(' + dy + 'px)';
        }, { passive: true });
        panel.addEventListener('touchend', function () {
            if (y0 == null) return;
            panel.style.transition = ''; panel.style.transform = '';
            if (dy > 90) closeSheet();
            y0 = null;
        });
        return sheet;
    }
    function fillSheet() {
        var body = sheet.querySelector('.bfm-sheet-body');
        var company = document.querySelector('.bf-company-context [data-company-name], [data-company-name]');
        sheet.querySelector('[data-bfm-company]').textContent = company ? company.textContent.trim() : '';
        var cur = currentModule(), html = '';
        var groups = document.querySelectorAll('#main-nav-buttons > .nav-section, #main-nav-buttons > details');
        Array.prototype.forEach.call(groups, function (g) {
            var head = g.querySelector('.nav-section-label, summary span');
            var items = Array.prototype.map.call(g.querySelectorAll('button[data-target]'), function (b) {
                var m = b.getAttribute('data-target'), span = b.querySelector('span');
                var icon = b.querySelector('svg, i');
                return '<button type="button" class="bfm-row' + (m === cur ? ' is-current' : '') + '" data-bfm-go="' + esc(m) + '">'
                    + '<span class="bfm-ico" style="background:' + (ICON_TINT[m] || '#64748b') + '">' + (icon ? icon.outerHTML : '') + '</span>'
                    + '<span class="bfm-txt"><b>' + esc(span ? span.textContent.trim() : b.textContent.trim()) + '</b>'
                    + (span && span.dataset.menuHelp ? '<small>' + esc(span.dataset.menuHelp) + '</small>' : '') + '</span>'
                    + SVG.chev + '</button>';
            }).join('');
            if (items) html += '<p class="bfm-group-label">' + esc(head ? head.textContent.trim() : '') + '</p><div class="bfm-group">' + items + '</div>';
        });
        var dark = root.classList.contains('dark');
        html += '<p class="bfm-group-label">Hesap</p><div class="bfm-group">'
            + '<button type="button" class="bfm-row" data-bfm-theme><span class="bfm-ico" style="background:#334155">' + SVG.moon + '</span><span class="bfm-txt"><b>Koyu görünüm</b><small>' + (dark ? 'Açık' : 'Kapalı') + '</small></span><span class="bfm-switch' + (dark ? ' is-on' : '') + '" aria-hidden="true"></span></button>'
            + '<button type="button" class="bfm-row is-danger" data-bfm-logout><span class="bfm-ico" style="background:#e11d48">' + SVG.out + '</span><span class="bfm-txt"><b>Çıkış yap</b></span></button>'
            + '</div>';
        body.innerHTML = html;
    }
    function openSheet() {
        buildSheet(); fillSheet();
        sheet.classList.add('is-mounted');
        requestAnimationFrame(function () { requestAnimationFrame(function () { sheet.classList.add('is-open'); }); });
        document.body.classList.add('bfm-sheet-open');
        haptic(12);
    }
    function closeSheet(instant) {
        if (!sheet) return;
        sheet.classList.remove('is-open');
        document.body.classList.remove('bfm-sheet-open');
        setTimeout(function () { if (!sheet.classList.contains('is-open')) sheet.classList.remove('is-mounted'); }, instant ? 0 : 320);
    }

    // ── Katlanır bölümler ve kısa listeler (az kaydırma) ───────────────
    // Bölüm başlığına dokununca açılır/kapanır; açık olanlar hatırlanır. Listeler ilk 5 satırı gösterir.
    var FOLDS = '#module-dashboard .dashboard-reference-grid > .dashboard-panel';
    var ROW_LIMIT = 5;
    function foldKey(panel) {
        var h = panel.querySelector('.dashboard-panel-head h3, h3');
        return (h && h.id) || (h ? h.textContent.trim() : '');
    }
    function openFolds() { try { return JSON.parse(localStorage.getItem('bfm-open-folds') || '[]'); } catch (e) { return []; } }
    function updateMore(panel) {
        var btn = panel.querySelector(':scope > .bfm-more-rows'); if (!btn) return;
        var rows = panel.querySelectorAll('tbody > tr');
        var real = Array.prototype.filter.call(rows, function (r) { return !r.querySelector('td[colspan]'); }).length;
        btn.hidden = real <= ROW_LIMIT;
        btn.textContent = panel.classList.contains('bfm-all') ? 'Daha az göster' : 'Tümünü göster (' + real + ')';
    }
    function setupFolds() {
        var saved = openFolds();
        document.querySelectorAll(FOLDS).forEach(function (panel) {
            if (panel.dataset.bfmFold) return;
            panel.dataset.bfmFold = '1';
            var head = panel.querySelector(':scope > .dashboard-panel-head'); if (!head) return;
            var key = foldKey(panel);
            panel.classList.add('bfm-fold');
            panel.classList.toggle('bfm-open', saved.indexOf(key) >= 0);
            head.setAttribute('role', 'button'); head.setAttribute('tabindex', '0');
            head.setAttribute('aria-expanded', panel.classList.contains('bfm-open') ? 'true' : 'false');
            var toggle = function (e) {
                if (!on() || (e && e.target.closest('button, select, a, input, label'))) return;
                var open = panel.classList.toggle('bfm-open');
                head.setAttribute('aria-expanded', open ? 'true' : 'false');
                var list = openFolds().filter(function (k) { return k !== key; });
                if (open) list.push(key);
                try { localStorage.setItem('bfm-open-folds', JSON.stringify(list)); } catch (err) { /* yoksay */ }
                haptic(8);
            };
            head.addEventListener('click', toggle);
            head.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(e); } });
            if (panel.querySelector('tbody')) {
                var more = document.createElement('button');
                more.type = 'button'; more.className = 'bfm-more-rows'; more.hidden = true;
                more.addEventListener('click', function () { panel.classList.toggle('bfm-all'); updateMore(panel); });
                panel.appendChild(more);
                new MutationObserver(function () { updateMore(panel); }).observe(panel.querySelector('tbody'), { childList: true });
                updateMore(panel);
            }
        });
    }

    // ── Kısa kartlar: kapalıyken yalnızca başlık; karta dokununca detay ve düğmeler açılır ──
    // (Araç ve personel kartları dokununca zaten detay penceresini açar; onlara dokunulmaz.)
    var CARDS = '.factory-card, .receivables-card';
    function onCardTap(e) {
        if (!on()) return;
        var card = e.target.closest && e.target.closest(CARDS);
        if (!card || !card.closest('.main-module')) return;
        if (e.target.closest('button, a, input, select, textarea, label, summary, details, [onclick], [role="button"]')) return;
        card.classList.toggle('bfm-card-open');
        haptic(6);
    }

    // ── Filtreler tek düğmenin arkasında: arama kutusu görünür kalır ──
    var TOOLBARS = '.fleet-toolbar, .fleet-schedule-toolbar, .factory-toolbar, .receivables-toolbar, .personnel-toolbar, .cari-hakedis-controls';
    function filterCount(bar) {
        var n = 0;
        bar.querySelectorAll('select').forEach(function (sel) {
            if (!sel.options.length) return;
            var def = Array.prototype.find.call(sel.options, function (o) { return o.defaultSelected; }) || sel.options[0];
            // Ay seçicileri filtre sayılmaz (her zaman bir ay seçilidir)
            if (sel.value !== def.value && !/(^|-)ay($|-)|month|donem/i.test(sel.id)) n++;
        });
        return n;
    }
    function updateFilterBtn(bar) {
        var btn = bar.querySelector(':scope > .bfm-filter-btn'); if (!btn) return;
        var n = filterCount(bar);
        btn.querySelector('b').textContent = n ? String(n) : '';
        btn.classList.toggle('has-active', n > 0);
        btn.setAttribute('aria-expanded', bar.classList.contains('bfm-filters-open') ? 'true' : 'false');
    }
    function setupFilterToggles() {
        document.querySelectorAll(TOOLBARS).forEach(function (bar) {
            if (bar.dataset.bfmFilters) return;
            var search = bar.querySelector(':scope > label');
            if (!search || !search.querySelector('input')) search = bar.querySelector(':scope > input[type="search"], :scope > input[type="text"]');
            if (!search) return;
            search.classList.add('bfm-search');
            bar.dataset.bfmFilters = '1';
            bar.classList.add('bfm-filterable');
            var btn = document.createElement('button');
            btn.type = 'button'; btn.className = 'bfm-filter-btn'; btn.setAttribute('aria-label', 'Filtreler');
            btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg><b></b>';
            btn.addEventListener('click', function () { bar.classList.toggle('bfm-filters-open'); updateFilterBtn(bar); haptic(8); });
            search.insertAdjacentElement('afterend', btn);
            bar.addEventListener('change', function () { updateFilterBtn(bar); });
            updateFilterBtn(bar);
        });
    }

    // ── Başlatma ───────────────────────────────────────────────────────
    function apply() {
        root.classList.toggle('bfm', on());
        if (!on()) { if (sheet) closeSheet(true); return; }
        if (!started) start();
        unfoldModules();
        updateBar();
    }
    // iPhone/iPad: küçük yazılı kutulara dokununca sayfa kendiliğinden yakınlaşmasın (iOS'ta iki parmakla yakınlaştırma yine çalışır)
    function noFocusZoom() {
        if (!/iPhone|iPad|iPod/.test(navigator.userAgent || '')) return;
        var vp = document.querySelector('meta[name="viewport"]');
        if (vp && !/maximum-scale/.test(vp.content)) vp.content += ', maximum-scale=1';
    }
    function start() {
        started = true;
        noFocusZoom();
        setupBar();
        setupFolds();
        setupFilterToggles();
        var st = history.state;
        if (st && typeof st.bfm === 'number' && st.s) {
            // Sayfa yenilendi ya da başka sayfadan (ör. puantaj) geri dönüldü: kaldığı ekranı aç
            idx = st.bfm; stack[idx] = st.s;
            var s = st.s;
            setTimeout(function () { if (on() && currentModule() !== s.m) restore(s, null); }, 700);
        } else {
            idx = 0; stack = [{ m: currentModule(), tab: null, root: true }];
            try { history.replaceState({ bfm: 0, s: stack[0] }, ''); } catch (e) { /* yoksay */ }
        }
        updateBar();
    }

    window.BfApp = {
        openMore: function () { if (on()) openSheet(); else if (typeof window.toggleMobileSidebar === 'function') window.toggleMobileSidebar(); },
        back: goBack,
        isActive: on
    };

    function init() {
        document.addEventListener('click', onCaptureClick, true);
        document.addEventListener('click', onClick);
        document.addEventListener('click', onCardTap);
        window.addEventListener('popstate', onPop);
        window.addEventListener('scroll', onScroll, { passive: true });
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheet && sheet.classList.contains('is-open')) closeSheet(); });
        if (MQ.addEventListener) MQ.addEventListener('change', apply); else if (MQ.addListener) MQ.addListener(apply);
        // ios-mobile.js "Küçült" kartını sonradan ekleyebilir; katlanmış modülleri açık tut
        // Diğer betikler alt çubuğu kendi mantığıyla işaretliyor; son sözü kabuk söylesin
        var mo = new MutationObserver(function () { unfoldModules(); if (on()) setTimeout(syncTabBar, 0); });
        document.querySelectorAll('.main-module').forEach(function (m) { mo.observe(m, { attributes: true, attributeFilter: ['class'] }); });
        apply();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true }); else init();
})();
