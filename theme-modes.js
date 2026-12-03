// Baris.Flow — Tema modları: Açık · Loş · Koyu · Otomatik (sistem)
// Üst çubuktaki tema düğmesi küçük bir menü açar. Seçim
// 'baris-flow-theme-mode-v1' anahtarında saklanır. Eski anahtar
// ('baris-flow-web-theme-v3') de açık/koyu olarak güncel tutulur, böylece
// ilk boyama ve eski kod aynı sonucu verir. Yalnızca görünümü değiştirir.
(function () {
    'use strict';

    var KEY = 'baris-flow-theme-mode-v1';
    var LEGACY_KEYS = ['baris-flow-web-theme-v3', 'ideol-theme', 'ideol-theme-v2'];
    var ICONS = {
        light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
        dim: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 10V2M4.93 10.93l1.41 1.41M2 18h2M20 18h2M19.07 10.93l-1.41 1.41M22 22H2M16 6l-4 4-4-4M16 18a4 4 0 0 0-8 0"/></svg>',
        dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
        auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8M12 17v4"/></svg>'
    };
    var MODES = [
        { id: 'light', label: 'Açık' },
        { id: 'dim', label: 'Loş', hint: 'akşam' },
        { id: 'dark', label: 'Koyu' },
        { id: 'auto', label: 'Otomatik', hint: 'sistem' }
    ];
    var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    var menu = null;
    var trigger = null;
    var switchTimer = 0;

    function readMode() {
        try {
            var mode = localStorage.getItem(KEY);
            if (mode === 'light' || mode === 'dim' || mode === 'dark' || mode === 'auto') return mode;
            return localStorage.getItem('baris-flow-web-theme-v3') === 'dark' ? 'dark' : 'light';
        } catch (_) {
            return 'light';
        }
    }

    function isDark(mode) {
        return mode === 'dark' || mode === 'dim' || (mode === 'auto' && !!(media && media.matches));
    }

    function apply(mode, animate) {
        var root = document.documentElement;
        var dark = isDark(mode);
        if (animate && !root.classList.contains('bf-lite')) {
            root.classList.add('bf-theme-switching');
            clearTimeout(switchTimer);
            switchTimer = setTimeout(function () { root.classList.remove('bf-theme-switching'); }, 420);
        }
        root.classList.toggle('dark', dark);
        root.classList.toggle('theme-dim', mode === 'dim');
        root.setAttribute('data-theme-mode', mode);

        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.content = mode === 'dim' ? '#1C2029' : (dark ? '#0F1218' : '#F3F4F7');
        var lightIcon = document.getElementById('theme-icon-light');
        var darkIcon = document.getElementById('theme-icon-dark');
        if (lightIcon && darkIcon) {
            lightIcon.classList.toggle('hidden', dark);
            darkIcon.classList.toggle('hidden', !dark);
        }
        try {
            LEGACY_KEYS.forEach(function (key) { localStorage.setItem(key, dark ? 'dark' : 'light'); });
        } catch (_) { /* depolama kapalı olabilir */ }
        if (menu) {
            menu.querySelectorAll('button[data-mode]').forEach(function (button) {
                button.setAttribute('aria-checked', String(button.getAttribute('data-mode') === mode));
            });
        }
    }

    function setMode(mode) {
        try { localStorage.setItem(KEY, mode); } catch (_) { /* depolama kapalı olabilir */ }
        apply(mode, true);
    }

    function buildMenu() {
        menu = document.createElement('div');
        menu.className = 'bf-theme-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'Görünüm');
        menu.hidden = true;
        menu.innerHTML = '<div class="bf-theme-menu-title">GÖRÜNÜM</div>' + MODES.map(function (m) {
            return '<button type="button" role="menuitemradio" data-mode="' + m.id + '" aria-checked="false">' +
                ICONS[m.id] + '<span>' + m.label + '</span>' + (m.hint ? '<small>' + m.hint + '</small>' : '') + '</button>';
        }).join('');
        menu.addEventListener('click', function (event) {
            var button = event.target.closest('button[data-mode]');
            if (!button) return;
            setMode(button.getAttribute('data-mode'));
            closeMenu(true);
        });
        menu.addEventListener('keydown', function (event) {
            var items = Array.prototype.slice.call(menu.querySelectorAll('button[data-mode]'));
            var index = items.indexOf(document.activeElement);
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                var next = event.key === 'ArrowDown' ? index + 1 : index - 1;
                items[(next + items.length) % items.length].focus();
            } else if (event.key === 'Escape') {
                closeMenu(true);
            }
        });
        document.body.appendChild(menu);
        apply(readMode(), false);
    }

    function openMenu() {
        if (!menu) buildMenu();
        var rect = trigger.getBoundingClientRect();
        menu.hidden = false;
        var width = menu.offsetWidth;
        menu.style.top = Math.round(rect.bottom + 8) + 'px';
        menu.style.left = Math.round(Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))) + 'px';
        trigger.setAttribute('aria-expanded', 'true');
        var current = menu.querySelector('button[aria-checked="true"]') || menu.querySelector('button[data-mode]');
        if (current) current.focus();
        setTimeout(function () {
            document.addEventListener('pointerdown', onOutside, true);
            window.addEventListener('resize', onResize);
        }, 0);
    }

    function closeMenu(returnFocus) {
        if (!menu || menu.hidden) return;
        menu.hidden = true;
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
        document.removeEventListener('pointerdown', onOutside, true);
        window.removeEventListener('resize', onResize);
        if (returnFocus && trigger) trigger.focus();
    }

    function onOutside(event) {
        if (menu.contains(event.target) || trigger.contains(event.target)) return;
        closeMenu(false);
    }

    function onResize() { closeMenu(false); }

    // Eski çağrılar için: açık ↔ koyu arasında geçiş yapar.
    window.toggleDarkMode = function () {
        setMode(isDark(readMode()) ? 'light' : 'dark');
    };
    window.BarisFlowTheme = { getMode: readMode, setMode: setMode };

    if (media) {
        var onSystemChange = function () { if (readMode() === 'auto') apply('auto', true); };
        if (media.addEventListener) media.addEventListener('change', onSystemChange);
        else if (media.addListener) media.addListener(onSystemChange);
    }

    function init() {
        apply(readMode(), false);
        trigger = document.querySelector('.bf-topbar-tool[onclick*="toggleDarkMode"], .bf-topbar-tool[data-theme-trigger]');
        if (!trigger) return;
        trigger.removeAttribute('onclick');
        trigger.setAttribute('data-theme-trigger', '');
        trigger.setAttribute('aria-haspopup', 'menu');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-label', 'Görünümü seç');
        trigger.title = 'Görünüm: Açık, Loş, Koyu, Otomatik';
        trigger.addEventListener('click', function (event) {
            event.preventDefault();
            if (menu && !menu.hidden) closeMenu(true);
            else openMenu();
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
