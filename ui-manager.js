// === GENEL YARDIMCI FONKSIYONLAR ===
window.debounce = function(func, wait = 300) {
    let timeout;
    return function(...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
};

// Aynı görünüm kısa süre içinde tekrar açıldığında aynı Supabase sorgularını
// yeniden çalıştırma. Bu önbellek yalnızca sekme/navigasyon yüklemelerinde
// kullanılır; filtreler, kayıt işlemleri ve manuel yenilemeler doğrudan fetch
// fonksiyonlarını çağırmaya devam eder.
const VIEW_DATA_CACHE_TTL = 30000;
window.__viewDataCache = window.__viewDataCache || new Map();
window.loadViewData = function(key, loader, maxAge = VIEW_DATA_CACHE_TTL) {
    if (!key || typeof loader !== 'function') return Promise.resolve();

    const cache = window.__viewDataCache;
    const now = Date.now();
    const current = cache.get(key);

    if (current?.inflight) return current.inflight;
    if (current?.loadedAt && now - current.loadedAt < maxAge) {
        return Promise.resolve(current.value);
    }

    const inflight = Promise.resolve()
        .then(loader)
        .then(value => {
            cache.set(key, { loadedAt: Date.now(), value });
            return value;
        })
        .catch(error => {
            cache.delete(key);
            console.error('[ViewData] Görünüm verisi yüklenemedi:', key, error);
        });

    cache.set(key, {
        loadedAt: current?.loadedAt || 0,
        value: current?.value,
        inflight
    });
    return inflight;
};

window.clearViewDataCache = function(prefix = '') {
    const cache = window.__viewDataCache;
    if (!prefix) {
        cache.clear();
        return;
    }
    Array.from(cache.keys()).forEach(key => {
        if (key.startsWith(prefix)) cache.delete(key);
    });
};

function getViewPeriod(...elementIds) {
    for (const id of elementIds) {
        const value = document.getElementById(id)?.value;
        if (value) return value;
    }
    return '';
}

window.setBrowserSectionTitle = function(...sections) {
    const parts = sections
        .map(value => String(value || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
    document.title = ['Baris.Flow', 'Filo Yönetim', ...parts].join(' / ');
};

window.setVisibleModuleBrowserTitle = function(moduleId, ...sections) {
    const moduleElement = document.getElementById(moduleId);
    if (!moduleElement || moduleElement.classList.contains('hidden')) return;
    window.setBrowserSectionTitle(...sections);
};

function setGpsUrl(url) {
    document.getElementById('gps-url-input').value = url;
}
function loadGpsFrame() {
    const url = document.getElementById('gps-url-input').value.trim();
    if (!url) return;
    const placeholder = document.getElementById('gps-placeholder');
    const blocked = document.getElementById('gps-blocked');
    const loading = document.getElementById('gps-loading');
    const iframe = document.getElementById('gps-iframe');
    const link = document.getElementById('gps-open-link');

    placeholder.style.display = 'none';
    blocked.style.display = 'none';
    loading.style.display = 'flex';
    iframe.style.display = 'none';
    link.href = url;

    // Timeout ile engel kontrolü
    const timer = setTimeout(() => checkFrameBlocked(iframe, url), 4000);

    iframe.onload = function () {
        clearTimeout(timer);
        loading.style.display = 'none';
        try {
            // Cross-origin erişimi dene
            const _ = iframe.contentWindow.location.href;
            iframe.style.display = 'block';
        } catch (e) {
            // Cross-origin ama yüklendi = muhtemelen iframe izin verdi
            iframe.style.display = 'block';
        }
    };

    iframe.onerror = function () {
        clearTimeout(timer);
        showGpsBlocked();
    };

    iframe.src = url;
}
function checkFrameBlocked(iframe, url) {
    try {
        if (!iframe.contentDocument && !iframe.contentWindow.document) {
            showGpsBlocked();
        }
    } catch (e) {
        // cross-origin = normal, iframe yüklendi
    }
}
function showGpsBlocked() {
    document.getElementById('gps-loading').style.display = 'none';
    document.getElementById('gps-iframe').style.display = 'none';
    const b = document.getElementById('gps-blocked');
    b.style.display = 'flex';
}
/* === 1. ANA NAVİGASYON (SİDEBAR) MANTIĞI === */
const navButtons = document.querySelectorAll('#main-nav-buttons button[data-target]');
const modules = document.querySelectorAll('.main-module');
const pageTitle = document.getElementById('page-title');

navButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-target');
        const moduleName = btn.innerText.trim();

        // Active button class sıfırla
        navButtons.forEach(b => b.classList.remove('active'));

        // Tıklananı aktif yap
        btn.classList.add('active');

        // Başlık Güncelle
        if (pageTitle) pageTitle.innerText = moduleName;
        window.setBrowserSectionTitle(moduleName);

        // Modülleri Gizle ve Hedefi Göster
        modules.forEach(mod => {
            mod.classList.add('hidden');
            mod.classList.remove('block', 'animate-blur-in', 'animate-fade-in-up');
        });
        const targetMod = document.getElementById(targetId);
        if (targetMod) {
            targetMod.classList.add('block', 'animate-blur-in');
            targetMod.classList.remove('hidden');
        }

        // Önce yeni modülü ekrana çiz, veri yenilemeyi hemen sonraki karede başlat.
        // Böylece iPhone'da menü dokunuşu veritabanı sorgusunu beklemez.
        requestAnimationFrame(() => setTimeout(() => {
        const loadView = (key, loader, maxAge) => window.loadViewData(key, loader, maxAge);

        // Modüle özgü veri yükle
        if (targetId === 'module-teklifler' && typeof fetchTeklifler === 'function') {
            loadView('module:teklifler', () => fetchTeklifler());
        } else if (targetId === 'module-dashboard' && typeof fetchDashboardData === 'function') {
            const period = getViewPeriod('dashboard-reporting-period', 'dashboard-ay');
            loadView(`module:dashboard:${period}`, () => fetchDashboardData(), 20000);
        } else if (targetId === 'module-musteri' && typeof fetchMusteriler === 'function') {
            loadView('module:musteri', () => fetchMusteriler());

        } else if (targetId === 'module-taseron' && typeof fetchTaseronlar === 'function') {
            loadView('module:taseron', () => fetchTaseronlar());
        } else if (targetId === 'module-filo') {
            if (typeof fetchAraclar === 'function') loadView('module:filo', () => fetchAraclar());
        } else if (targetId === 'module-cari') {
            if (typeof fetchCariler === 'function') loadView('cari:cariler', () => fetchCariler());
        } else if (targetId === 'module-finans') {
            if (typeof fetchFinansDashboard === 'function') loadView('finans:dashboard', () => fetchFinansDashboard());
        } else if (targetId === 'module-raporlar') {
            const period = getViewPeriod('rapor-ay');
            if (typeof fetchRaporlar === 'function') loadView(`rapor:genel:${period}`, () => fetchRaporlar());
        } else if (targetId === 'module-yakit-km') {
            const period = getViewPeriod('fuel-period-anchor', 'yakit-km-ay');
            if (typeof window.fetchFuelAnalytics === 'function') loadView(`module:yakit-km:${period}`, () => window.fetchFuelAnalytics());
        } else if (targetId === 'module-is-emirleri') {
            if (typeof window.initIsEmirleriModule === 'function') window.initIsEmirleriModule();
        } else if (targetId === 'module-personel') {
            const ayEl = document.getElementById('personel-ay');
            if (ayEl && !ayEl.value) {
                const now = new Date();
                ayEl.value = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0');
            }
            if (ayEl && ayEl.value) {
                ['filter-bordro-ay','filter-bordro-ay-p'].forEach(function(id) { const el = document.getElementById(id); if(el) el.value = ayEl.value; });
            }
            const period = ayEl?.value || '';
            loadView(`module:personel:${period}`, () => Promise.all([
                typeof fetchSoforMaasBordro === 'function' ? fetchSoforMaasBordro() : Promise.resolve(),
                typeof fetchSoforler === 'function' ? fetchSoforler() : Promise.resolve()
            ]));
        }

        // Active tab stili resetlemeyi garantilemek için nav tetiklendiğinde ilgili modülün varsayılan tab'ini (varsa) active yapma
        if (targetMod) {
            const activeTabBtn = targetMod.querySelector('.nav-tab-btn.bg-orange-500, .nav-tab-btn.bg-blue-500, #finans-tabs-nav button.bg-orange-500, #cari-tabs-nav button.bg-orange-500, #cari-tabs-nav button.bg-blue-500');
            if (activeTabBtn && typeof activeTabBtn.click === 'function') {
                activeTabBtn.click();
            } else if (targetId === 'module-cari') {
            const cariNav = document.getElementById('cari-tabs-nav');
            if (cariNav) {
                const firstBtn = cariNav.querySelector('button');
                if (firstBtn && firstBtn.id === 'tab-cariler') {
                    // Force UI update to match default visible content
                    if (typeof switchTab === 'function') switchTab('cari', 'cariler', firstBtn);
                }
            }
        }
        }
        }, 0));
    });
});

// Lucide Ikonlarını Başlat
window.addEventListener('DOMContentLoaded', () => {
    if (window.lucide) {
        window.lucide.createIcons();
    }
    initCharts();
});

/* === GRAFİK SİSTEMİ (CHART.JS) === */
let mainChart, statusChart;

function initCharts() {
    const ctxMain = document.getElementById('mainChart');
    const ctxStatus = document.getElementById('statusChart');

    if (ctxMain) {
        mainChart = new Chart(ctxMain, {
            type: 'bar',
            data: {
                labels: ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'],
                datasets: [{
                    label: 'Kilometre Performansı',
                    data: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                    backgroundColor: '#FF6B00',
                    borderRadius: 8,
                    barThickness: 12
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: 'gray' } },
                    x: { grid: { display: false }, ticks: { color: 'gray' } }
                }
            }
        });
    }

    if (ctxStatus) {
        statusChart = new Chart(ctxStatus, {
            type: 'doughnut',
            data: {
                labels: ['Geçerli', 'Yaklaşıyor', 'Süresi Dolan'],
                datasets: [{
                    data: [0, 0, 0],
                    backgroundColor: ['#00E699', '#FFB800', '#FF005C'],
                    borderWidth: 0,
                    cutout: '80%'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } }
            }
        });
    }
}

/* === 1.B. FİLO ALT SÜRÜMÜ (ARAÇLAR / ŞOFÖRLER) === */
function switchFiloTab(tabName) {
    const aracBtn = document.getElementById('tab-btn-araclar');
    const soforBtn = document.getElementById('tab-btn-soforler');
    const cizelgeBtn = document.getElementById('tab-btn-cizelge');

    const aracSub = document.getElementById('sub-araclar');
    const soforSub = document.getElementById('sub-soforler');
    const cizelgeSub = document.getElementById('sub-cizelge');

    // Reset styles
    const inactiveClass = "bf-fleet-tab";
    const activeClass = "bf-fleet-tab is-active";

    if (aracBtn) aracBtn.className = inactiveClass;
    if (soforBtn) soforBtn.className = inactiveClass;
    if (cizelgeBtn) cizelgeBtn.className = inactiveClass;

    if (aracSub) { aracSub.classList.add('hidden'); aracSub.classList.remove('block'); }
    if (soforSub) { soforSub.classList.add('hidden'); soforSub.classList.remove('block'); }
    if (cizelgeSub) { cizelgeSub.classList.add('hidden'); cizelgeSub.classList.remove('block'); }

    // Set active
    if (tabName === 'araclar' && aracBtn && aracSub) {
        aracBtn.className = activeClass;
        aracSub.classList.remove('hidden');
        aracSub.classList.add('block');
        if (typeof fetchAraclar === 'function') window.loadViewData('module:filo', () => fetchAraclar());
    } else if (tabName === 'soforler' && soforBtn && soforSub) {
        soforBtn.className = activeClass;
        soforSub.classList.remove('hidden');
        soforSub.classList.add('block');
        if (typeof fetchSoforler === 'function') window.loadViewData('filo:soforler', () => fetchSoforler());
    } else if (tabName === 'cizelge' && cizelgeBtn && cizelgeSub) {
        cizelgeBtn.className = activeClass;
        cizelgeSub.classList.remove('hidden');
        cizelgeSub.classList.add('block');
        if (typeof fetchOzmalCizelge === 'function') window.loadViewData('filo:cizelge', () => fetchOzmalCizelge());
    }
    const selectedFiloTab = tabName === 'araclar' ? aracBtn : tabName === 'soforler' ? soforBtn : cizelgeBtn;
    window.setVisibleModuleBrowserTitle('module-filo', 'Özmal Filo', selectedFiloTab?.textContent);
}

/* === 1.C. TAŞERON ALT SEKMELERİ === */
window.initTaseronHakedisMonth = function () {
    const select = document.getElementById('taseron-hakedis-month');
    if (!select || select.tagName !== 'SELECT') return;

    const previousValue = select.value;
    const today = new Date();
    const months = [];
    // Geçmiş raporlar için beş yıl, planlama için gelecek bir yıl sunulur.
    for (let offset = -60; offset <= 12; offset += 1) {
        const date = new Date(today.getFullYear(), today.getMonth() + offset, 1);
        const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        const label = date.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
        months.push({ value, label });
    }
    months.reverse();
    select.innerHTML = '<option value="">Dönem seçin</option>' + months
        .map(item => `<option value="${item.value}">${item.label}</option>`)
        .join('');

    const available = months.some(item => item.value === previousValue);
    select.value = available ? previousValue : `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
};

window.initCariHakedisMonth = function () {
    const select = document.getElementById('filter-cari-hakedis-ay');
    if (!select || select.tagName !== 'SELECT') return;

    const previousValue = select.value;
    const today = new Date();
    const months = [];
    for (let offset = -60; offset <= 12; offset += 1) {
        const date = new Date(today.getFullYear(), today.getMonth() + offset, 1);
        const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        months.push({ value, label: date.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' }) });
    }
    months.reverse();
    select.innerHTML = '<option value="">Dönem seçin</option>' + months
        .map(item => `<option value="${item.value}">${item.label}</option>`)
        .join('');

    const available = months.some(item => item.value === previousValue);
    select.value = available ? previousValue : `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
};

window.switchTaseronTab = function (tabName) {
    const tabs = ['liste', 'hakedis', 'sefer', 'evrak'];
    const inactiveClass = "contractor-tab";
    const activeClass = "contractor-tab is-active";

    tabs.forEach(t => {
        const btn = document.getElementById(`taseron-tab-${t}`);
        const content = document.getElementById(`taseron-content-${t}`);
        if (btn) btn.className = inactiveClass;
        if (content) {
            content.classList.add('hidden');
            content.classList.remove('block');
        }
    });

    const activeBtn = document.getElementById(`taseron-tab-${tabName}`);
    const activeContent = document.getElementById(`taseron-content-${tabName}`);

    if (activeBtn) activeBtn.className = activeClass;
    if (activeContent) {
        activeContent.classList.remove('hidden');
        activeContent.classList.add('block');
    }
    window.setVisibleModuleBrowserTitle('module-taseron', 'Taşeronlar', activeBtn?.textContent);

    // Tab'a özgü veri yükle
    if (tabName === 'liste' && typeof fetchTaseronlar === 'function') window.loadViewData('module:taseron', () => fetchTaseronlar());
    if (tabName === 'hakedis') {
        if (typeof window.initTaseronHakedisMonth === 'function') window.initTaseronHakedisMonth();
        const period = getViewPeriod('taseron-hakedis-month');
        if (typeof fetchTaseronHakedis === 'function') window.loadViewData(`taseron:hakedis:${period}`, () => fetchTaseronHakedis());
    }
    if (tabName === 'sefer' && typeof fetchTaseronSeferler === 'function') window.loadViewData('taseron:seferler', () => fetchTaseronSeferler());

    if (window.lucide) window.lucide.createIcons();
};

/* === HELPER FUNCTIONS === */
window.formatCurrency = (amount) => {
    return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(amount || 0);
};

// Özet kartları için kuruşsuz gösterim (tablolar formatCurrency ile kuruşlu kalır)
window.formatCurrencyShort = (amount) => {
    return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(Math.round(Number(amount) || 0));
};

window.formatDate = (dateStr) => {
    if (!dateStr) return '-';
    try {
        const date = new Date(dateStr);
        return new Intl.DateTimeFormat('tr-TR').format(date);
    } catch { return dateStr; }
};

/* === 2. FİNANS ALT SEKMELERİ === */
// Genel sekme geçiş fonksiyonu
window.switchTab = function (modulePrefix, tabName, clickedButton) {

    // Find all buttons in the nav container
    const navContainer = document.getElementById(`${modulePrefix}-tabs-nav`);
    if (!navContainer) return;
    const tabButtons = navContainer.querySelectorAll('button');
    const tabContents = document.querySelectorAll(`#module-${modulePrefix} [id^="content-"]`);

    // Reset all buttons to inactive style
    tabButtons.forEach(btn => {
        btn.className = "px-5 py-2 text-sm font-bold rounded-lg text-gray-500 hover:text-white hover:bg-white/5 transition-all";
    });

    // Hide all contents
    tabContents.forEach(content => {
        content.classList.add('hidden');
        content.classList.remove('block');
    });

    // Set clicked button to active
    let activeClass = "px-5 py-2 text-sm font-bold rounded-lg bg-blue-500 text-white shadow-lg shadow-blue-500/20 transition-all";
    if (modulePrefix === 'cari' || modulePrefix === 'finans') {
        activeClass = "px-5 py-2 text-sm font-bold rounded-lg bg-orange-500 text-white shadow-lg shadow-orange-500/20 transition-all";
    }

    clickedButton.className = activeClass;

    // Show related content
    const activeContent = document.getElementById(`content-${tabName}`);
    if (activeContent) {
        activeContent.classList.remove('hidden');
        activeContent.classList.add('block');
    } else {
    }

    window.setVisibleModuleBrowserTitle(
        `module-${modulePrefix}`,
        modulePrefix === 'finans' ? 'Hakediş' : modulePrefix === 'cari' ? 'Cariler' : modulePrefix,
        clickedButton?.textContent
    );

    if (window.lucide) window.lucide.createIcons();

    if (modulePrefix === 'finans') {
        if (tabName === 'taseron-finans' && typeof window.initCariHakedisMonth === 'function') {
            window.initCariHakedisMonth();
        }
        const financeCacheKey = `finans:${tabName}:${getViewPeriod(
            tabName === 'taseron-finans' ? 'filter-cari-hakedis-ay' :
            tabName === 'taseron-rapor' ? 'filter-taseron-rapor-ay' :
            tabName === 'yakit' ? 'filter-yakit-ay' :
            tabName === 'aylik-odeme' ? 'filter-aylik-odeme-ay' :
            'filter-bordro-ay'
        )}`;
        const cachedFinanceSnapshot = window.__viewDataCache.get(financeCacheKey)?.value;
        const isFirstFinanceLoad = !cachedFinanceSnapshot;
        const k1t = document.getElementById('fin-kpi1-title');
        const k1d = document.getElementById('fin-kpi1-desc');
        const k1i = document.getElementById('fin-kpi1-icon');
        const k2t = document.getElementById('fin-kpi2-title');
        const k2d = document.getElementById('fin-kpi2-desc');
        const k2i = document.getElementById('fin-kpi2-icon');
        const k3t = document.getElementById('fin-kpi3-title');
        const k3d = document.getElementById('fin-kpi3-desc');
        const k3i = document.getElementById('fin-kpi3-icon');

        if (k1t) {
            if (tabName === 'taseron-finans' || tabName === 'taseron-rapor') {
                k1t.innerText = 'Brüt Hakediş'; k1d.innerText = 'Toplam Kazanç'; if(k1i) k1i.setAttribute('data-lucide', 'trending-up');
                k2t.innerText = 'Yakıt Kesintisi'; k2d.innerText = 'Mazot Mahsubu'; if(k2i) k2i.setAttribute('data-lucide', 'fuel');
                k3t.innerText = 'Net Hakediş'; k3d.innerText = 'Ödenmesi Gereken'; if(k3i) k3i.setAttribute('data-lucide', 'banknote');
            } else if (tabName === 'yakit') {
                k1t.innerText = 'Yakıt Alımı'; k1d.innerText = 'İşlem Sayısı'; if(k1i) k1i.setAttribute('data-lucide', 'hash');
                k2t.innerText = 'Toplam Litre'; k2d.innerText = 'Aylık Tüketim'; if(k2i) k2i.setAttribute('data-lucide', 'droplet');
                k3t.innerText = 'Toplam Tutar'; k3d.innerText = 'Yakıt Maliyeti'; if(k3i) k3i.setAttribute('data-lucide', 'credit-card');
            } else if (tabName === 'aylik-odeme') {
                k1t.innerText = 'Toplam Hakediş'; k1d.innerText = 'Net Maaşlar'; if(k1i) k1i.setAttribute('data-lucide', 'wallet');
                k2t.innerText = 'Kesintiler'; k2d.innerText = 'Avans & Ceza'; if(k2i) k2i.setAttribute('data-lucide', 'scissors');
                k3t.innerText = 'Ödenecek Tutar'; k3d.innerText = 'Personele Ödeme'; if(k3i) k3i.setAttribute('data-lucide', 'check-circle');
            }
            if (window.lucide) window.lucide.createIcons();
        }

        if (isFirstFinanceLoad) {
            const elBrut = document.getElementById('fin-kpi-brut'); if (elBrut) elBrut.textContent = '...';
            const elYakit = document.getElementById('fin-kpi-yakit'); if (elYakit) elYakit.textContent = '...';
            const elNet = document.getElementById('fin-kpi-net'); if (elNet) elNet.textContent = '...';
        } else {
            const elBrut = document.getElementById('fin-kpi-brut'); if (elBrut) elBrut.textContent = cachedFinanceSnapshot.brut;
            const elYakit = document.getElementById('fin-kpi-yakit'); if (elYakit) elYakit.textContent = cachedFinanceSnapshot.yakit;
            const elNet = document.getElementById('fin-kpi-net'); if (elNet) elNet.textContent = cachedFinanceSnapshot.net;
        }
        const loadFinanceData = loader => window.loadViewData(financeCacheKey, async () => {
            await loader();
            return {
                brut: document.getElementById('fin-kpi-brut')?.textContent || '—',
                yakit: document.getElementById('fin-kpi-yakit')?.textContent || '—',
                net: document.getElementById('fin-kpi-net')?.textContent || '—'
            };
        }, 0);
        if (tabName === 'sofor-puantaj') loadFinanceData(() => fetchSoforMaasBordro());
        else if (tabName === 'sofor-finans') loadFinanceData(() => fetchSoforFinans());
        else if (tabName === 'sofor-maas') loadFinanceData(() => fetchSoforMaaslar());
        else if (tabName === 'taseron-finans') {
            loadFinanceData(() => fetchTaseronFinans());
        }
        else if (tabName === 'taseron-rapor') loadFinanceData(() => fetchTaseronAylikRapor());
        else if (tabName === 'yakit') loadFinanceData(() => fetchYakitlar());
        else if (tabName === 'aylik-odeme' && typeof fetchAylikOdemeOzeti === 'function') loadFinanceData(() => fetchAylikOdemeOzeti());
        else if (tabName === 'dagitim' && typeof window.fetchDagitimAnalizi === 'function') window.fetchDagitimAnalizi();
    } else if (modulePrefix === 'cari') {
        if (tabName === 'cariler') window.loadViewData('cari:cariler', () => fetchCariler());
        else if (tabName === 'bakim') window.loadViewData('cari:bakim', () => fetchBakimlar());
        else if (tabName === 'police') window.loadViewData('cari:police', () => fetchPoliceler());
        else if (tabName === 'taksitler') window.loadViewData('cari:taksitler', () => fetchTaksitler());
        else if (tabName === 'maaslar') window.loadViewData('cari:maaslar', () => fetchMaaslar());
        else if (tabName === 'kredi-kartlari') window.loadViewData('cari:kredi-kartlari', () => fetchKrediKartlari());
    }
}

/* === 2.A Kredi Kartı İşlem Detay Modalı (YENİ) === */
window.showKartIslemleri = function (txDataStr, kartAdi) {
    const modal = document.getElementById('general-modal');
    const modalTitle = document.getElementById('modal-title');
    const dynamicBody = document.getElementById('modal-dynamic-body');

    modalTitle.textContent = kartAdi + ' - Kart İşlemleri';
    let content = '<div class="space-y-4 max-h-[60vh] overflow-y-auto pr-2 custom-scrollbar">';

    try {
        const txList = JSON.parse(txDataStr);
        if (txList.length === 0) {
            content += '<p class="text-sm text-gray-400 italic">Bu karta ait henüz işlem bulunmamaktadır.</p>';
        } else {
            // Sort by date descending
            txList.sort((a, b) => new Date(b.islem_tarihi) - new Date(a.islem_tarihi));

            txList.forEach(tx => {
                const islemGunu = window.formatDate(tx.islem_tarihi);
                const desc = tx.aciklama || 'Belirtilmemiş Harcama';
                const ts = Number(tx.taksit_sayisi || 1);
                const tTutar = Number(tx.toplam_tutar || 0);
                const aylikTutar = (ts > 0) ? (tTutar / ts) : tTutar;
                const taksitBadge = (ts > 1)
                    ? `<span class="px-2 py-0.5 bg-blue-500/20 text-blue-400 font-bold text-[10px] rounded ml-2">${ts} Taksit</span>`
                    : `<span class="px-2 py-0.5 bg-white/10 text-gray-400 font-bold text-[10px] rounded ml-2">Tek Çekim</span>`;

                content += `
                    <div class="p-4 bg-white/5 border border-white/10 rounded-xl flex flex-col md:flex-row justify-between items-start md:items-center gap-4 hover:bg-white/10 transition-colors">
                        <div class="flex-1">
                            <div class="flex items-center mb-1">
                                <span class="text-xs font-bold text-gray-500 uppercase tracking-wider">${islemGunu}</span>
                                ${taksitBadge}
                            </div>
                            <p class="text-sm font-bold text-white">${desc}</p>
                        </div>
                        <div class="text-right flex-shrink-0">
                            <p class="text-sm font-bold text-orange-400 border-b border-orange-500/20 pb-1 mb-1">
                                Toplam: ${window.formatCurrency(tTutar)}
                            </p>
                            ${ts > 1 ? `<p class="text-[10px] text-gray-400">Aylık: <span class="text-white">${window.formatCurrency(aylikTutar)}/ay</span></p>` : ''}
                        </div>
                    </div>
                `;
            });
        }
    } catch (e) {
        content += `<p class="text-sm text-red-500">İşlemler yüklenirken hata oluştu.</p>`;
    }

    content += '</div>';
    dynamicBody.innerHTML = content;

    // Modify close button logic temporarily if needed, but default modal close will work.
    // In our generic modal, the 'Kaydet' button is always there.
    // For a view-only modal, we should probably hide the save button.
    const saveBtn = document.getElementById('modal-save-btn');
    if (saveBtn) {
        saveBtn.style.display = 'none';

        // Restore save button when modal closes
        const closeBtn = document.querySelector('#general-modal [onclick="closeModal()"]');
        if (closeBtn) {
            const oldOnclick = closeBtn.onclick;
            closeBtn.onclick = function () {
                saveBtn.style.display = 'block';
                closeModal();
                closeBtn.onclick = oldOnclick; // restore original
            };
        }

        // Catch clicking outside modal as well
        const modalEl = document.getElementById('general-modal');
        const oldClick = modalEl.onclick;
        modalEl.onclick = function (e) {
            if (e.target === modalEl) {
                saveBtn.style.display = 'block';
                closeModal();
                modalEl.onclick = oldClick;
            }
        };
    }

    modal.classList.remove('hidden');
}

/* === 2.B. ÖDEME PLANI FİLTRELEME (PHASE 8) === */
window.filterTaksitler = function (category) {
    const btns = {
        'HEPSİ': 'taksit-btn-all',
        'Police': 'taksit-btn-police',
        'Bakim': 'taksit-btn-bakim'
    };

    // Reset button styles
    Object.values(btns).forEach(id => {
        const b = document.getElementById(id);
        if (b) {
            b.className = "px-4 py-1.5 text-xs font-bold rounded-lg text-gray-500 hover:text-white transition-all";
        }
    });

    // Set active button style
    const activeBtn = document.getElementById(btns[category]);
    if (activeBtn) {
        activeBtn.className = "px-4 py-1.5 text-xs font-bold rounded-lg bg-orange-500 text-white transition-all";
    }

    // Call fetch with filter
    if (typeof fetchTaksitler === 'function') {
        fetchTaksitler(category);
    }
}

/* === 2.C. CARİ DETAY & EKSTRE (PHASE 8) === */
window.openCariDetail = function (cariId) {
    if (!cariId || cariId === 'undefined' || cariId === 'null') {
        console.warn("[CariDetail] Geçersiz ID:", cariId);
        if (typeof showToast === 'function') showToast("Bu işlem için bir Cari Kart eşleşmesi (ID) bulunamadı. Lütfen sayfayı yenileyip tekrar deneyin.", 'error');
        else alert("Bu işlem için bir Cari Kart eşleşmesi bulunamadı.");
        return;
    }
    const modal = document.getElementById('cari-detail-modal');
    if (!modal) return;

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    window.prepareDetailDrawer?.(modal, () => window.closeCariDetail());
    document.body.style.overflow = 'hidden';

    // Cari filtre çubuğunu görünür yap
    const filterContainer = document.getElementById('cari-detail-filter-container');
    if (filterContainer) filterContainer.classList.remove('hidden');

    // Farklı bir cari açılıyorsa tarih filtrelerini sıfırla
    if (window._lastCariId !== cariId) {
        const startInput = document.getElementById('cari-filter-start-date');
        const endInput = document.getElementById('cari-filter-end-date');
        if (startInput) startInput.value = '';
        if (endInput) endInput.value = '';
    }

    const statementLabels = {
        'cari-detail-borc-label': 'Toplam Borç',
        'cari-detail-odenen-label': 'Ödenen',
        'cari-detail-bakiye-label': 'Güncel Bakiye'
    };
    Object.entries(statementLabels).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    });

    // Fetch data
    if (typeof fetchCariDetails === 'function') {
        fetchCariDetails(cariId);
    }
    if (window.lucide) window.lucide.createIcons();
};

window.closeCariDetail = function () {
    const modal = document.getElementById('cari-detail-modal');
    if (!modal) return;

    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.body.style.overflow = '';
};

window.openKrediKartiDetay = function (kartId, kartAdi) {
    const modal = document.getElementById('cari-detail-modal');
    if (!modal) return;

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.body.style.overflow = 'hidden';

    // Kredi kartında tarih filtresini gizle
    const filterContainer = document.getElementById('cari-detail-filter-container');
    if (filterContainer) filterContainer.classList.add('hidden');

    // UI Reset for CC Statement
    document.getElementById('cari-detail-unvan').innerText = kartAdi;
    document.getElementById('cari-detail-tur').innerText = "Kredi Kartı Ekstresi";
    document.getElementById('cari-detail-borc').innerText = "Yükleniyor...";
    document.getElementById('cari-detail-odenen').innerText = "-";
    document.getElementById('cari-detail-bakiye').innerText = "-";

    const tbody = document.getElementById('cari-detail-tbody');
    const creditCardLabels = {
        'cari-detail-borc-label': 'Kart Harcaması',
        'cari-detail-odenen-label': 'Kart Limiti',
        'cari-detail-bakiye-label': 'Kullanılabilir Limit'
    };
    Object.entries(creditCardLabels).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    });

    if (tbody) tbody.innerHTML = '<tr><td colspan="6" class="py-12 text-center text-gray-500 italic">Harcamalar yükleniyor...</td></tr>';

    if (typeof fetchKrediKartiDetails === 'function') {
        fetchKrediKartiDetails(kartId);
    }
};

window.printCariEkstre = function () {
    const branding = window.CompanyBranding;
    const unvan = document.getElementById('cari-detail-unvan')?.innerText || 'Cari';
    const tur = document.getElementById('cari-detail-tur')?.innerText || 'Genel Cari';
    const borc = document.getElementById('cari-detail-borc')?.innerText || '₺0';
    const odenen = document.getElementById('cari-detail-odenen')?.innerText || '₺0';
    const bakiye = document.getElementById('cari-detail-bakiye')?.innerText || '₺0';
    const borcLabel = document.getElementById('cari-detail-borc-label')?.innerText || 'Toplam Borç';
    const odenenLabel = document.getElementById('cari-detail-odenen-label')?.innerText || 'Ödenen';
    const bakiyeLabel = document.getElementById('cari-detail-bakiye-label')?.innerText || 'Güncel Bakiye';

    const startDate = document.getElementById('cari-filter-start-date')?.value || '';
    const endDate = document.getElementById('cari-filter-end-date')?.value || '';

    let donemStr = 'Tüm İşlem Geçmişi';
    if (startDate && endDate) {
        donemStr = `${window.formatDate(startDate)} - ${window.formatDate(endDate)}`;
    } else if (startDate) {
        donemStr = `${window.formatDate(startDate)} Sonrası`;
    } else if (endDate) {
        donemStr = `${window.formatDate(endDate)} Öncesi`;
    }

    const trs = document.querySelectorAll('#cari-detail-tbody tr');
    let rowsHtml = '';
    
    trs.forEach(tr => {
        const tds = tr.querySelectorAll('td');
        if(tds.length < 5) return;
        
        const isDevir = tr.classList.contains('is-devir');
        const tarih = tds[0].innerText.trim();
        const islemDivs = tds[1].querySelectorAll('div');
        let islemTuru = '';
        if (islemDivs.length >= 2) {
            islemTuru = `<div style="font-weight: 700; color: ${isDevir ? '#c2410c' : '#0f172a'}; font-size: 11px;">${islemDivs[0].innerText.trim()}</div>
                         <div style="font-size: 10px; color: #64748b; text-transform: uppercase; margin-top: 2px;">${islemDivs[1].innerText.trim()}</div>`;
        } else {
            islemTuru = `<div style="font-weight: 700; color: ${isDevir ? '#c2410c' : '#0f172a'}; font-size: 11px;">${tds[1].innerText.trim()}</div>`;
        }
        
        const borcTutar = tds[2].innerText.trim();
        const alacakTutar = tds[3].innerText.trim();
        const bakiyeTutar = tds[4].innerText.trim();
        
        const trStyle = isDevir 
            ? 'background: #fff7ed; border-top: 2px solid #fdba74; border-bottom: 2px solid #fdba74;' 
            : '';
        const dateStyle = isDevir ? 'color: #c2410c; font-weight: bold;' : '';
        const bakiyeStyle = isDevir ? 'color: #c2410c; font-weight: 900;' : '';

        rowsHtml += `
            <tr style="${trStyle}">
                <td style="${dateStyle}">${tarih}</td>
                <td>${islemTuru}</td>
                <td class="text-right text-red-600 font-bold">${borcTutar}</td>
                <td class="text-right text-green-600 font-bold">${alacakTutar}</td>
                <td class="text-right font-black ${bakiyeStyle}">${bakiyeTutar}</td>
            </tr>
        `;
    });

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
        alert("Yazdırma penceresi açılamadı. Lütfen tarayıcınızın açılır pencere (popup) engelleyicisini kontrol ediniz.");
        return;
    }
    
    printWindow.document.write(`
        <!DOCTYPE html>
        <html>
            <head>
                <meta charset="utf-8">
                <title>${branding.getBrowserTitle(`Cari Hesap Ekstresi - ${unvan}`)}</title>
                ${branding.getFaviconLink()}
                <style>
                    ${branding.getPrintStyles()}
                    body { font-family: 'Segoe UI', Arial, sans-serif; padding: 30px; color: #111; line-height: 1.4; background: #fff; }
                    
                    .period-banner { display: flex; justify-content: space-between; align-items: center; background: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #ea580c; padding: 12px 18px; margin-bottom: 24px; border-radius: 6px; }
                    .period-title { font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; }
                    .period-value { font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 2px; }
                    .report-date { text-align: right; font-size: 11px; color: #64748b; }
                    .report-date strong { color: #0f172a; font-size: 13px; display: block; margin-top: 2px; }

                    .summary-box { display: flex; justify-content: space-between; margin-bottom: 28px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px 20px; }
                    .summary-item { text-align: center; flex: 1; }
                    .summary-item p { margin: 0 0 6px 0; font-size: 11px; color: #64748b; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; }
                    .summary-item h3 { margin: 0; font-size: 20px; color: #0f172a; font-weight: 800; }
                    .summary-item-border { border-right: 1px solid #e2e8f0; }
                    .summary-item.bakiye h3 { color: #ea580c; font-size: 22px; font-weight: 900; }
                    
                    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 30px; }
                    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; }
                    th { background: #f1f5f9; color: #475569; font-weight: 700; text-align: left; text-transform: uppercase; font-size: 11px; letter-spacing: 0.3px; }
                    .text-right { text-align: right; }
                    .text-center { text-align: center; }
                    .text-red-600 { color: #dc2626; }
                    .text-green-600 { color: #16a34a; }
                    .font-bold { font-weight: 700; }
                    .font-black { font-weight: 900; }
                    
                    .footer { text-align: center; font-size: 10px; color: #94a3b8; font-style: italic; margin-top: 40px; border-top: 1px dashed #e2e8f0; padding-top: 15px; }
                </style>
            </head>
            <body>
                ${branding.getPrintHeader({ title: unvan, subtitle: `${tur} • Hesap Ekstresi • Dönem: ${donemStr}` })}
                
                <div class="period-banner">
                    <div>
                        <span class="period-title">Ekstre Hesap Dönemi</span>
                        <div class="period-value">${donemStr}</div>
                    </div>
                    <div class="report-date">
                        Rapor Yazdırma Tarihi
                        <strong>${new Date().toLocaleDateString('tr-TR')}</strong>
                    </div>
                </div>

                <div class="summary-box">
                    <div class="summary-item summary-item-border">
                        <p>${borcLabel}</p>
                        <h3>${borc}</h3>
                    </div>
                    <div class="summary-item summary-item-border">
                        <p>${odenenLabel}</p>
                        <h3 class="text-green-600">${odenen}</h3>
                    </div>
                    <div class="summary-item bakiye">
                        <p>${bakiyeLabel}</p>
                        <h3>${bakiye}</h3>
                    </div>
                </div>
                
                <table>
                    <thead>
                        <tr>
                            <th style="width: 14%;">Tarih</th>
                            <th style="width: 44%;">İşlem Türü / Açıklama</th>
                            <th class="text-right" style="width: 14%;">Borç (+)</th>
                            <th class="text-right" style="width: 14%;">Alacak (-)</th>
                            <th class="text-right" style="width: 14%;">Kalan Bakiye</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml || '<tr><td colspan="5" class="text-center" style="padding: 24px; color: #94a3b8; font-style: italic;">Seçilen dönemde işlem geçmişi bulunmuyor.</td></tr>'}
                    </tbody>
                </table>
                
                ${branding.getPrintFooter('Tarih: ' + new Date().toLocaleDateString('tr-TR'))}
            </body>
        </html>
    `);
    
    printWindow.document.close();
    printWindow.setTimeout(() => { printWindow.print(); printWindow.close(); }, 500);
};

// Başlangıçta ilk sekmeyi aktif et
document.addEventListener('DOMContentLoaded', () => {
    // Set bordro month filter to current month
    const bordroAy = document.getElementById('filter-bordro-ay');
    if (bordroAy && !bordroAy.value) {
        const now = new Date();
        bordroAy.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }

    // Set taseron rapor month filter
    const taseronRaporAy = document.getElementById('filter-taseron-rapor-ay');
    if (taseronRaporAy && !taseronRaporAy.value) {
        const now = new Date();
        taseronRaporAy.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }

    const initialFinansTab = document.querySelector('#finans-tabs-nav button');
    if (initialFinansTab) {
        initialFinansTab.click();
    }
    const initialCariTab = document.querySelector('#cari-tabs-nav button');
    if (initialCariTab) {
        initialCariTab.click();
    }
});

/* === 3. MODAL (PENCERE) KONTROLLERİ === */
const modal = document.getElementById('general-modal');
const modalTitle = document.getElementById('modal-title');

window.openModal = function (title, id = null, extra = null) {
    modalTitle.textContent = title;
    const fleetModalTitles = ['Yeni Araç Ekle', 'Araç Güncelle', 'Araç Şoför Ata', 'Araç Evrak Güncelle', 'Araç Bakım Geçmişi', 'Yeni Poliçe Kaydı', 'Yeni Taşeron Kaydı', 'Yeni Sefer Hakedişi Ekle', 'Yeni Şoför Ekle', 'Şoför Güncelle', 'Yeni Müşteri Ekle', 'Müşteri Güncelle', 'Müşteriye Araç Tanımla', 'Yeni Servis Kaydı'];
    const receivablesModalTitles = ['Yeni Cari Hesap', 'Cari Güncelle', 'Yeni Ödeme Kaydı', 'Yeni Fatura Kaydı', 'Yeni Bakım/Parça Kaydı'];
    modal.classList.toggle('bf-fleet-modal', fleetModalTitles.includes(title));
    modal.classList.toggle('bf-receivables-modal', receivablesModalTitles.includes(title));
    modal.classList.toggle('bf-offer-modal', title === 'Yeni Teklif Ekle');
    modal.classList.toggle('bf-fuel-modal', title === 'Yeni Yakıt Kaydı');
    const dynamicBody = document.getElementById('modal-dynamic-body');
    const btnSaveContinue = document.getElementById('btn-save-continue');
    // Yeni açılan pencerede Kaydet her zaman kullanılabilir olmalı (önceki bir akış kilitli bırakmış olabilir).
    const generalSaveBtn = document.getElementById('modal-save-btn');
    if (generalSaveBtn) generalSaveBtn.disabled = false;
    
    if (btnSaveContinue) {
        if (title === 'Yeni Yakıt/KM Fişi') {
            btnSaveContinue.classList.remove('hidden');
        } else {
            btnSaveContinue.classList.add('hidden');
        }
    }
    
    let content = '';

    if (title === 'Yeni Araç Ekle' || title === 'Yeni Taşeron Kaydı') {
        // Tek araç ekleme formu: Özmal / Taşeron formun içinde seçilir
        const baslangicMulkiyet = title === 'Yeni Taşeron Kaydı' ? 'TAŞERON' : 'ÖZMAL';
        content = `
                    <p class="text-sm text-gray-400 mb-6">Yeni araç kaydı. Önce aracın Özmal mı Taşeron mu olduğunu seçin.</p>
                    <div class="space-y-6">
                        <div>
                            <span class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Sahiplik *</span>
                            <input type="hidden" id="arac-mulkiyet" value="${baslangicMulkiyet}">
                            <div class="grid grid-cols-2 gap-3">
                                <button type="button" data-yeni-mulkiyet="ÖZMAL" onclick="window.setYeniAracMulkiyet('ÖZMAL')" class="rounded-2xl border border-white/10 px-4 py-3 text-left transition-all">
                                    <div class="text-sm font-black text-white">Özmal</div>
                                    <div class="text-[11px] text-gray-400 mt-0.5">Kendi aracımız</div>
                                </button>
                                <button type="button" data-yeni-mulkiyet="TAŞERON" onclick="window.setYeniAracMulkiyet('TAŞERON')" class="rounded-2xl border border-white/10 px-4 py-3 text-left transition-all">
                                    <div class="text-sm font-black text-white">Taşeron</div>
                                    <div class="text-[11px] text-gray-400 mt-0.5">Dışarıdan çalışan araç</div>
                                </button>
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Plaka</label>
                            <input type="text" id="arac-plaka" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Plaka Giriniz">
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Marka Model</label>
                                <input type="text" id="arac-marka" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Marka Model Giriniz">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Çalıştığı Şirket</label>
                                <select id="arac-sirket" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium appearance-none">
                                    <option value="Belirtilmemiş">Belirtilmemiş</option>
                                    <option value="IDEOL">${window.CompanyBranding.companyDisplayName('IDEOL')}</option>
                                    <option value="DİKKAN">DİKKAN</option>
                                    <option value="M.K.">M.K.</option>
                                </select>
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Araç Sınıfı</label>
                                <select id="arac-sinifi" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium appearance-none">
                                    <option value="">Sınıflandırılmamış</option>
                                    <option value="TAKSİ">Taksi</option>
                                    <option value="16+1">16+1 Minibüs</option>
                                    <option value="27+1">27+1 Midibüs</option>
                                    <option value="46+1">46+1 Otobüs</option>
                                    <option value="DİĞER">Diğer</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Belge Türü</label>
                                <select id="arac-belge" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium appearance-none">
                                    <option value="Yok">Yok</option>
                                    <option value="D2">D2 Belgesi</option>
                                    <option value="D4S">D4S Belgesi</option>
                                    <option value="U-ETDS">U-ETDS Sistemi</option>
                                    <option value="Diğer">Diğer</option>
                                </select>
                            </div>
                        </div>
                        <div id="arac-taseron-alani" class="hidden rounded-2xl border border-blue-500/20 bg-blue-500/5 p-4 space-y-4">
                            <p class="text-[10px] font-black uppercase tracking-widest text-blue-300">Taşeron bilgileri</p>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Araç Sahibi / Firma *</label>
                                <input type="text" id="arac-firma" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Sahibin adı ya da firma unvanı">
                            </div>
                            <div class="grid grid-cols-2 gap-4">
                                <div>
                                    <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Anlaşılan Ücret (₺)</label>
                                    <input type="number" id="arac-kira" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="0.00">
                                </div>
                                <div>
                                    <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Şoför</label>
                                    <select id="arac-sofor" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                                </div>
                            </div>
                        </div>
                    </div>
                `;
        setTimeout(() => {
            window.setYeniAracMulkiyet(baslangicMulkiyet);
            loadSelectOptions('arac-sofor', 'soforler', 'id', 'ad_soyad');
        }, 50);
    } else if (title === 'Yeni Şoför Ekle') {
        content = `
                    <div class="space-y-6">
                        <div class="flex items-center gap-2 mb-2">
                            <i data-lucide="user" class="w-4 h-4 text-blue-500"></i>
                            <p class="text-xs font-bold uppercase tracking-widest text-blue-500">Kişisel Bilgiler</p>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ad Soyad *</label>
                                <input type="text" id="sofor-ad" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="İsim Soyisim">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Çalıştığı Şirket</label>
                                <select id="sofor-sirket" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium appearance-none">
                                    <option value="IDEOL">${window.CompanyBranding.companyDisplayName('IDEOL')}</option>
                                    <option value="DİKKAN">DİKKAN</option>
                                    <option value="M.K.">M.K.</option>
                                </select>
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">TC Kimlik No</label>
                                <input type="text" id="sofor-tc" maxlength="11" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="11 haneli">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Doğum Tarihi</label>
                                <input type="date" id="sofor-dogum" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Telefon</label>
                                <input type="text" id="sofor-telefon" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="05XX XXX XX XX">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-[10px] font-bold text-red-400 uppercase tracking-widest mb-2">Acil Durum Kişisi</label>
                                <input type="text" id="sofor-acil-kisi" class="w-full bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-red-500 transition-all font-medium" placeholder="İsim Soyisim">
                            </div>
                            <div>
                                <label class="block text-[10px] font-bold text-red-400 uppercase tracking-widest mb-2">Acil Durum Telefonu</label>
                                <input type="text" id="sofor-acil-telefon" class="w-full bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-red-500 transition-all font-medium" placeholder="05XX XXX XX XX">
                            </div>
                        </div>

                        <div class="flex items-center gap-2 mt-4 mb-2">
                            <i data-lucide="file-text" class="w-4 h-4 text-orange-500"></i>
                            <p class="text-xs font-bold uppercase tracking-widest text-orange-500">Belgeler & Ehliyet</p>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ehliyet Sınıfı</label>
                                <select id="sofor-ehliyet" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="">Seçiniz...</option>
                                    <option value="B">B Sınıfı</option>
                                    <option value="C">C Sınıfı</option>
                                    <option value="CE">CE Sınıfı</option>
                                    <option value="D">D Sınıfı</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">SRC Belgesi</label>
                                <select id="sofor-src" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="Yok">Yok</option>
                                    <option value="SRC-1">SRC-1</option>
                                    <option value="SRC-2">SRC-2</option>
                                    <option value="SRC-3">SRC-3</option>
                                    <option value="SRC-4">SRC-4</option>
                                    <option value="SRC-5">SRC-5</option>
                                </select>
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Belge / Sözleşme URL</label>
                            <input type="text" id="sofor-belge-url" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="https://...">
                        </div>

                        <div class="flex items-center gap-2 mt-4 mb-2">
                            <i data-lucide="banknote" class="w-4 h-4 text-indigo-500"></i>
                            <p class="text-xs font-bold uppercase tracking-widest text-indigo-500">Maaş & Sigorta</p>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Aylık Maaş (₺)</label>
                                <input type="number" id="sofor-aylik-maas" value="0" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="35000">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Günlük Yevmiye (₺)</label>
                                <input type="number" id="sofor-ucret" value="0" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="0">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Sigorta</label>
                                <select id="sofor-sigorta" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="SGK">SGK</option>
                                    <option value="Bağkur">Bağkur</option>
                                    <option value="Yok">Yok</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">İşe Başlama</label>
                                <input type="date" id="sofor-ise-baslama" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Sigorta Başlangıç</label>
                                <input type="date" id="sofor-sigorta-baslangic" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">IBAN</label>
                            <input type="text" id="sofor-iban" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium font-mono" placeholder="TR00 0000 0000 0000 0000 0000 00">
                        </div>
                    </div>
                `;
    } else if (title === 'Yeni Teklif Ekle') {
        content = `
            <div class="bf-offer-form">
                <div class="bf-offer-form-grid">
                    <label>Cari / Müşteri *
                        <select id="teklif-firma"><option value="">Cariler yükleniyor...</option></select>
                    </label>
                    <label>Teklif Tarihi *
                        <input type="date" id="teklif-tarih" value="${new Date().toISOString().split('T')[0]}">
                    </label>
                </div>
                <div class="bf-offer-form-grid">
                    <label>Araç *<select id="teklif-arac"><option value="">Araçlar yükleniyor...</option></select></label>
                    <label>Poliçe Türü *<select id="teklif-tur"><option value="Trafik">Trafik Sigortası</option><option value="Kasko">Kasko</option><option value="Koltuk Sigortası">Koltuk Sigortası</option><option value="Diğer">Diğer</option></select></label>
                </div>
                <label>Teklif Konusu / Açıklaması *
                    <textarea id="teklif-konu" placeholder="Örn: 35 ABC 123 plakalı araç için yıllık trafik sigortası"></textarea>
                </label>
                <section>
                    <div class="flex items-center justify-between mb-2">
                        <div><h4 class="text-sm font-bold">Teklif Kalemleri</h4><p class="text-xs text-gray-500 mt-1">Miktar, birim fiyat ve KDV üzerinden otomatik hesaplanır.</p></div>
                        <button type="button" class="btn-secondary" onclick="window.teklifKalemEkle()"><i data-lucide="plus"></i>Satır Ekle</button>
                    </div>
                    <div class="bf-offer-lines">
                        <div class="bf-offer-lines-head"><span>Açıklama</span><span>Miktar</span><span>Birim Fiyat</span><span>KDV</span><span class="text-right">Toplam</span><span></span></div>
                        <div id="teklif-kalemler"></div>
                    </div>
                </section>
                <div class="bf-offer-form-footer">
                    <p class="text-xs text-gray-500 max-w-xs">Kaydetmek cari hesabını etkilemez. Finansal kayıt yalnızca “Onaylandı” aksiyonundan sonra oluşur.</p>
                    <div class="bf-offer-totals">
                        <div><span>Ara toplam</span><strong id="teklif-ara-toplam">₺0,00</strong></div>
                        <div><span>KDV</span><strong id="teklif-kdv-toplam">₺0,00</strong></div>
                        <div><span>Genel toplam</span><strong id="teklif-genel-toplam">₺0,00</strong></div>
                    </div>
                </div>
                <details class="bf-offer-details">
                    <summary>Ek poliçe ve ödeme bilgileri</summary>
                    <div class="bf-offer-details-content">
                        <label>Taksit Sayısı<select id="teklif-taksit"><option value="1">Peşin</option><option value="2">2 Taksit</option><option value="3">3 Taksit</option><option value="4">4 Taksit</option><option value="6">6 Taksit</option><option value="9">9 Taksit</option><option value="12">12 Taksit</option></select></label>
                        <label>Poliçe Bitiş Tarihi<input type="date" id="teklif-bitis"></label>
                    </div>
                </details>
            </div>
        `;
        setTimeout(async () => {
            loadSelectOptions('teklif-arac', 'araclar', 'id', 'plaka');
            const firmaSelect = document.getElementById('teklif-firma');
            if (firmaSelect && window.supabaseClient && window.supabaseUrl !== 'YOUR_SUPABASE_URL') {
                const { data: cariler } = await window.supabaseClient
                    .from('cariler').select('id, unvan').order('unvan');
                firmaSelect.innerHTML = '<option value="">Cari / müşteri seçin</option>';
                (cariler || []).forEach(c => {
                    const opt = document.createElement('option');
                    opt.value = c.id;
                    opt.textContent = c.unvan;
                    firmaSelect.appendChild(opt);
                });
            }
            window.teklifKalemEkle({ aciklama: '', miktar: 1, birim_fiyat: 0, kdv_oran: 20 });
        }, 50);
    } else if (title === 'Yeni Puantaj Gir') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Şoförün günlük çalışma, izin veya rapor durumunu sisteme işleyiniz.</p>
                    <div class="space-y-6">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Şoför Seçin</label>
                                <select id="puantaj-sofor" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Araç Seçin</label>
                                <select id="puantaj-arac" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Tarih</label>
                            <input type="date" id="puantaj-tarih" value="${new Date().toISOString().split('T')[0]}" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Durum</label>
                            <select id="puantaj-durum" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                <option value="ÇALIŞTI">ÇALIŞTI</option>
                                <option value="İZİNLİ">İZİNLİ</option>
                                <option value="RAPORLU">RAPORLU</option>
                                <option value="DEVAMSIZ">DEVAMSIZ</option>
                            </select>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Harcırah (₺)</label>
                            <input type="number" step="0.01" id="puantaj-harcirah" value="0" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Tutar">
                        </div>
                    </div>
                `;
        setTimeout(() => {
            loadSelectOptions('puantaj-sofor', 'soforler', 'id', 'ad_soyad');
            loadSelectOptions('puantaj-arac', 'araclar', 'id', 'plaka');
        }, 50);
    } else if (title === 'Yeni Finans İşlemi') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Şoför bazlı finansal işlem (maaş, avans, kesinti vb.) girişi yapın.</p>
                    <div class="space-y-6"><div><label class="block text-xs font-bold text-gray-500 mb-2">İşlem tarihi</label><input id="finans-tarih" type="date" value="${window.FuelAnalytics.todayIstanbul()}" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3"></div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Şoför Seçin</label>
                            <select id="finans-sofor" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">İşlem Türü</label>
                            <select id="finans-tur" onchange="if(window.handleFinansTurChange) window.handleFinansTurChange(this.value)" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                <option value="MAAŞ">MAAŞ (+)</option>
                                <option value="PRİM/HARCIRAH">PRİM/HARCIRAH (+)</option>
                                <option value="AVANS">AVANS (-)</option>
                                <option value="KESİNTİ (Ceza/Hasar)">KESİNTİ (Ceza/Hasar) (-)</option>
                            </select>
                        </div>
                        
                        <!-- DİNAMİK ALANLAR (Geri Ödeme Şekli, Ceza No vb.) -->
                        <div id="finans-dinamik-alanlar" class="hidden bg-black/20 p-4 rounded-xl border border-white/5 space-y-4">
                        </div>

                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Tutar (₺)</label>
                            <input type="number" step="0.01" id="finans-tutar" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Tutar">
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Açıklama</label>
                            <input type="text" id="finans-aciklama" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="İşlem Açıklaması">
                        </div>
                    </div>
                `;
        setTimeout(() => loadSelectOptions('finans-sofor', 'soforler', 'id', 'ad_soyad'), 50);
    } else if (title === 'Yeni Sefer Hakedişi Ekle') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Taşeron araçlar için yeni sefer hakedişi kaydı oluşturun.</p>
                    <div class="space-y-6">
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Araç Seçin</label>
                            <select id="taseron-arac" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Sefer Tarihi</label>
                            <input type="date" id="taseron-tarih" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Güzergah</label>
                            <input type="text" id="taseron-guzergah" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Rota Bilgisi">
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Anlaşılan Tutar</label>
                                <input type="number" step="0.01" id="taseron-tutar" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="10000">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Yakıt Kesintisi</label>
                                <input type="number" step="0.01" id="taseron-yakit" value="0" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                    </div>
                `;
        setTimeout(() => loadSelectOptions('taseron-arac', 'araclar', 'id', 'plaka', 'mulkiyet_durumu', ['TAŞERON']), 50);
    } else if (title === 'Yeni Müşteri Ekle') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Kurumsal müşteri ve iş ortağı bilgilerini detaylı olarak kaydedin.</p>
                    <div class="space-y-6">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Müşteri / Kurum Adı</label>
                                <input type="text" id="musteri-ad" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Kurum Adı">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Vergi No / Daire</label>
                                <input type="text" id="musteri-vergi" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="0000000000">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Yetkili Kişi</label>
                                <input type="text" id="musteri-yetkili" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Ad Soyad">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Telefon</label>
                                <input type="text" id="musteri-tel" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="05XX XXX XX XX">
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Adres</label>
                            <textarea id="musteri-adres" rows="2" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Tam Adres"></textarea>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Vade (Gün)</label>
                                <input type="number" id="musteri-vade" value="30" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                             <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Logo/Evrak URL</label>
                                <input type="text" id="musteri-logo" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="https://...">
                            </div>
                        </div>
                    </div>
                `;
    } else if (title === 'Yeni Servis Kaydı') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Müşteriye verilen günlük veya vardiyalı servis hizmetini kayıt altına alın.</p>
                    <div class="space-y-6">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Müşteri Seçin</label>
                                <select id="servis-musteri" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Kullanan Araç</label>
                                <select id="servis-arac" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Tarih</label>
                                <input type="date" id="servis-tarih" value="${new Date().toISOString().split('T')[0]}" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Vardiya / Yön</label>
                                <select id="servis-vardiya" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="SABAH">SABAH</option>
                                    <option value="AKŞAM">AKŞAM</option>
                                    <option value="GECE">GECE</option>
                                    <option value="EKSTRA">EKSTRA</option>
                                </select>
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Günlük Fatura Tutarı (₺)</label>
                            <input type="number" step="0.01" id="servis-fatura" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Tutar">
                        </div>
                    </div>
                `;
        setTimeout(() => {
            loadSelectOptions('servis-musteri', 'musteriler', 'id', 'ad');
            loadSelectOptions('servis-arac', 'araclar', 'id', 'plaka');
        }, 50);
    } else if (title === 'Araç Şoför Ata') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Seçili araca atamak istediğiniz aktif şoförü listeden seçiniz.</p>
                    <input type="hidden" id="atama-arac-id" value="">
                    <div class="space-y-6">
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Şoför Seçin</label>
                            <select id="atama-sofor" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                        </div>
                    </div>
                `;
        setTimeout(() => loadSelectOptions('atama-sofor', 'soforler', 'id', 'ad_soyad'), 50);
    } else if (title === 'Şoför Güncelle') {
        content = `
                    <div class="space-y-6">
                        <div class="flex items-center gap-2 mb-2">
                            <i data-lucide="user" class="w-4 h-4 text-blue-500"></i>
                            <p class="text-xs font-bold uppercase tracking-widest text-blue-500">Kişisel Bilgiler</p>
                        </div>
                        <input type="hidden" id="edit-sofor-id" value="">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ad Soyad *</label>
                                <input type="text" id="edit-sofor-ad" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Çalıştığı Şirket</label>
                                <select id="edit-sofor-sirket" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium appearance-none">
                                    <option value="IDEOL">${window.CompanyBranding.companyDisplayName('IDEOL')}</option>
                                    <option value="M.K.">M.K.</option>
                                </select>
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">TC Kimlik No</label>
                                <input type="text" id="edit-sofor-tc" maxlength="11" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Doğum Tarihi</label>
                                <input type="date" id="edit-sofor-dogum" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Telefon</label>
                                <input type="text" id="edit-sofor-telefon" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-[10px] font-bold text-red-400 uppercase tracking-widest mb-2">Acil Durum Kişisi</label>
                                <input type="text" id="edit-sofor-acil-kisi" class="w-full bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-red-500 transition-all font-medium" placeholder="İsim Soyisim">
                            </div>
                            <div>
                                <label class="block text-[10px] font-bold text-red-400 uppercase tracking-widest mb-2">Acil Durum Telefonu</label>
                                <input type="text" id="edit-sofor-acil-telefon" class="w-full bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-red-500 transition-all font-medium" placeholder="05XX XXX XX XX">
                            </div>
                        </div>

                        <div class="flex items-center gap-2 mt-4 mb-2">
                            <i data-lucide="file-text" class="w-4 h-4 text-orange-500"></i>
                            <p class="text-xs font-bold uppercase tracking-widest text-orange-500">Belgeler & Ehliyet</p>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ehliyet Sınıfı</label>
                                <select id="edit-sofor-ehliyet" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="">Seçiniz...</option>
                                    <option value="B">B Sınıfı</option>
                                    <option value="C">C Sınıfı</option>
                                    <option value="CE">CE Sınıfı</option>
                                    <option value="D">D Sınıfı</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">SRC Belgesi</label>
                                <select id="edit-sofor-src" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="Yok">Yok</option>
                                    <option value="SRC-1">SRC-1</option>
                                    <option value="SRC-2">SRC-2</option>
                                    <option value="SRC-3">SRC-3</option>
                                    <option value="SRC-4">SRC-4</option>
                                    <option value="SRC-5">SRC-5</option>
                                </select>
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Belge / Sözleşme URL</label>
                            <input type="text" id="edit-sofor-belge-url" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                        </div>

                        <div class="flex items-center gap-2 mt-4 mb-2">
                            <i data-lucide="banknote" class="w-4 h-4 text-indigo-500"></i>
                            <p class="text-xs font-bold uppercase tracking-widest text-indigo-500">Maaş & Sigorta</p>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Aylık Maaş (₺)</label>
                                <input type="number" id="edit-sofor-aylik-maas" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Günlük Yevmiye (₺)</label>
                                <input type="number" id="edit-sofor-ucret" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Sigorta</label>
                                <select id="edit-sofor-sigorta" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="SGK">SGK</option>
                                    <option value="Bağkur">Bağkur</option>
                                    <option value="Yok">Yok</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">İşe Başlama</label>
                                <input type="date" id="edit-sofor-ise-baslama" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Sigorta Başlangıç</label>
                                <input type="date" id="edit-sofor-sigorta-baslangic" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                    </div>
                `;
    } else if (title === 'Araç Evrak Güncelle') {
        content = `
                    <p class="text-sm text-gray-400 mb-6">Aracın kritik evrak (vize, sigorta, kasko) tarihlerini ve belgelerini güncelleyin.</p>
                    
                    <div class="mb-6 p-4 bg-blue-500/10 border border-blue-500/20 rounded-xl flex items-center justify-between gap-4">
                        <div class="text-xs text-blue-400">
                            <span class="font-bold block text-sm text-blue-300 mb-1">Poliçeyi Cariye İşlemek İster misin?</span>
                            Poliçeyi detaylı olarak (tutar, cari/acente, kredi kartı) işlemek için detaylı kayıt oluşturabilirsin.
                        </div>
                        <button type="button" onclick="const aId=document.getElementById('evrak-arac-id').value; window.openModal('Yeni Poliçe Kaydı', aId);" class="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all shadow-lg shadow-blue-500/20">
                            DETAYLI POLİÇE EKLE
                        </button>
                    </div>

                    <input type="hidden" id="evrak-arac-id" value="">
                    <div class="space-y-6">
                        <div class="grid grid-cols-2 gap-4 border-b border-white/5 pb-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Vize Bitiş</label>
                                <input type="date" id="evrak-vize" class="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Vize Belgesi (URL)</label>
                                <input type="text" id="evrak-vize-url" class="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm" placeholder="https://...">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4 border-b border-white/5 pb-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Sigorta Bitiş</label>
                                <input type="date" id="evrak-sigorta" class="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Sigorta Belgesi (URL)</label>
                                <input type="text" id="evrak-sigorta-url" class="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm" placeholder="https://...">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Kasko Bitiş</label>
                                <input type="date" id="evrak-kasko" class="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Kasko Belgesi (URL)</label>
                                <input type="text" id="evrak-kasko-url" class="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm" placeholder="https://...">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4 mt-4 pt-4 border-t border-white/5">
                            <div>
                                <label class="block text-xs font-bold text-purple-400 uppercase tracking-widest mb-2">Koltuk Sig. Bitiş</label>
                                <input type="date" id="evrak-koltuk" class="w-full bg-white/5 border border-purple-500/20 rounded-xl px-3 py-2 text-white text-sm">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-purple-400 uppercase tracking-widest mb-2">Koltuk Sig. Belgesi (URL)</label>
                                <input type="text" id="evrak-koltuk-url" class="w-full bg-white/5 border border-purple-500/20 rounded-xl px-3 py-2 text-white text-sm" placeholder="https://...">
                            </div>
                        </div>
                    </div>
                `;
    } else if (title === 'Müşteriye Araç Tanımla') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Fabrikaya araç tanımlayın. Tarife türü fabrika tipine göre otomatik belirlenir; fiyatları cari kart üzerinden ayarlayabilirsiniz.</p>
                    <div class="space-y-6">
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Müşteri / Fabrika Seçin</label>
                            <select id="tanim-musteri" onchange="window.handleTanimMusteriChange(this)" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Tanımlanacak Araç</label>
                            <select id="tanim-arac" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            <div class="mt-3 pt-3 border-t border-white/5">
                                <label class="block text-xs font-bold text-blue-400 uppercase tracking-widest mb-1.5 flex items-center gap-1.5">
                                    <i data-lucide="plus-circle" class="w-3.5 h-3.5"></i> Veya Listede Yoksa Yeni Plaka Girin:
                                </label>
                                <input type="text" id="tanim-yeni-plaka" placeholder="Örn: 45 J 1470" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 uppercase font-mono text-sm">
                                <p class="text-[11px] text-gray-500 mt-1">Geçerli bir plaka girdiğinizde sistemde yoksa otomatik eklenir ve taşeron/özmal kontrolü yapmanız hatırlatılır.</p>
                            </div>
                        </div>

                        <!-- Otomatik tarife bilgi kutusu -->
                        <div id="tanim-info-box" class="hidden p-4 rounded-xl border text-xs font-semibold leading-relaxed"></div>

                        <div class="pt-4">
                            <button type="button" onclick="document.getElementById('modal-save-btn').click()" class="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-4 rounded-2xl transition-all shadow-xl shadow-blue-500/10 flex items-center justify-center gap-2">
                                <i data-lucide="check-circle" class="w-5 h-5"></i> Tanımlamayı Tamamla
                            </button>
                        </div>
                    </div>
                `;
        setTimeout(() => {
            loadSelectOptions('tanim-musteri', 'musteriler', 'id', 'ad');
            loadSelectOptions('tanim-arac', 'araclar', 'id', 'plaka');
            
            window.handleTanimMusteriChange = function(select) {
                const text = select.options[select.selectedIndex]?.text || '';
                const infoBox = document.getElementById('tanim-info-box');
                const isDikkan = text.toUpperCase().includes('DİKKAN') || text.toUpperCase().includes('DIKKAN');
                if (text && infoBox) {
                    infoBox.classList.remove('hidden');
                    if (isDikkan) {
                        infoBox.className = 'p-4 rounded-xl border text-xs font-semibold leading-relaxed bg-amber-500/10 border-amber-500/30 text-amber-300';
                        infoBox.innerHTML = '✨ <strong>Dikkan Fabrikası</strong> — Puantaj açılınca otomatik olarak <strong>Tek · Vardiya · Mesai · 8 Çıkışı · 20:30 Girişi</strong> satırları oluşturulacak. Tarife türü: <code class="bg-black/30 px-1 rounded">Tek</code>';
                    } else {
                        infoBox.className = 'p-4 rounded-xl border text-xs font-semibold leading-relaxed bg-indigo-500/10 border-indigo-500/30 text-indigo-300';
                        infoBox.innerHTML = '✓ <strong>Standart Fabrika</strong> — Puantaj açılınca otomatik olarak <strong>Vardiya + Tek</strong> satırları oluşturulacak. Tarife türü: <code class="bg-black/30 px-1 rounded">Vardiya</code>';
                    }
                } else if (infoBox) {
                    infoBox.classList.add('hidden');
                }
            };
        }, 50);

    } else if (title === 'Yeni Yakıt Kaydı') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Manuel kayıtlar Excel kayıtlarıyla aynı yakıt_takip kaynağına yazılır.</p>
                    <div class="space-y-6">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Tarih *</label>
                                <input type="date" id="yakit-tarih" value="${new Date().toISOString().split('T')[0]}" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Araç / Plaka *</label>
                                <select id="yakit-arac" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Alınan Litre *</label>
                                <input type="number" step="0.01" min="0" id="yakit-litre" oninput="hesaplaYakit('litre')" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="0,00">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Birim Fiyat (₺)</label>
                                <input type="number" step="0.01" min="0" id="yakit-fiyat" oninput="hesaplaYakit('fiyat')" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="0,00">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Anlık Kilometre (KM)</label>
                                <input type="number" id="yakit-km" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium font-mono" placeholder="Örn: 125000">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Toplam Tutar (₺) *</label>
                                <input type="number" step="0.01" min="0" id="yakit-tutar" oninput="hesaplaYakit('tutar')" class="w-full bg-white/10 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none transition-all font-bold" placeholder="0,00">
                            </div>
                        </div>
                    </div>
                `;
        window.yakitManualCalcState = { fiyatManual: false, tutarManual: false };
        setTimeout(() => loadSelectOptions('yakit-arac', 'araclar', 'id', 'plaka'), 50);
    } else if (title === 'Yeni Yakıt/KM Fişi') {
        content = `
            <p class="text-sm text-gray-400 mb-6">Finansal raporlara dahil olmayan, tamamen KM ve lokal yakıt takibi için olan formdur.</p>
            <div class="space-y-6">
                <div class="grid grid-cols-2 gap-4">
                    <div>
                        <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Araç Seçimi *</label>
                        <select id="manuel-yakit-arac" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium appearance-none">
                            <option value="">-- Araç Seçin --</option>
                        </select>
                    </div>
                    <div>
                        <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Tarih *</label>
                        <input type="date" id="manuel-yakit-tarih" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium" value="${new Date().toISOString().split('T')[0]}">
                    </div>
                </div>
                
                <div class="grid grid-cols-2 gap-4">
                    <div>
                        <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Şoför Adı</label>
                        <input type="text" id="manuel-yakit-sofor" placeholder="İsteğe bağlı" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium">
                    </div>
                    <div>
                        <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Tutar (TL)</label>
                        <input type="number" id="manuel-yakit-tutar" step="0.01" placeholder="0.00" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium">
                    </div>
                </div>

                <div>
                    <label class="block text-xs font-bold text-orange-500 uppercase tracking-widest mb-2">Güncel Kilometre (KM) *</label>
                    <input type="number" id="manuel-yakit-km" placeholder="Araç ekranındaki KM'yi yazın" class="w-full bg-orange-500/10 border-2 border-orange-500/50 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-black text-lg">
                    <p class="text-[10px] text-gray-500 mt-2">NOT: Bu değer aracın ana "Güncel KM" değerini değiştirecektir, böylece yağ bakımı takip edilebilir.</p>
                </div>
            </div>
        `;
        setTimeout(() => loadSelectOptions('manuel-yakit-arac', 'araclar', 'id', 'plaka'), 50);
    } else if (title === 'Yeni Cari Hesap') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Tedarikçi, servis veya acente bilgilerinizi sisteme kaydederek ödeme takibini başlatın.</p>
                    <div class="space-y-6">
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Unvan / Firma Adı</label>
                            <input type="text" id="cari-unvan" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Firma tam adı">
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Cari Türü</label>
                                <select id="cari-tur" onchange="if(window.handleCariTurChange) window.handleCariTurChange(this.value)" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="Tedarikçi">Tedarikçi</option>
                                    <option value="Tamirci">Tamirci / Servis</option>
                                    <option value="Sigorta Acentesi">Sigorta Acentesi</option>
                                    <option value="Diğer">Diğer</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">İletişim No</label>
                                <input type="text" id="cari-telefon" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="0212 ...">
                            </div>
                        </div>
                        
                        <!-- DİNAMİK ALANLAR (Acente Levha No, Uzmanlık vb.) -->
                        <div id="cari-dinamik-alanlar" class="hidden bg-black/20 p-4 rounded-xl border border-white/5 space-y-4">
                        </div>

                    </div>
                `;
    } else if (title === 'Yeni Bakım/Parça Kaydı') {
        content = `
                    <div class="maintenance-form-intro"><span class="maintenance-form-icon"><i data-lucide="wrench"></i></span><div><strong>Bakım kaydı</strong><p>Araç ve işlem bilgileriyle hızlı başlayın; ödeme ve belge detaylarını gerektiğinde tamamlayın.</p></div></div>
                    <div class="maintenance-form">
                        <section class="maintenance-form-section">
                            <div class="maintenance-form-section-head"><span>01</span><div><h3>Araç ve tarih</h3><p>Bakım kaydının temel bilgileri</p></div></div>
                            <div class="maintenance-form-grid">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">İşlem Tarihi</label>
                                <input type="date" id="bakim-tarih" value="${new Date().toISOString().split('T')[0]}" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Araç Seçin</label>
                                <select id="bakim-arac" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            </div>
                        </div>
                        </section>
                        <section class="maintenance-form-section">
                            <div class="maintenance-form-section-head"><span>02</span><div><h3>Bakım işlemi</h3><p>Tür, servis, kilometre ve açıklama</p></div></div>
                            <div class="maintenance-form-grid">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">İşlem Türü</label>
                                <select id="bakim-tur" onchange="if(window.handleBakimTurChange) window.handleBakimTurChange(this.value)" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="Bakım/İşçilik">Bakım / İşçilik</option>
                                    <option value="Yedek Parça">Yedek Parça</option>
                                    <option value="Hasar Onarım">Hasar Onarım</option>
                                    <option value="Yağ Değişimi">Yağ Değişimi</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Tedarikçi/Tamirci</label>
                                <select id="bakim-cari" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            </div>
                        </div>

                        <!-- DİNAMİK ALANLAR (Parça Adı/Kodu, Hasar Dosya No) -->
                        <div id="bakim-dinamik-alanlar" class="hidden bg-black/20 p-4 rounded-xl border border-white/5 space-y-4">
                        </div>

                        <div class="maintenance-form-grid is-description">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Açıklama</label>
                                <input type="text" id="bakim-aciklama" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Örn: 10.000 Bakımı, Yağ Değişimi">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Anlık KM</label>
                                <input type="number" id="bakim-km" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium font-mono" placeholder="Örn: 125000">
                            </div>
                        </div>
                        </section>
                        <section class="maintenance-form-section">
                            <div class="maintenance-form-section-head"><span>03</span><div><h3>Finans ve belge</h3><p>Maliyet, ödeme yöntemi ve destekleyici belge</p></div></div>
                        <div class="maintenance-form-grid">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Toplam Tutar (₺)</label>
                                <input type="number" step="0.01" id="bakim-tutar" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="0.00">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Belge Yükle</label>
                                <input type="file" id="bakim-dosya" accept=".pdf,.jpg,.jpeg,.png" class="w-full text-sm text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:font-bold file:bg-orange-500/20 file:text-orange-400 hover:file:bg-orange-500/30 transition-all cursor-pointer">
                            </div>
                        </div>

                        <div class="maintenance-payment-grid">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ödeme Türü</label>
                                <select id="bakim-odeme-turu" onchange="if(window.handleOdemeTuruChange) window.handleOdemeTuruChange(this.value, 'bakim')" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="VADELİ (Cariye Yaz)">VADELİ (Cariye Yaz)</option>
                                    <option value="KREDİ KARTI">KREDİ KARTI İLE ÖDENDİ</option>
                                    <option value="CARİ HESABI">CARİ HESABINDAN ÖDENDİ</option>
                                    <option value="NAKİT / HAVALE">NAKİT / HAVALE İLE ÖDENDİ</option>
                                </select>
                            </div>
                            <div id="bakim-kredi-karti-container" class="hidden">
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Kredi Kartı</label>
                                <select id="bakim-kredi-karti" class="w-full bg-orange-500/10 border border-orange-500/30 rounded-xl px-4 py-3 text-orange-400 focus:outline-none focus:border-orange-500 transition-all font-medium"></select>
                            </div>
                            <div id="bakim-cari-hesap-container" class="hidden">
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Cari Hesap Seç</label>
                                <select id="bakim-odeme-cari" class="w-full bg-blue-500/10 border border-blue-500/30 rounded-xl px-4 py-3 text-blue-400 focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            </div>
                        </div>
                        </section>
                    </div>
                `;
        setTimeout(async () => {
            await loadSelectOptions('bakim-arac', 'araclar', 'id', 'plaka');
            if(window.prepareMaintenanceTrackingForm)window.prepareMaintenanceTrackingForm().catch(e=>window.Toast?.error(e.message));
            loadSelectOptions('bakim-cari', 'cariler', 'id', 'unvan', 'tur', ['Tedarikçi', 'Tamirci', 'Servis', 'Tedarikçi/Tamirci']);
            loadSelectOptions('bakim-kredi-karti', 'kredi_kartlari', 'id', 'kart_adi');
            loadSelectOptions('bakim-odeme-cari', 'cariler', 'id', 'unvan');
            
            if (id) {
                setTimeout(() => {
                    const sel = document.getElementById('bakim-cari');
                    if (sel) sel.value = id;
                }, 100);
            }
        }, 50);
    } else if (title === 'Araç Bakım Geçmişi') {
        content = `
            <p class="text-sm text-gray-400 mb-6">Araca ait geçmiş bakım, onarım ve yedek parça kayıtları aşağıda listelenmektedir.</p>
            <div id="arac-bakim-gecmisi-container" class="space-y-4 max-h-[60vh] overflow-y-auto pr-2 custom-scrollbar">
                <div class="flex justify-center py-10 opacity-50">
                    <i data-lucide="loader-2" class="w-8 h-8 animate-spin"></i>
                </div>
            </div>
        `;
        setTimeout(async () => {
            const container = document.getElementById('arac-bakim-gecmisi-container');
            if (!container) return;
            try {
                const { data, error } = await window.supabaseClient
                    .from('arac_bakimlari')
                    .select('*, cariler(unvan)')
                    .eq('arac_id', id)
                    .order('islem_tarihi', { ascending: false });

                if (error) throw error;

                if (!data || data.length === 0) {
                    container.innerHTML = `
                        <div class="flex flex-col items-center justify-center py-10 opacity-40">
                            <i data-lucide="history" class="w-12 h-12 mb-4"></i>
                            <span class="text-sm font-bold uppercase tracking-widest text-center">Bakım Kaydı Bulunamadı</span>
                        </div>
                    `;
                    if (window.lucide) window.lucide.createIcons();
                    return;
                }

                container.innerHTML = data.map(b => {
                    const cariIsim = b.cariler?.unvan ? `<span class="text-[10px] text-gray-500 uppercase tracking-widest"><i data-lucide="building" class="w-3 h-3 inline-block mr-1"></i>${b.cariler.unvan}</span>` : '';
                    const tutarHtml = b.toplam_tutar > 0 ? `<span class="text-sm font-black text-orange-400">${b.toplam_tutar.toLocaleString('tr-TR', {style:'currency', currency:'TRY'})}</span>` : '';
                    
                    let icon = 'wrench';
                    let iconColor = 'text-blue-400';
                    let bgColor = 'bg-blue-500/10';
                    
                    if (b.islem_turu === 'Yağ Bakımı') {
                        icon = 'droplet';
                        iconColor = 'text-orange-400';
                        bgColor = 'bg-orange-500/10';
                    } else if (b.islem_turu === 'Yedek Parça') {
                        icon = 'settings';
                        iconColor = 'text-purple-400';
                        bgColor = 'bg-purple-500/10';
                    } else if (b.islem_turu === 'Hasar Onarım') {
                        icon = 'alert-triangle';
                        iconColor = 'text-red-400';
                        bgColor = 'bg-red-500/10';
                    }

                    return `
                        <div class="p-4 bg-white/5 border border-white/10 rounded-xl hover:bg-white/10 transition-all flex gap-4 items-start">
                            <div class="p-3 ${bgColor} ${iconColor} rounded-lg flex-shrink-0">
                                <i data-lucide="${icon}" class="w-5 h-5"></i>
                            </div>
                            <div class="flex-1 min-w-0">
                                <div class="flex justify-between items-start mb-1">
                                    <h4 class="text-sm font-bold text-white truncate">${b.islem_turu}</h4>
                                    <span class="text-[10px] font-bold text-gray-400 bg-black/30 px-2 py-1 rounded border border-white/5">${new Date(b.islem_tarihi).toLocaleDateString('tr-TR')}</span>
                                </div>
                                <p class="text-xs text-gray-300 mb-2 leading-relaxed">${b.aciklama || 'Açıklama yok'}</p>
                                <div class="flex justify-between items-center mt-2 pt-2 border-t border-white/5">
                                    ${cariIsim}
                                    ${tutarHtml}
                                </div>
                            </div>
                        </div>
                    `;
                }).join('');
                if (window.lucide) window.lucide.createIcons();

            } catch (err) {
                container.innerHTML = `<div class="p-4 bg-red-500/10 text-red-500 text-sm rounded-xl">Hata: ${err.message}</div>`;
            }
        }, 50);
    } else if (title === 'Yeni Poliçe Kaydı') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Trafik sigortası, kasko ve diğer poliçe girişlerini yaparak risk yönetimi sağlayın.</p>
                    <div class="space-y-6">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Araç Seçin</label>
                                <select id="police-arac" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Acente (Cari)</label>
                                <select id="police-cari" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Başlangıç</label>
                                <input type="date" id="police-baslangic" value="${new Date().toISOString().split('T')[0]}" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Bitiş</label>
                                <input type="date" id="police-bitis" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Poliçe Türü</label>
                                <select id="police-tur" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="Trafik">Trafik Sigortası</option>
                                    <option value="Kasko">Kasko</option>
                                    <option value="Koltuk">Koltuk Ferdi Kaza</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Taksit</label>
                                <input type="number" id="police-taksit" value="1" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Toplam Tutar (₺)</label>
                                <input type="number" step="0.01" id="police-tutar" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Belge Yükle</label>
                                <input type="file" id="police-dosya" accept=".pdf,.jpg,.jpeg,.png" class="w-full text-sm text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:font-bold file:bg-orange-500/20 file:text-orange-400 hover:file:bg-orange-500/30 transition-all cursor-pointer">
                            </div>
                        </div>

                        <div class="grid grid-cols-2 gap-4 p-4 rounded-xl bg-gray-500/5 border border-gray-500/10">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ödeme Türü</label>
                                <select id="police-odeme-turu" onchange="if(window.handleOdemeTuruChange) window.handleOdemeTuruChange(this.value, 'police')" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="VADELİ (Cariye Yaz)">VADELİ (Cariye Yaz)</option>
                                    <option value="KREDİ KARTI">KREDİ KARTI İLE ÖDENDİ</option>
                                    <option value="CARİ HESABI">CARİ HESABINDAN ÖDENDİ</option>
                                    <option value="NAKİT / HAVALE">NAKİT / HAVALE İLE ÖDENDİ</option>
                                </select>
                            </div>
                            <div id="police-kredi-karti-container" class="hidden">
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Kredi Kartı</label>
                                <select id="police-kredi-karti" class="w-full bg-orange-500/10 border border-orange-500/30 rounded-xl px-4 py-3 text-orange-400 focus:outline-none focus:border-orange-500 transition-all font-medium"></select>
                            </div>
                            <div id="police-cari-hesap-container" class="hidden">
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Cari Hesap Seç</label>
                                <select id="police-odeme-cari" class="w-full bg-blue-500/10 border border-blue-500/30 rounded-xl px-4 py-3 text-blue-400 focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                            </div>
                        </div>
                    </div>
                `;
        setTimeout(() => {
            loadSelectOptions('police-arac', 'araclar', 'id', 'plaka');
            loadSelectOptions('police-cari', 'cariler', 'id', 'unvan', 'tur', ['Sigorta Acentesi', 'Acente', 'Sigorta']);
            loadSelectOptions('police-kredi-karti', 'kredi_kartlari', 'id', 'kart_adi');
            loadSelectOptions('police-odeme-cari', 'cariler', 'id', 'unvan');
            
            // Eğer bir ID (Araç ID) ile açılmışsa, o aracı seç
            if (id) {
                setTimeout(() => {
                    const sel = document.getElementById('police-arac');
                    if (sel) sel.value = id;
                }, 100);
            }
        }, 50);
    } else if (title === 'Toplu Poliçe Kaydı') {
        content = `
            <p class="text-sm text-gray-400 mb-4">Birden fazla araç için aynı anda farklı poliçe bilgileri girin. Her araç için ayrı acente, tür ve fiyat belirleyebilirsiniz.</p>
            
            <!-- Adım 1: Araç Seçimi -->
            <div class="mb-4">
                <div class="flex items-center justify-between mb-2">
                    <span class="text-xs font-bold text-gray-400 uppercase tracking-widest">1. Araçları Seçin</span>
                    <div class="flex gap-2">
                        <input type="text" id="toplu-police-arac-search" placeholder="Plaka ara..." oninput="window.filterTopluPoliceAraclar(this.value)"
                            class="bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500 w-32">
                        <button type="button" onclick="window.selectAllTopluAraclar(true)" class="px-3 py-1 text-[10px] font-bold rounded-lg bg-white/10 hover:bg-white/20 text-gray-300 transition-all">Tümünü Seç</button>
                        <button type="button" onclick="window.selectAllTopluAraclar(false)" class="px-3 py-1 text-[10px] font-bold rounded-lg bg-white/10 hover:bg-white/20 text-gray-300 transition-all">Temizle</button>
                    </div>
                </div>
                <div id="toplu-police-arac-list" class="grid grid-cols-4 gap-2 p-3 bg-white/5 rounded-xl border border-white/10 max-h-32 overflow-y-auto">
                    <div class="text-xs text-gray-500 col-span-4 text-center py-2">Yükleniyor...</div>
                </div>
            </div>

            <!-- Adım 2: Ortak Değerleri Uygula -->
            <div class="mb-4 p-3 bg-purple-500/5 border border-purple-500/20 rounded-xl">
                <div class="flex items-center gap-2 mb-3">
                    <i data-lucide="copy" class="w-4 h-4 text-purple-400"></i>
                    <span class="text-xs font-bold text-purple-300 uppercase tracking-widest">Seçililere Toplu Uygula (İsteğe Bağlı)</span>
                </div>
                <div class="grid grid-cols-3 gap-3 mb-3">
                    <div>
                        <label class="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-1">Tür (Hepsine)</label>
                        <select id="toplu-police-tur-common" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-xs focus:outline-none focus:border-purple-500">
                            <option value="">— Seçin —</option>
                            <option value="Trafik Sigortası">Trafik Sigortası</option>
                            <option value="Kasko">Kasko</option>
                            <option value="Koltuk Sigortası">Koltuk Ferdi Kaza</option>
                        </select>
                    </div>
                    <div>
                        <label class="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-1">Başlangıç (Hepsine)</label>
                        <input type="date" id="toplu-police-baslangic-common" value="${new Date().toISOString().split('T')[0]}"
                            class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-xs focus:outline-none focus:border-purple-500">
                    </div>
                    <div>
                        <label class="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-1">Bitiş (Hepsine)</label>
                        <input type="date" id="toplu-police-bitis-common"
                            class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-xs focus:outline-none focus:border-purple-500">
                    </div>
                </div>
                <button type="button" onclick="window.applyTopluPoliceCommon()" 
                    class="w-full py-2 bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/30 text-purple-300 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2">
                    <i data-lucide="check-check" class="w-3.5 h-3.5"></i> Seçili Araçların Satırlarına Uygula
                </button>
            </div>

            <!-- Adım 3: Araç Başına Detay Tablosu -->
            <div>
                <span class="text-xs font-bold text-gray-400 uppercase tracking-widest block mb-2">2. Her Araç İçin Detayları Girin</span>
                <div id="toplu-police-rows-container" class="space-y-0 rounded-xl overflow-hidden border border-white/10">
                    <div class="text-xs text-gray-500 text-center py-4 bg-white/5">Yukarıdan araç seçin...</div>
                </div>
            </div>
        `;
        setTimeout(async () => {
            if (window.lucide) window.lucide.createIcons();
            // Araçları yükle
            try {
                const { data: araclar } = await window.supabaseClient.from('araclar').select('id, plaka').order('plaka');
                window._topluPoliceAraclar = araclar || [];
                window._topluPoliceCariList = [];
                window._topluPoliceSelectedAracIds = new Set();

                // Cari listesini de yükle (acente seçimi için)
                const { data: carilerList } = await window.supabaseClient.from('cariler').select('id, unvan').order('unvan');
                window._topluPoliceCariList = carilerList || [];

                window.renderTopluPoliceAracList(araclar || []);
            } catch(e) { console.error(e); }
        }, 50);
    } else if (title === 'Poliçe Düzenle') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Poliçenizdeki bilgileri güncelleyin ve ödeme yaptığınız kredi kartını/notu belirtin.</p>
                    <div class="space-y-6">
                        <input type="hidden" id="edit-police-id" value="">
                        
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Başlangıç</label>
                                <input type="date" id="edit-police-baslangic" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Bitiş</label>
                                <input type="date" id="edit-police-bitis" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Toplam Tutar (₺)</label>
                                <input type="number" step="0.01" id="edit-police-tutar" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Taksit</label>
                                <input type="number" id="edit-police-taksit" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Hangi Kartla Kesildi? / Not</label>
                                <input type="text" id="edit-police-aciklama" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Örn: Garanti Bonus kartımla 6 taksit çektim.">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Kayıtlı Kredi Kartı (Varsa)</label>
                                <select id="edit-police-kredi-karti" class="w-full bg-orange-500/10 border border-orange-500/30 rounded-xl px-4 py-3 text-orange-400 focus:outline-none focus:border-orange-500 transition-all font-medium"></select>
                            </div>
                        </div>
                    </div>
                `;
        setTimeout(() => {
            loadSelectOptions('edit-police-kredi-karti', 'kredi_kartlari', 'id', 'kart_adi');
        }, 50);
    } else if (title === 'Yeni Fatura Kaydı') {
        content = `
                    <p class="text-sm text-gray-500 mb-6">Cari hesaba ait genel bir fatura veya belge kaydedin.</p>
                    <input type="hidden" id="fatura-cari-id" value="">
                    <div class="space-y-4">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Fatura Tarihi</label>
                                <input type="date" id="fatura-tarih" value="${new Date().toISOString().split('T')[0]}" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors">
                            </div>
                            <div>
                                <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Fatura No</label>
                                <input type="text" id="fatura-no" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors">
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Fatura Türü</label>
                            <select id="fatura-tur" onchange="if(window.handleFaturaTurChange) window.handleFaturaTurChange(this.value)" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors">
                                <option value="Genel Gider">Genel Gider (Ofis vb.)</option>
                                <option value="Bakım / Servis Gideri">Bakım / Servis Gideri</option>
                                <option value="Yakıt">Yakıt (Araç Bazlı)</option>
                                <option value="OGS/HGS">OGS/HGS Geçişi</option>
                                <option value="Sigorta/Kasko">Sigorta/Kasko Ödemesi</option>
                            </select>
                        </div>
                        
                        <!-- DİNAMİK ALANLAR (Litre, İhlal vb.) -->
                        <div id="fatura-dinamik-alanlar" class="hidden bg-black/10 p-4 rounded border border-gray-200 space-y-4">
                        </div>

                        <div>
                            <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Açıklama</label>
                            <input type="text" id="fatura-aciklama" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors" placeholder="Örn: Kırtasiye Gideri, Ofis Kirası vb.">
                        </div>
                        <div>
                            <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Toplam Tutar (₺)</label>
                            <input type="number" step="0.01" id="fatura-tutar" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors">
                        </div>
                        <div>
                            <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Dosya/Fatura Linki (Opsiyonel)</label>
                            <input type="text" id="fatura-dosya" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors" placeholder="https://Link.com/fatura.pdf">
                        </div>
                    </div>
                `;
    } else if (title === 'Yeni Ödeme Kaydı') {
        content = `
                    <p class="text-sm text-gray-400 mb-8">Tedarikçiye yapılan ödemeyi (çek, nakit, havale) kaydederek bakiyesini güncelleyin.</p>
                    <div class="space-y-6">
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ödeme Yapılan Cari</label>
                            <select id="odeme-cari" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ödeme Tarihi</label>
                                <input type="date" id="odeme-tarih" value="${new Date().toISOString().split('T')[0]}" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ödeme Türü</label>
                                <select id="odeme-tur" onchange="if(window.handleOdemeTurChange) window.handleOdemeTurChange(this.value)" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="Banka/Havale">Banka / Havale</option>
                                    <option value="Nakit">Nakit</option>
                                    <option value="Çek/Senet">Çek / Senet</option>
                                    <option value="Kredi Kartı">Kredi Kartı</option>
                                </select>
                            </div>
                        </div>
                        
                        <!-- DİNAMİK ALANLAR (Çek No, Dekont No vb.) -->
                        <div id="odeme-dinamik-alanlar" class="hidden bg-black/20 p-4 rounded-xl border border-white/5 space-y-4">
                        </div>

                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Tutar (₺)</label>
                            <input type="number" step="0.01" id="odeme-tutar" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Açıklama</label>
                            <input type="text" id="odeme-aciklama" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Örn: X Ayı Taksit Ödemesi">
                        </div>
                    </div>
                `;
        setTimeout(() => loadSelectOptions('odeme-cari', 'cariler', 'id', 'unvan'), 50);
    } else if (title === 'Yeni Teklif Ekle') {
        content = `
                    <p class="text-sm text-gray-400 mb-6">Sigorta şirketlerinden aldığınız teklifleri tüm poliçe detaylarıyla karşılaştırmak için kaydedin.</p>
                    <div class="space-y-6 max-h-[70vh] overflow-y-auto pr-2 custom-scrollbar">
                        
                        <!-- 1. TEMEL BİLGİLER -->
                        <div class="bg-white/5 border border-white/10 rounded-xl p-5">
                            <h3 class="text-xs font-bold text-orange-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                <i data-lucide="file-text" class="w-4 h-4"></i> Genel Bilgiler
                            </h3>
                            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                                <div>
                                    <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Poliçe Türü *</label>
                                    <div class="flex gap-4">
                                        <label class="flex items-center gap-2 cursor-pointer">
                                            <input type="radio" name="teklif_turu" value="Trafik" class="w-4 h-4 text-orange-500 bg-black/30 border-white/20 focus:ring-orange-500" checked>
                                            <span class="text-sm font-semibold text-white">Trafik Sigortası</span>
                                        </label>
                                        <label class="flex items-center gap-2 cursor-pointer">
                                            <input type="radio" name="teklif_turu" value="Kasko" class="w-4 h-4 text-orange-500 bg-black/30 border-white/20 focus:ring-orange-500">
                                            <span class="text-sm font-semibold text-white">Kasko</span>
                                        </label>
                                    </div>
                                </div>
                                <div>
                                    <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Araç Seçimi *</label>
                                    <select id="teklif-arac" class="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium"></select>
                                </div>
                            </div>
                            
                            <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div>
                                    <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Sigorta Firması (Cari) *</label>
                                    <select id="teklif-firma" class="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium"></select>
                                </div>
                                <div>
                                    <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Başlangıç Tarihi</label>
                                    <input type="date" id="teklif-baslangic" value="${new Date().toISOString().split('T')[0]}" class="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium">
                                </div>
                                <div>
                                    <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Bitiş Tarihi</label>
                                    <input type="date" id="teklif-bitis" class="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium">
                                </div>
                            </div>
                        </div>

                        <!-- 2. FİNANS VE TAKSİT -->
                        <div class="bg-white/5 border border-white/10 rounded-xl p-5">
                            <h3 class="text-xs font-bold text-blue-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                <i data-lucide="credit-card" class="w-4 h-4"></i> Ödeme Planı
                            </h3>
                            <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div>
                                    <label class="block text-xs font-bold text-orange-400 uppercase tracking-widest mb-2">Toplam Poliçe Tutarı (₺) *</label>
                                    <input type="number" step="0.01" id="teklif-tutar" class="w-full bg-black/30 border border-orange-500/30 rounded-xl px-4 py-3 text-orange-400 font-bold focus:outline-none focus:border-orange-500 transition-all" placeholder="0.00">
                                </div>
                                <div>
                                    <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Taksit Sayısı</label>
                                    <select id="teklif-taksit-sayisi" class="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                        <option value="1">Peşin (Tek Çekim)</option>
                                        <option value="2">2 Taksit</option>
                                        <option value="3">3 Taksit</option>
                                        <option value="4">4 Taksit</option>
                                        <option value="5">5 Taksit</option>
                                        <option value="6">6 Taksit</option>
                                        <option value="9">9 Taksit</option>
                                        <option value="12">12 Taksit</option>
                                    </select>
                                </div>
                                <div>
                                    <label class="block text-xs font-bold text-blue-400 uppercase tracking-widest mb-2">Aylık Taksit (₺)</label>
                                    <input type="number" step="0.01" id="teklif-taksit-tutar" class="w-full bg-black/30 border border-blue-500/30 rounded-xl px-4 py-3 text-blue-400 font-bold focus:outline-none focus:border-blue-500 transition-all" placeholder="0.00">
                                </div>
                            </div>
                        </div>

                        <!-- 3. KAPSAM VE TEMİNATLAR -->
                        <div class="bg-white/5 border border-white/10 rounded-xl p-5">
                            <h3 class="text-xs font-bold text-indigo-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                <i data-lucide="shield-check" class="w-4 h-4"></i> Poliçe Ekstra Teminatları
                            </h3>
                            
                            <div class="space-y-3">
                                <!-- İMM -->
                                <div class="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 p-4 bg-black/20 rounded-xl border border-white/5 hover:border-white/10 transition-colors">
                                    <label class="flex items-center gap-3 cursor-pointer w-full md:w-auto">
                                        <input type="checkbox" id="teklif-imm" class="w-5 h-5 rounded border-white/20 bg-black/20 text-indigo-500 focus:ring-indigo-500 focus:ring-offset-gray-900">
                                        <div class="flex flex-col">
                                            <span class="text-sm font-bold text-gray-200">İhtiyari Mali Mesuliyet (İMM)</span>
                                            <span class="text-[10px] text-gray-500">Karşı tarafa verilecek zararlar</span>
                                        </div>
                                    </label>
                                    <div class="flex items-center gap-2 bg-black/30 px-3 py-2 rounded-lg border border-white/5 w-full md:w-auto">
                                        <span class="text-[10px] text-gray-500 uppercase font-bold">Limit:</span>
                                        <select id="teklif-imm-limit" class="bg-transparent text-xs text-gray-300 font-semibold focus:outline-none w-full min-w-[120px]">
                                            <option value="1.000.000">1 Milyon ₺</option>
                                            <option value="3.000.000" selected>3 Milyon ₺</option>
                                            <option value="5.000.000">5 Milyon ₺</option>
                                            <option value="Limitsiz">Limitsiz</option>
                                        </select>
                                    </div>
                                </div>
                                
                                <!-- İkame Araç -->
                                <div class="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 p-4 bg-black/20 rounded-xl border border-white/5 hover:border-white/10 transition-colors">
                                    <label class="flex items-center gap-3 cursor-pointer w-full md:w-auto">
                                        <input type="checkbox" id="teklif-ikame" class="w-5 h-5 rounded border-white/20 bg-black/20 text-indigo-500 focus:ring-indigo-500 focus:ring-offset-gray-900">
                                        <span class="text-sm font-bold text-gray-200">İkame Araç Hizmeti</span>
                                    </label>
                                    <div class="flex items-center gap-2 bg-black/30 px-3 py-2 rounded-lg border border-white/5 w-full md:w-auto">
                                        <span class="text-[10px] text-gray-500 uppercase font-bold">Süre:</span>
                                        <select id="teklif-ikame-sure" class="bg-transparent text-xs text-gray-300 font-semibold focus:outline-none w-full min-w-[120px]">
                                            <option value="7 Gün">7 Gün</option>
                                            <option value="15 Gün" selected>15 Gün</option>
                                            <option value="30 Gün">30 Gün</option>
                                            <option value="Sınırsız">Sınırsız</option>
                                        </select>
                                    </div>
                                </div>

                                <!-- Orijinal Cam Row -->
                                <div class="flex items-center justify-between p-4 bg-black/20 rounded-xl border border-white/5 hover:border-white/10 transition-colors">
                                    <label class="flex items-center gap-3 cursor-pointer w-full">
                                        <input type="checkbox" id="teklif-cam" class="w-5 h-5 rounded border-white/20 bg-black/20 text-indigo-500 focus:ring-indigo-500 focus:ring-offset-gray-900">
                                        <div class="flex flex-col">
                                            <span class="text-sm font-bold text-gray-200">Orijinal Cam (Muafiyetsiz)</span>
                                            <span class="text-[10px] text-gray-500">Logolu kırılmaz parça değişimi</span>
                                        </div>
                                    </label>
                                </div>
                                
                                <!-- Yol Yardım -->
                                <div class="flex items-center justify-between p-4 bg-black/20 rounded-xl border border-white/5 hover:border-white/10 transition-colors">
                                    <label class="flex items-center gap-3 cursor-pointer w-full">
                                        <input type="checkbox" id="teklif-yolyardim" class="w-5 h-5 rounded border-white/20 bg-black/20 text-indigo-500 focus:ring-indigo-500 focus:ring-offset-gray-900">
                                        <span class="text-sm font-bold text-gray-200">Genişletilmiş Yol Yardım Paketi</span>
                                    </label>
                                </div>
                            </div>
                        </div>
                    </div>
                `;
        setTimeout(async () => {
            loadSelectOptions('teklif-arac', 'araclar', 'id', 'plaka');
            // Sigortacı carilerini yükle
            const firmaSelect = document.getElementById('teklif-firma');
            if (firmaSelect && window.supabaseClient && window.supabaseUrl !== 'YOUR_SUPABASE_URL') {
                const { data: cariler } = await window.supabaseClient
                    .from('cariler')
                    .select('id, unvan, tur')
                    .order('unvan');
                firmaSelect.innerHTML = '<option value="">— Sigorta Firması Seç —</option>';
                const sigortacilar = (cariler || []).filter(c => {
                    const isTurSigorta = c.tur && c.tur.toLowerCase().includes('sigorta');
                    const isAdSigorta = c.unvan && c.unvan.toLowerCase().includes('sigorta');
                    return isTurSigorta || isAdSigorta;
                });
                sigortacilar.forEach(c => {
                    const opt = document.createElement('option');
                    opt.value = c.id;
                    opt.textContent = c.unvan;
                    firmaSelect.appendChild(opt);
                });
            }
        }, 50);
    } else if (title === 'Yeni Maaş Kaydı') {
        const now = new Date();
        const donem = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        content = `
                    <p class="text-sm text-gray-400 mb-6">Şoför aylık maaş ödemesini kaydedin. Elden tutar banka kesintileri çıkarıldıktan sonra hesaplanır.</p>
                    <div class="space-y-5">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Şoför</label>
                                <select id="maas-sofor" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium"></select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Araç (Plaka)</label>
                                <select id="maas-arac" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium"></select>
                            </div>
                        </div>
                        <div class="grid grid-cols-3 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Dönem</label>
                                <input type="month" id="maas-donem" value="${donem}" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Çalışma Günü</label>
                                <input type="number" id="maas-gun" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium" placeholder="0" min="0" max="31">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Net Maaş (₺)</label>
                                <input type="number" step="0.01" id="maas-net" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium text-blue-400 font-bold" placeholder="0.00">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-orange-400 uppercase tracking-widest mb-2">Avans (₺)</label>
                                <input type="number" step="0.01" id="maas-avans" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium" placeholder="0.00">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-red-400 uppercase tracking-widest mb-2">Ceza (₺)</label>
                                <input type="number" step="0.01" id="maas-ceza" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium" placeholder="0.00">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-purple-400 uppercase tracking-widest mb-2">Haciz (₺)</label>
                                <input type="number" step="0.01" id="maas-haciz" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium" placeholder="0.00">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">M.K Banka (₺)</label>
                                <input type="number" step="0.01" id="maas-mk-banka" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium" placeholder="0.00">
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-indigo-400 uppercase tracking-widest mb-2">İDEOL Banka (₺)</label>
                            <input type="number" step="0.01" id="maas-ideol-banka" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium" placeholder="0.00">
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Açıklama</label>
                            <input type="text" id="maas-aciklama" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition-all font-medium" placeholder="Opsiyonel açıklama...">
                        </div>
                    </div>
                `;
        setTimeout(() => {
            loadSelectOptions('maas-sofor', 'soforler', 'id', 'ad_soyad');
            loadSelectOptions('maas-arac', 'araclar', 'id', 'plaka');
        }, 50);
    } else if (title === 'Cari Güncelle') {
        content = `
                    <div class="space-y-6">
                        <input type="hidden" id="edit-cari-id" value="">
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Unvan / Firma Adı</label>
                            <input type="text" id="edit-cari-unvan" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Cari Türü</label>
                                <select id="edit-cari-tur" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="Tedarikçi">Tedarikçi</option>
                                    <option value="Tamirci">Tamirci / Servis</option>
                                    <option value="Sigorta Acentesi">Sigorta Acentesi</option>
                                    <option value="Diğer">Diğer</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">İletişim No</label>
                                <input type="text" id="edit-cari-telefon" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                    </div>
                `;
    } else if (title === 'Müşteri Güncelle') {
        content = `
                    <div class="space-y-6">
                        <input type="hidden" id="edit-musteri-id" value="">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Müşteri/Firma Adı</label>
                                <input type="text" id="edit-musteri-ad" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Vergi No / TC</label>
                                <input type="text" id="edit-musteri-vergi" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Yetkili Kişi</label>
                                <input type="text" id="edit-musteri-yetkili" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Telefon</label>
                                <input type="text" id="edit-musteri-tel" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Adres</label>
                            <textarea id="edit-musteri-adres" rows="2" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></textarea>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Vade (Gün)</label>
                                <input type="number" id="edit-musteri-vade" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                             <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Logo/Evrak URL</label>
                                <input type="text" id="edit-musteri-logo" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                        </div>
                    </div>
                `;
    } else if (title === 'Araç Güncelle') {
        content = `
                    <div class="space-y-6">
                        <input type="hidden" id="edit-arac-id" value="">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Plaka</label>
                                <input type="text" id="edit-arac-plaka" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium uppercase">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Çalıştığı Şirket</label>
                                <select id="edit-arac-sirket" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium appearance-none">
                                    <option value="Belirtilmemiş">Belirtilmemiş</option>
                                    <option value="IDEOL">${window.CompanyBranding.companyDisplayName('IDEOL')}</option>
                                    <option value="DİKKAN">DİKKAN</option>
                                    <option value="M.K.">M.K.</option>
                                </select>
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Marka & Model</label>
                                <input type="text" id="edit-arac-marka" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Firma / Araç Sahibi</label>
                                <input type="text" id="edit-arac-firma" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Taşeron / Bireysel İsim">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Mülkiyet Durumu</label>
                                <select id="edit-arac-mulkiyet" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium appearance-none">
                                    <option value="ATAMA_BEKLIYOR">Atama bekliyor (seçilmedi)</option>
                                    <option value="ÖZMAL">ÖZMAL</option>
                                    <option value="TAŞERON">TAŞERON</option>
                                    <option value="KİRALIK">KİRALIK</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Araç Sınıfı</label>
                                <select id="edit-arac-sinifi" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium appearance-none">
                                    <option value="">Sınıflandırılmamış</option>
                                    <option value="TAKSİ">Taksi</option>
                                    <option value="16+1">16+1 Minibüs</option>
                                    <option value="27+1">27+1 Midibüs</option>
                                    <option value="46+1">46+1 Otobüs</option>
                                    <option value="DİĞER">Diğer</option>
                                </select>
                            </div>
                        </div>
                        <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Belge Türü</label>
                                <select id="edit-arac-belge" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium appearance-none">
                                    <option value="Yok">Yok</option>
                                    <option value="D2">D2 Belgesi</option>
                                    <option value="D4S">D4S Belgesi</option>
                                    <option value="U-ETDS">U-ETDS Sistemi</option>
                                    <option value="Diğer">Diğer</option>
                                </select>
                        </div>
                    </div>
                `;
    } else if (title === 'Yeni Kredi Kartı') {
        content = `
                    <p class="text-sm text-gray-400 mb-6">Şirket kredi kartını hesap takibi için sisteme kaydediniz. Kart için otomatik Cari hesap oluşturulacaktır.</p>
                    <div class="space-y-6">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Kart Adı / Banka</label>
                                <input type="text" id="kredi-kart-adi" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Örn: Garanti Bonus">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Kart Sahibi / Şirket</label>
                                <input type="text" id="kredi-kart-sahibi" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Örn: Şirket Kartı">
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Kart Numarası (Son 4 Hane vs)</label>
                                <input type="text" id="kredi-kart-no" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Örn: **** 1234">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Kart Limiti (₺)</label>
                                <input type="number" step="0.01" id="kredi-kart-limit" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="0.00">
                            </div>
                        </div>
                    </div>
                `;
    } else if (title === 'Kart Borcu Öde') {
        const kartName = extra || 'Kredi Kartı';
        content = `
                    <p class="text-sm text-gray-400 mb-6"><span class="text-orange-500 font-bold">${kartName}</span> için bankaya yapılan ödemeyi kaydedin.</p>
                    <div class="space-y-6">
                        <input type="hidden" id="kart-odeme-id" value="${id}">
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ödeme Tarihi</label>
                                <input type="date" id="kart-odeme-tarih" value="${new Date().toISOString().split('T')[0]}" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ödenen Tutar (₺)</label>
                                <input type="number" step="0.01" id="kart-odeme-tutar" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium font-bold" placeholder="0.00">
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Açıklama</label>
                            <input type="text" id="kart-odeme-aciklama" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Örn: Ocak Ayı Ekstre Ödemesi">
                        </div>
                    </div>
                `;
    } else if (title === 'Yeni Kart İşlemi') {
        content = `
                    <p class="text-sm text-gray-400 mb-6">Kredi kartınızla yaptığınız harcama ve taksit planını kaydediniz.</p>
                    <div class="space-y-6">
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">İşlem Yapılan Kart</label>
                            <select id="kredi-kart-secim" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium"></select>
                        </div>
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">İşlem Tarihi</label>
                                <input type="date" id="kart-islem-tarih" value="${new Date().toISOString().split('T')[0]}" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Taksit Sayısı</label>
                                <select id="kart-islem-taksit" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium">
                                    <option value="1">Tek Çekim</option>
                                    <option value="2">2 Taksit</option>
                                    <option value="3">3 Taksit</option>
                                    <option value="4">4 Taksit</option>
                                    <option value="5">5 Taksit</option>
                                    <option value="6">6 Taksit</option>
                                    <option value="9">9 Taksit</option>
                                    <option value="12">12 Taksit</option>
                                </select>
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Açıklama / Kurum</label>
                            <input type="text" id="kart-islem-aciklama" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium" placeholder="Örn: Araç Kaskosu">
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Toplam Harcama (₺)</label>
                            <input type="number" step="0.01" id="kart-islem-tutar" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-all font-medium text-orange-400 font-bold" placeholder="0.00">
                        </div>
                    </div>
                `;
        setTimeout(() => loadSelectOptions('kredi-kart-secim', 'kredi_kartlari', 'id', 'kart_adi'), 50);
    } else if (title === 'Yeni İş Emri') {
        if (typeof window.getIsEmriFormHTML === 'function') {
            window.getIsEmriFormHTML().then(html => {
                dynamicBody.innerHTML = html;
                modal.classList.remove('hidden');
                if (window.lucide) window.lucide.createIcons();
            });
            return;
        } else {
            content = '<p class="text-red-500 text-sm">İş emirleri modülü yüklenemedi.</p>';
        }
    } else if (title === 'Yeni Araç Çıkış Formu') {
        if (typeof window.getChecklistFormHTML === 'function') {
            window.getChecklistFormHTML().then(html => {
                dynamicBody.innerHTML = html;
                modal.classList.remove('hidden');
            });
            return;
        } else {
            content = '<p class="text-red-500 text-sm">Checklist modülü yüklenemedi.</p>';
        }
    }

    dynamicBody.innerHTML = content;
    simplifyEntryForm(title, dynamicBody);
    modal.classList.remove('hidden');

    // Pre-fill fields if ID or EXTRA provided
    if (title === 'Yeni Puantaj Gir' && id) {
        setTimeout(() => {
            const selectSofor = document.getElementById('puantaj-sofor');
            const inputTarih = document.getElementById('puantaj-tarih');
            if (selectSofor) selectSofor.value = id;
            if (inputTarih && extra) inputTarih.value = extra;
        }, 100);
    }

    if (title === 'Yeni Teklif Ekle') {
        setTimeout(async () => {
            const sel = document.getElementById('teklif-arac');
            if (!sel || window.supabaseUrl === 'YOUR_SUPABASE_URL') return;
            const { data } = await window.supabaseClient.from('araclar').select('id, plaka').order('plaka');
            sel.innerHTML = '<option value="">Araç Seçin...</option>';
            (data || []).forEach(a => {
                const opt = document.createElement('option'); opt.value = a.id; opt.textContent = a.plaka; sel.appendChild(opt);
            });
        }, 100);
    }

    if (id) {
        setTimeout(() => {
            if (title === 'Araç Şoför Ata') {
                document.getElementById('atama-arac-id').value = id;
            } else if (title === 'Araç Evrak Güncelle') {
                document.getElementById('evrak-arac-id').value = id;
                window.supabaseClient.from('araclar').select('*').eq('id', id).single().then(({ data }) => {
                    if (data) {
                        document.getElementById('evrak-vize').value = data.vize_bitis || '';
                        document.getElementById('evrak-vize-url').value = data.vize_dosya_url || '';
                        document.getElementById('evrak-sigorta').value = data.sigorta_bitis || '';
                        document.getElementById('evrak-sigorta-url').value = data.sigorta_dosya_url || '';
                        document.getElementById('evrak-kasko').value = data.kasko_bitis || '';
                        document.getElementById('evrak-kasko-url').value = data.kasko_dosya_url || '';
                        // Koltuk alanları da doldurulmalı; aksi halde kayıtta boş gidip mevcut tarihi siler.
                        const koltukInput = document.getElementById('evrak-koltuk');
                        const koltukUrlInput = document.getElementById('evrak-koltuk-url');
                        if (koltukInput) koltukInput.value = data.koltuk_bitis || '';
                        if (koltukUrlInput) koltukUrlInput.value = data.koltuk_dosya_url || '';
                        if (typeof window._focusEvrakField === 'function') window._focusEvrakField();
                    }
                });
            } else if (title === 'Yeni Fatura Kaydı') {
                document.getElementById('fatura-cari-id').value = id;
            } else if (title === 'Yeni Poliçe Kaydı') {
                // Araç plakasını otomatik seç (dropdown yüklendikten sonra)
                setTimeout(() => {
                    const policeArac = document.getElementById('police-arac');
                    if (policeArac) policeArac.value = id;
                }, 200);
            } else if (title === 'Şoför Güncelle') {
                const sId = id;
                window.supabaseClient.from('soforler').select('*').eq('id', sId).single().then(({ data }) => {
                    if (data) {
                        document.getElementById('edit-sofor-id').value = data.id;
                        document.getElementById('edit-sofor-ad').value = data.ad_soyad;
                        document.getElementById('edit-sofor-tc').value = data.tc_no || '';
                        document.getElementById('edit-sofor-dogum').value = data.dogum_tarihi || '';
                        document.getElementById('edit-sofor-telefon').value = data.telefon || '';
                        document.getElementById('edit-sofor-ehliyet').value = data.ehliyet_sinifi || '';
                        document.getElementById('edit-sofor-src').value = data.src_belgesi || 'Yok';
                        document.getElementById('edit-sofor-belge-url').value = data.belge_url || '';
                        document.getElementById('edit-sofor-aylik-maas').value = data.aylik_maas || 0;
                        document.getElementById('edit-sofor-ucret').value = data.gunluk_ucret || 0;
                        document.getElementById('edit-sofor-sigorta').value = data.sigorta_durumu || 'SGK';
                        document.getElementById('edit-sofor-ise-baslama').value = data.ise_baslama_tarihi || '';
                        const sigortaBaslangicEl = document.getElementById('edit-sofor-sigorta-baslangic');
                        if (sigortaBaslangicEl) sigortaBaslangicEl.value = data.sigorta_baslangic_tarihi || '';
                        document.getElementById('edit-sofor-sirket').value = data.sirket || 'IDEOL';
                    }
                });
            } else if (title === 'Cari Güncelle') {
                window.supabaseClient.from('cariler').select('*').eq('id', id).single().then(({ data }) => {
                    if (data) {
                        document.getElementById('edit-cari-id').value = data.id;
                        document.getElementById('edit-cari-unvan').value = data.unvan || '';
                        document.getElementById('edit-cari-tur').value = data.tur || 'Tedarikçi';
                        document.getElementById('edit-cari-telefon').value = data.telefon || '';
                    }
                });
            } else if (title === 'Müşteri Güncelle') {
                window.supabaseClient.from('musteriler').select('*').eq('id', id).single().then(({ data }) => {
                    if (data) {
                        document.getElementById('edit-musteri-id').value = data.id;
                        document.getElementById('edit-musteri-ad').value = data.ad || '';
                        document.getElementById('edit-musteri-vergi').value = data.vergi_no || '';
                        document.getElementById('edit-musteri-yetkili').value = data.yetkili_kisi || '';
                        document.getElementById('edit-musteri-tel').value = data.telefon || '';
                        document.getElementById('edit-musteri-adres').value = data.adres || '';
                        document.getElementById('edit-musteri-vade').value = data.vade_gun || 30;
                        document.getElementById('edit-musteri-logo').value = data.logo_url || '';
                    }
                });
            } else if (title === 'Poliçe Düzenle') {
                window.supabaseClient.from('arac_policeler').select('*').eq('id', id).single().then(({ data }) => {
                    if (data) {
                        document.getElementById('edit-police-id').value = data.id;
                        document.getElementById('edit-police-baslangic').value = data.baslangic_tarihi || '';
                        document.getElementById('edit-police-bitis').value = data.bitis_tarihi || '';
                        document.getElementById('edit-police-tutar').value = data.toplam_tutar || 0;
                        document.getElementById('edit-police-taksit').value = data.taksit_sayisi || 1;
                        document.getElementById('edit-police-aciklama').value = data.aciklama || '';
                        
                        // Kredi kartı bağlantısı var mı kontrol et
                        window.supabaseClient.from('kredi_karti_islemleri')
                            .select('kart_id')
                            .ilike('aciklama', `%[POLİÇE ID: ${data.id}]%`)
                            .limit(1).single().then(res => {
                                if(res && res.data) {
                                    // Dropdown'un yüklenmesi biraz sürebileceği için setInterval ile kontrol edin
                                    const selectEl = document.getElementById('edit-police-kredi-karti');
                                    let attempts = 0;
                                    const iv = setInterval(() => {
                                        if (selectEl.options.length > 1 || attempts > 20) {
                                            clearInterval(iv);
                                            selectEl.value = res.data.kart_id;
                                        }
                                        attempts++;
                                    }, 100);
                                }
                            });
                    }
                });
            } else if (title === 'Araç Güncelle') {
                window.supabaseClient.from('araclar').select('*').eq('id', id).single().then(({ data }) => {
                    if (data) {
                        document.getElementById('edit-arac-id').value = data.id;
                        document.getElementById('edit-arac-plaka').value = data.plaka || '';
                        document.getElementById('edit-arac-marka').value = data.marka_model || '';
                        // Mülkiyet boşsa ya da listede yoksa mevcut değeri koru (araç listelerden kaybolmasın)
                        const mulkiyetSelect = document.getElementById('edit-arac-mulkiyet');
                        const mulkiyetValue = data.mulkiyet_durumu || 'ATAMA_BEKLIYOR';
                        if (![...mulkiyetSelect.options].some(o => o.value === mulkiyetValue)) mulkiyetSelect.add(new Option(mulkiyetValue, mulkiyetValue));
                        mulkiyetSelect.value = mulkiyetValue;
                        document.getElementById('edit-arac-sirket').value = data.sirket || 'Belirtilmemiş';
                        document.getElementById('edit-arac-sinifi').value = data.arac_sinifi || '';
                        const firmaInput = document.getElementById('edit-arac-firma');
                        if(firmaInput) firmaInput.value = data.firma_adi || '';
                    }
                });
            }
        }, 10);
    }
}
// filterCol: sütun adı, filterVals: string[] — birden fazla değerle in() filtresi uygular
// Tek araç ekleme formunda Özmal / Taşeron seçimi
window.setYeniAracMulkiyet = function (mulkiyet) {
    const input = document.getElementById('arac-mulkiyet');
    if (!input) return;
    input.value = mulkiyet === 'TAŞERON' ? 'TAŞERON' : 'ÖZMAL';
    document.querySelectorAll('[data-yeni-mulkiyet]').forEach(btn => {
        const active = btn.dataset.yeniMulkiyet === input.value;
        btn.classList.toggle('border-blue-500', active);
        btn.classList.toggle('bg-blue-500/10', active);
        btn.classList.toggle('border-white/10', !active);
    });
    document.getElementById('arac-taseron-alani')?.classList.toggle('hidden', input.value !== 'TAŞERON');
};

async function loadSelectOptions(selectId, table, valueField, textField, filterCol = null, filterVals = null) {
    const sel = document.getElementById(selectId);
    if (!sel || window.supabaseUrl === 'YOUR_SUPABASE_URL') return;
    let query = window.supabaseClient.from(table).select('*').order(textField, { ascending: true });
    if (filterCol && filterVals && filterVals.length > 0) {
        query = query.in(filterCol, filterVals);
    }
    const { data, error } = await query;
    if (error) { console.error(error); return; }
    sel.innerHTML = '<option value="">Seçiniz...</option>';
    data.forEach(item => {
        sel.innerHTML += `<option value="${item[valueField]}">${item[textField]}</option>`;
    });
}
window.closeModal = function () {
    modal.classList.add('hidden');
    modal.classList.remove('bf-offer-modal');
    modal.classList.remove('bf-fuel-modal');
    const saveBtn = document.getElementById('modal-save-btn');
    if (saveBtn) saveBtn.style.display = '';
}

window.teklifToplamHesapla = function () {
    const rows = [...document.querySelectorAll('#teklif-kalemler .bf-offer-line')];
    const lines = rows.map(row => ({
        aciklama: row.querySelector('.teklif-kalem-aciklama')?.value || '',
        miktar: row.querySelector('.teklif-kalem-miktar')?.value,
        birim_fiyat: row.querySelector('.teklif-kalem-fiyat')?.value,
        kdv_oran: row.querySelector('.teklif-kalem-kdv')?.value
    }));
    const totals = window.TeklifManagement.calculateTotals(lines);
    rows.forEach((row, index) => {
        const totalEl = row.querySelector('.bf-offer-line-total');
        if (totalEl) totalEl.textContent = window.formatCurrency(totals.lines[index]?.toplam || 0);
    });
    const araEl = document.getElementById('teklif-ara-toplam');
    const kdvEl = document.getElementById('teklif-kdv-toplam');
    const totalEl = document.getElementById('teklif-genel-toplam');
    if (araEl) araEl.textContent = window.formatCurrency(totals.araToplam);
    if (kdvEl) kdvEl.textContent = window.formatCurrency(totals.kdv);
    if (totalEl) totalEl.textContent = window.formatCurrency(totals.genelToplam);
    return totals;
};

window.teklifKalemEkle = function (line = {}) {
    const container = document.getElementById('teklif-kalemler');
    if (!container) return;
    const row = document.createElement('div');
    row.className = 'bf-offer-line';
    row.innerHTML = `
        <input class="teklif-kalem-aciklama" type="text" placeholder="Kalem açıklaması">
        <input class="teklif-kalem-miktar" type="number" min="0" step="0.01" value="${line.miktar ?? 1}">
        <input class="teklif-kalem-fiyat" type="number" min="0" step="0.01" value="${line.birim_fiyat || ''}" placeholder="0,00">
        <select class="teklif-kalem-kdv"><option value="0" ${Number(line.kdv_oran) === 0 ? 'selected' : ''}>%0</option><option value="10" ${Number(line.kdv_oran) === 10 ? 'selected' : ''}>%10</option><option value="20" ${Number(line.kdv_oran ?? 20) === 20 ? 'selected' : ''}>%20</option></select>
        <span class="bf-offer-line-total">₺0,00</span>
        <button type="button" class="bf-offer-line-remove" title="Satırı kaldır" aria-label="Teklif kalemini kaldır"><i data-lucide="x"></i></button>`;
    row.querySelector('.teklif-kalem-aciklama').value = line.aciklama || '';
    row.querySelectorAll('input, select').forEach(input => input.addEventListener('input', window.teklifToplamHesapla));
    row.querySelector('.bf-offer-line-remove').addEventListener('click', () => {
        if (container.children.length === 1) {
            row.querySelectorAll('input').forEach(input => { input.value = input.classList.contains('teklif-kalem-miktar') ? '1' : ''; });
        } else row.remove();
        window.teklifToplamHesapla();
    });
    container.appendChild(row);
    window.teklifToplamHesapla();
    if (window.lucide) window.lucide.createIcons();
};

// Özel Onay Modalı Fonksiyonu
window.showConfirm = function (message, onConfirm, options = {}) {
    const modal = document.getElementById('confirm-modal');
    const msgEl = document.getElementById('confirm-modal-message');
    const confirmBtn = document.getElementById('confirm-modal-ok');
    const cancelBtn = document.getElementById('confirm-modal-cancel');
    const titleEl = document.getElementById('confirm-modal-title');
    const iconEl = document.getElementById('confirm-modal-icon');

    if (!modal || !msgEl || !confirmBtn || !cancelBtn) {
        // Modal yoksa native confirm'e düş
        if (confirm(message)) onConfirm();
        return;
    }

    msgEl.innerText = message;
    if (titleEl) titleEl.textContent = options.title || 'Emin misiniz?';
    confirmBtn.textContent = options.confirmText || 'Evet, Sil';
    const isSuccess = options.tone === 'success';
    confirmBtn.className = `w-full ${isSuccess ? 'bg-green-600 hover:bg-green-700 shadow-green-500/20' : 'bg-red-500 hover:bg-red-600 shadow-red-500/20'} text-white font-bold py-3 rounded-xl shadow-lg transition-all`;
    if (iconEl) iconEl.className = `w-16 h-16 ${isSuccess ? 'bg-green-500/10' : 'bg-red-500/10'} rounded-full flex items-center justify-center mb-6 mx-auto`;
    const iconSymbol = iconEl?.querySelector('svg, i');
    if (iconSymbol) iconSymbol.setAttribute('class', `${isSuccess ? 'text-green-500' : 'text-red-500'} w-8 h-8`);
    modal.classList.remove('hidden');
    modal.classList.add('flex');

    const handleOk = () => {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        confirmBtn.removeEventListener('click', handleOk);
        cancelBtn.removeEventListener('click', handleCancel);
        onConfirm();
    };

    const handleCancel = () => {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        confirmBtn.removeEventListener('click', handleOk);
        cancelBtn.removeEventListener('click', handleCancel);

    };

    confirmBtn.addEventListener('click', handleOk);
    cancelBtn.addEventListener('click', handleCancel);
}
// === DARK MODE ===
function applyTheme(isDark) {
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (isDark) {
        document.documentElement.classList.add('dark');
        if (themeMeta) themeMeta.content = '#0b1014';
        document.getElementById('theme-icon-dark').classList.remove('hidden');
        document.getElementById('theme-icon-light').classList.add('hidden');
    } else {
        document.documentElement.classList.remove('dark');
        if (themeMeta) themeMeta.content = '#f3f4f2';
        document.getElementById('theme-icon-dark').classList.add('hidden');
        document.getElementById('theme-icon-light').classList.remove('hidden');
    }
}

window.toggleDarkMode = function () {
    const isDark = !document.documentElement.classList.contains('dark');
    localStorage.setItem('ideol-theme', isDark ? 'dark' : 'light');
    localStorage.setItem('ideol-theme-v2', isDark ? 'dark' : 'light');
    localStorage.setItem('baris-flow-web-theme-v3', isDark ? 'dark' : 'light');
    applyTheme(isDark);
};

window.addEventListener('DOMContentLoaded', () => {
    // Executive ERP web dili ilk açılışta açıktır; sonraki seçim kullanıcıya aittir.
    const saved = localStorage.getItem('baris-flow-web-theme-v3');
    const prefDark = saved ? saved === 'dark' : false;
    applyTheme(prefDark);

    const searchInput = document.getElementById('top-search');
    if (searchInput) {
        searchInput.addEventListener('input', window.debounce((e) => {
            const term = e.target.value.toLowerCase();
            const activeModule = document.querySelector('.main-module.block');
            if (!activeModule) return;

            const rows = activeModule.querySelectorAll('tbody tr, div[id*="-grid"] > div');
            rows.forEach(row => {
                const text = row.innerText.toLowerCase();
                row.style.display = text.includes(term) ? '' : 'none';
            });
        }, 300));
    }

    const monthInput = document.getElementById('excel-ay-sec');
    if (monthInput) monthInput.value = new Date().toISOString().slice(0, 7);

    // Girişten önce tüm modülleri topluca yüklemek ağ bağlantısını tüketiyordu.
    // Dashboard initApp, diğer modüller kendi navigasyonları üzerinden yüklenir.
});

// DİNAMİK FORM ALANLARI YÖNETİMİ
window.handleOdemeTurChange = function (tur) {
    const container = document.getElementById('odeme-dinamik-alanlar');
    if (!container) return;

    container.innerHTML = '';

    if (tur === 'Çek/Senet') {
        container.innerHTML = `
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Çek/Senet No</label>
                    <input type="text" id="odeme-cek-no" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="12345678">
                </div>
                <div>
                    <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Vade Tarihi</label>
                    <input type="date" id="odeme-vade" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm">
                </div>
            </div>
        `;
        container.classList.remove('hidden');
    } else if (tur === 'Banka/Havale') {
        container.innerHTML = `
            <div>
                <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Dekont / İşlem Referans No</label>
                <input type="text" id="odeme-dekont-no" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="TR123...">
            </div>
        `;
        container.classList.remove('hidden');
    } else if (tur === 'Kredi Kartı') {
        container.innerHTML = `
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Kart Son 4 Hanesi / Slip No</label>
                    <input type="text" id="odeme-kart-no" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="**** 1234">
                </div>
                <div>
                    <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Fiş/Fatura Alındı mı?</label>
                    <div class="flex items-center gap-2 mt-2">
                        <input type="checkbox" id="odeme-fis-kart" class="w-4 h-4 text-indigo-500 bg-black/30 border-white/20 rounded focus:ring-indigo-500">
                        <input type="text" id="odeme-fis-no-kart" class="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="Fiş/Fatura No">
                    </div>
                </div>
            </div>
        `;
        container.classList.remove('hidden');
    } else if (tur === 'Nakit') {
        container.innerHTML = `
            <div>
                <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Fiş / Fatura Alındı mı?</label>
                <div class="flex items-center gap-2 mt-2">
                    <input type="checkbox" id="odeme-fis-nakit" class="w-4 h-4 text-indigo-500 bg-black/30 border-white/20 rounded focus:ring-indigo-500">
                    <input type="text" id="odeme-fis-no-nakit" class="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="Fiş/Fatura No (Opsiyonel)">
                </div>
            </div>
        `;
        container.classList.remove('hidden');
    } else {
        container.classList.add('hidden');
    }
};

window.handleBakimTurChange = function (tur) {
    const container = document.getElementById('bakim-dinamik-alanlar');
    const descInput = document.getElementById('bakim-aciklama');
    
    if (tur === 'Yağ Bakımı' && descInput) {
        if (!descInput.value) descInput.value = 'Periyodik Yağ Bakımı';
    }

    if (!container) return;

    container.innerHTML = '';

    if (tur === 'Yedek Parça') {
        container.innerHTML = `
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Parça Adı / Kodu</label>
                    <input type="text" id="bakim-parca-adi" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="Örn: Yağ Filtresi 01H">
                </div>
                <div>
                    <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Adet</label>
                    <input type="number" id="bakim-parca-adet" value="1" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm">
                </div>
            </div>
        `;
        container.classList.remove('hidden');
    } else if (tur === 'Hasar Onarım') {
        container.innerHTML = `
            <div>
                <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Hasar / Sigorta Dosya No</label>
                <input type="text" id="bakim-dosya-no" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="Sigorta Şirketi Hasar Dosya No">
            </div>
        `;
        container.classList.remove('hidden');
    } else {
        container.classList.add('hidden');
    }
};

window.handleCariTurChange = function (tur) {
    const container = document.getElementById('cari-dinamik-alanlar');
    if (!container) return;

    container.innerHTML = '';

    if (tur === 'Tamirci') {
        container.innerHTML = `
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Servis Yetki Belge No</label>
                    <input type="text" id="cari-tamirci-belge" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="TSE1234...">
                </div>
                <div>
                    <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Uzmanlık Alanı</label>
                    <input type="text" id="cari-tamirci-uzmanlik" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="Mekanik, Elektrik, Boya...">
                </div>
            </div>
        `;
        container.classList.remove('hidden');
    } else if (tur === 'Sigorta Acentesi') {
        container.innerHTML = `
            <div>
                <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Acente Levha / Sicil No</label>
                <input type="text" id="cari-sigorta-levha" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="T000123...">
            </div>
        `;
        container.classList.remove('hidden');
    } else if (tur === 'Tedarikçi') {
        container.innerHTML = `
            <div>
                <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Tedarik Grubu</label>
                <input type="text" id="cari-tedarikci-grup" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="Örn: Lastik, Filtre, Yağ...">
            </div>
        `;
        container.classList.remove('hidden');
    } else {
        container.classList.add('hidden');
    }
};

window.handleFaturaTurChange = function (tur) {
    const container = document.getElementById('fatura-dinamik-alanlar');
    if (!container) return;

    container.innerHTML = '';

    if (tur === 'Bakım / Servis Gideri') {
        container.innerHTML = `
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Araç Seçin</label>
                    <select id="fatura-bakim-arac" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors text-sm"></select>
                </div>
                <div>
                    <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Anlık KM</label>
                    <input type="number" id="fatura-bakim-km" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors text-sm font-mono" placeholder="Örn: 125000">
                </div>
            </div>
        `;
        container.classList.remove('hidden');
        if (typeof window.loadSelectOptions === 'function') {
            window.loadSelectOptions('fatura-bakim-arac', 'araclar', 'id', 'plaka');
        }
    } else if (tur === 'Yakıt') {
        container.innerHTML = `
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Alınan Litre</label>
                    <input type="number" step="0.01" id="fatura-yakit-litre" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors text-sm" placeholder="0.00 L">
                </div>
                <div>
                    <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Plaka (İsteğe Bağlı)</label>
                    <input type="text" id="fatura-yakit-plaka" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors text-sm" placeholder="34 ABC 123">
                </div>
            </div>
        `;
        container.classList.remove('hidden');
    } else if (tur === 'OGS/HGS') {
        container.innerHTML = `
            <div class="flex items-center gap-4 mb-3 mt-1">
                <input type="checkbox" id="fatura-ogs-ihlal" class="w-4 h-4 text-danger bg-white border-gray-300 rounded focus:ring-danger">
                <label for="fatura-ogs-ihlal" class="text-sm font-semibold text-gray-600">İhlalli Geçiş mi?</label>
            </div>
            <div>
                <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Geçiş Yapılan Güzergah/Köprü</label>
                <input type="text" id="fatura-ogs-guzergah" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors text-sm" placeholder="Örn: FSM, Avrasya, Anadolu Otoyolu...">
            </div>
        `;
        container.classList.remove('hidden');
    } else if (tur === 'Genel Gider') {
        container.innerHTML = `
            <div>
                <label class="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Gider/Evrak Referans No</label>
                <input type="text" id="fatura-genel-ref" class="w-full border-gray-300 border px-3 py-2 text-primary focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors text-sm" placeholder="OF12B...">
            </div>
        `;
        container.classList.remove('hidden');
    } else {
        container.classList.add('hidden');
    }
};

window.handleFinansTurChange = function (tur) {
    const container = document.getElementById('finans-dinamik-alanlar');
    if (!container) return;

    container.innerHTML = '';

    if (tur === 'AVANS') {
        container.innerHTML = `
            <div>
                <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Geri Ödeme Şekli</label>
                <select id="finans-avans-odeme" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm">
                    <option value="Maaştan Kesilecek">Maaştan Kesilecek</option>
                    <option value="Elden Ödenecek">Ay İçi Elden Ödenecek</option>
                    <option value="Primden Karşılanacak">Primden Karşılanacak</option>
                </select>
            </div>
        `;
        container.classList.remove('hidden');
    } else if (tur === 'KESİNTİ (Ceza/Hasar)') {
        container.innerHTML = `
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Kesinti Sebebi</label>
                    <select id="finans-kesinti-sebep" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm">
                        <option value="Trafik Cezası">Trafik Cezası</option>
                        <option value="Araç Hasarı">Araç Hasarı / Kaza</option>
                        <option value="Diğer Kesinti">Diğer (İhlal, Kayıp Parça)</option>
                    </select>
                </div>
                <div>
                    <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Ceza / Tutanak No</label>
                    <input type="text" id="finans-kesinti-no" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm" placeholder="MA123456...">
                </div>
            </div>
        `;
        container.classList.remove('hidden');
    } else if (tur === 'PRİM/HARCIRAH') {
        container.innerHTML = `
            <div>
                <label class="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">İlgili Hak Ediş Dönemi (Ay/Yıl)</label>
                <input type="month" id="finans-prim-donem" class="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500 text-sm">
            </div>
        `;
        container.classList.remove('hidden');
    } else {
        container.classList.add('hidden');
    }
};
/* === TOPLU POLİCE YARDIMCI FONKSİYONLARI === */

window.renderTopluPoliceAracList = function(araclar) {
    const container = document.getElementById('toplu-police-arac-list');
    if (!container) return;
    if (!araclar || araclar.length === 0) {
        container.innerHTML = '<div class="text-xs text-gray-500 col-span-4 text-center py-2">Araç bulunamadı.</div>';
        return;
    }
    container.innerHTML = araclar.map(a => `
        <label class="flex items-center gap-1.5 cursor-pointer bg-white/5 hover:bg-white/10 rounded-lg px-2 py-1.5 transition-all" data-plaka="${a.plaka}">
            <input type="checkbox" data-arac-id="${a.id}" data-plaka="${a.plaka}"
                onchange="window.toggleTopluPoliceArac('${a.id}', '${a.plaka}', this.checked)"
                class="rounded border-white/20 bg-black/30 text-purple-500 w-3.5 h-3.5 focus:ring-purple-500">
            <span class="text-xs font-bold text-white">${a.plaka}</span>
        </label>
    `).join('');
};

window.filterTopluPoliceAraclar = function(query) {
    const q = (query || '').toLowerCase();
    const labels = document.querySelectorAll('#toplu-police-arac-list label[data-plaka]');
    labels.forEach(lbl => {
        const plaka = (lbl.dataset.plaka || '').toLowerCase();
        lbl.style.display = plaka.includes(q) ? '' : 'none';
    });
};

window.selectAllTopluAraclar = function(select) {
    const checkboxes = document.querySelectorAll('#toplu-police-arac-list input[type="checkbox"]');
    checkboxes.forEach(cb => {
        if (cb.style.display !== 'none' && cb.closest('label').style.display !== 'none') {
            cb.checked = select;
            const aracId = cb.dataset.aracId;
            const plaka  = cb.dataset.plaka;
            if (select) {
                window._topluPoliceSelectedAracIds = window._topluPoliceSelectedAracIds || new Set();
                window._topluPoliceSelectedAracIds.add(aracId);
                window.addTopluPoliceRow(aracId, plaka);
            } else {
                if (window._topluPoliceSelectedAracIds) window._topluPoliceSelectedAracIds.delete(aracId);
                window.removeTopluPoliceRow(aracId);
            }
        }
    });
};

window.toggleTopluPoliceArac = function(aracId, plaka, checked) {
    window._topluPoliceSelectedAracIds = window._topluPoliceSelectedAracIds || new Set();
    if (checked) {
        window._topluPoliceSelectedAracIds.add(aracId);
        window.addTopluPoliceRow(aracId, plaka);
    } else {
        window._topluPoliceSelectedAracIds.delete(aracId);
        window.removeTopluPoliceRow(aracId);
    }
};

window.addTopluPoliceRow = function(aracId, plaka) {
    const container = document.getElementById('toplu-police-rows-container');
    if (!container) return;
    if (container.querySelector('[data-row-arac-id="' + aracId + '"]')) return; // zaten var

    // Boş durum mesajını kaldır
    const emptyMsg = container.querySelector('.text-center.py-4');
    if (emptyMsg) emptyMsg.remove();

    const cariOptions = (window._topluPoliceCariList || []).map(c =>
        `<option value="${c.id}">${c.unvan}</option>`
    ).join('');

    const today = new Date().toISOString().split('T')[0];
    const nextYear = new Date(new Date().setFullYear(new Date().getFullYear() + 1)).toISOString().split('T')[0];

    const row = document.createElement('div');
    row.setAttribute('data-row-arac-id', aracId);
    row.className = 'grid grid-cols-6 gap-2 p-3 bg-white/5 border-b border-white/10 hover:bg-white/8 transition-all items-center';
    row.innerHTML = `
        <div class="font-bold text-sm text-white flex items-center gap-1">
            <i data-lucide="truck" class="w-3 h-3 text-purple-400"></i>
            ${plaka}
        </div>
        <select class="toplu-police-tur bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-white text-xs focus:outline-none focus:border-purple-500" data-field="tur">
            <option value="Trafik Sigortası">Trafik Sig.</option>
            <option value="Kasko">Kasko</option>
            <option value="Koltuk Sigortası">Koltuk F.K.</option>
        </select>
        <select class="toplu-police-cari bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-white text-xs focus:outline-none focus:border-purple-500" data-field="cari_id">
            <option value="">— Acente —</option>
            ${cariOptions}
        </select>
        <div class="grid grid-rows-2 gap-1">
            <input type="date" value="${today}" class="toplu-police-baslangic bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-white text-[10px] focus:outline-none focus:border-purple-500" data-field="baslangic">
            <input type="date" value="${nextYear}" class="toplu-police-bitis bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-white text-[10px] focus:outline-none focus:border-purple-500" data-field="bitis">
        </div>
        <div class="grid grid-rows-2 gap-1">
            <input type="number" step="0.01" placeholder="Tutar ₺" class="toplu-police-tutar bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-white text-[10px] focus:outline-none focus:border-purple-500" data-field="tutar">
            <input type="number" value="1" min="1" placeholder="Taksit" class="toplu-police-taksit bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-white text-[10px] focus:outline-none focus:border-purple-500" data-field="taksit">
        </div>
        <button type="button" onclick="window.toggleTopluPoliceArac('${aracId}', '${plaka}', false); document.querySelector('#toplu-police-arac-list input[data-arac-id=\\'${aracId}\\']').checked=false;"
            class="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 transition-all flex items-center justify-center">
            <i data-lucide="x" class="w-3.5 h-3.5"></i>
        </button>
    `;
    container.appendChild(row);
    if (window.lucide) window.lucide.createIcons();
};

window.removeTopluPoliceRow = function(aracId) {
    const container = document.getElementById('toplu-police-rows-container');
    if (!container) return;
    const row = container.querySelector('[data-row-arac-id="' + aracId + '"]');
    if (row) row.remove();
    if (container.children.length === 0) {
        container.innerHTML = '<div class="text-xs text-gray-500 text-center py-4 bg-white/5">Yukarıdan araç seçin...</div>';
    }
};

window.applyTopluPoliceCommon = function() {
    const tur = document.getElementById('toplu-police-tur-common')?.value;
    const bas = document.getElementById('toplu-police-baslangic-common')?.value;
    const bit = document.getElementById('toplu-police-bitis-common')?.value;

    const rows = document.querySelectorAll('#toplu-police-rows-container [data-row-arac-id]');
    rows.forEach(row => {
        if (tur) { const el = row.querySelector('.toplu-police-tur'); if (el) el.value = tur; }
        if (bas) { const el = row.querySelector('.toplu-police-baslangic'); if (el) el.value = bas; }
        if (bit) { const el = row.querySelector('.toplu-police-bitis'); if (el) el.value = bit; }
    });
};

window.saveTopluPolice = async function() {
    const rows = document.querySelectorAll('#toplu-police-rows-container [data-row-arac-id]');
    if (rows.length === 0) {
        alert('Lütfen en az bir araç seçin.');
        return;
    }

    const insertList = [];
    const aracUpdates = [];
    let hasError = false;

    rows.forEach(row => {
        const aracId   = row.dataset.rowAracId;
        const tur      = row.querySelector('.toplu-police-tur')?.value || 'Trafik Sigortası';
        const cariId   = row.querySelector('.toplu-police-cari')?.value || null;
        const bas      = row.querySelector('.toplu-police-baslangic')?.value || null;
        const bit      = row.querySelector('.toplu-police-bitis')?.value || null;
        const tutar    = parseFloat(row.querySelector('.toplu-police-tutar')?.value) || 0;
        const taksit   = parseInt(row.querySelector('.toplu-police-taksit')?.value) || 1;
        const plaka    = row.querySelector('div.font-bold')?.textContent?.trim() || '';

        if (!bit) { alert(plaka + ' için bitiş tarihi zorunludur.'); hasError = true; return; }

        insertList.push({ arac_id: aracId, cari_id: cariId || null, police_turu: tur, baslangic_tarihi: bas, bitis_tarihi: bit, toplam_tutar: tutar, taksit_sayisi: taksit });

        // Araç tarih güncelleme için not et
        const pType = tur.toLowerCase();
        const upd = {};
        if (pType.includes('kasko')) upd.kasko_bitis = bit;
        else if (pType.includes('trafik') || pType.includes('sigort')) upd.sigorta_bitis = bit;
        else if (pType.includes('koltuk')) upd.koltuk_bitis = bit;
        if (Object.keys(upd).length) aracUpdates.push({ arac_id: aracId, payload: upd });
    });

    if (hasError || insertList.length === 0) return;

    const btn = document.getElementById('modal-save-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Kaydediliyor...'; }

    try {
        const { error } = await window.supabaseClient.from('arac_policeler').insert(insertList);
        if (error) throw error;

        // Araç bitiş tarihlerini güncelle
        await Promise.all(aracUpdates.map(u =>
            window.supabaseClient.from('araclar').update(u.payload).eq('id', u.arac_id)
        ));

        if (btn) { btn.disabled = false; btn.textContent = 'Kaydet'; }
        closeModal();
        if (typeof fetchPoliceler === 'function') fetchPoliceler();
        if (typeof fetchAraclar === 'function') fetchAraclar();
        if (typeof fetchTaksitler === 'function') fetchTaksitler();

        // Başarı bildirimi
        const toast = document.createElement('div');
        toast.className = 'fixed bottom-6 right-6 z-[9999] bg-green-500 text-white px-6 py-3 rounded-xl font-bold shadow-xl shadow-green-500/30 text-sm flex items-center gap-2';
        toast.innerHTML = `<i data-lucide="check-circle" class="w-5 h-5"></i> ${insertList.length} araç için poliçe kaydedildi!`;
        document.body.appendChild(toast);
        if (window.lucide) window.lucide.createIcons();
        setTimeout(() => toast.remove(), 4000);
    } catch(e) {
        alert('Hata: ' + e.message);
        if (btn) { btn.disabled = false; btn.textContent = 'Kaydet'; }
    }
};

/* === PRINT FUNCTIONS === */
window.printTaseronRapor = function () {
    const branding = window.CompanyBranding;
    const month = document.getElementById('filter-taseron-rapor-ay')?.value || '';
    const tableHtml = document.querySelector('#content-taseron-rapor .overflow-x-auto').innerHTML;

    const win = window.open('', '', 'height=700,width=900');
    win.document.write(`
        <html>
            <head>
                <title>${branding.getBrowserTitle(`Taşeron Ay Sonu Raporu - ${month}`)}</title>
                ${branding.getFaviconLink()}
                <style>
                    ${branding.getPrintStyles()}
                    body { font-family: 'Segoe UI', Arial, sans-serif; padding: 20px; color: #111; }
                    table { width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 13px; }
                    th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: left; }
                    th { background-color: #f8fafc; color: #111; font-weight: bold; }
                    .text-right { text-align: right; }
                    .text-center { text-align: center; }
                    .text-orange-400 { color: #ea580c !important; font-weight: bold; }
                    .text-red-500 { color: #dc2626 !important; font-weight: bold; }
                    .text-green-400 { color: #16a34a !important; font-weight: bold; }
                    tfoot { font-weight: bold; background: #f1f5f9; }
                </style>
            </head>
            <body>
                ${branding.getPrintHeader({ title: 'Taşeron Ay Sonu Hesap Özeti', subtitle: 'Dönem: ' + month })}
                ${tableHtml}
                ${branding.getPrintFooter()}
            </body>
        </html>
    `);
    win.document.close();
    win.setTimeout(() => { win.print(); win.close(); }, 500);
};

window.printCariKart = function(plaka, month) {
    const overlay = document.getElementById('cari-kart-modal-overlay');
    if (!overlay) return;
    const branding = window.CompanyBranding;
    const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
    const number = value => Number.parseFloat(value) || 0;
    const fmt = value => Number(value).toLocaleString('tr-TR', {
        minimumFractionDigits: 2, maximumFractionDigits: 2
    }) + ' TL';
    const value = (row, selector) => number(row.querySelector(selector)?.value);
    const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
        ? new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1)
            .toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })
        : month;
    const moneyCell = amount => '<td class="money">' + fmt(amount) + '</td>';
    let serviceBrut = 0, serviceKdv = 0, serviceTev = 0;
    let serviceRows = '';
    const densePrint = overlay.querySelectorAll('.musteri-calc-row').length >= 5;
    overlay.querySelectorAll('.musteri-calc-row').forEach(row => {
        const factory = row.querySelector('.cari-factory-toggle strong')?.textContent.trim()
            || row.querySelector('.hk-factory-title')?.textContent.trim() || 'Fabrika';
        const kdv = value(row, '.calc-kdv-oran');
        const tev = value(row, '.calc-tev-oran');
        const services = [
            ['Vardiya', 'vardiya'], ['Tek sefer', 'tek'], ['8 Çıkışı', 'cikis8'],
            ['20:30 Giriş', 'giris2030'], ['Mesai', 'mesai']
        ].map(([label, key]) => ({
            label, count: value(row, '.calc-' + key + '-count'),
            price: value(row, '.calc-' + key + '-fiyat')
        })).filter(service => service.count > 0);
        if (!services.length) return;
        if (!densePrint) serviceRows += '<tr class="factory"><th colspan="7">' + esc(factory)
            + '<span>KDV: %' + kdv + ' · TEV: %' + tev + '</span></th></tr>';
        services.forEach((service, serviceIndex) => {
            const base = service.count * service.price;
            const tax = base * kdv / 100;
            const withholding = base * tev / 100;
            serviceBrut += base;
            serviceKdv += tax;
            serviceTev += withholding;
            serviceRows += '<tr>' + (densePrint && serviceIndex === 0
                ? '<td class="factory-name" rowspan="' + services.length + '"><strong>' + esc(factory)
                    + '</strong><small>KDV %' + kdv + ' · TEV %' + tev + '</small></td>' : '')
                + '<td>' + esc(service.label) + '</td><td class="money">'
                + service.count.toLocaleString('tr-TR') + '</td>'
                + moneyCell(service.price) + moneyCell(base) + moneyCell(tax)
                + moneyCell(withholding) + moneyCell(base + tax - withholding) + '</tr>';
        });
    });
    // The open editor is the source of truth, including edits not yet saved.
    const manualLines = Array.from(overlay.querySelectorAll('.manuel-kalem-row'), row => ({
        tip: row.dataset.tip,
        baslik: row.querySelector('.manuel-baslik')?.value || 'Ek kalem',
        tutar: value(row, '.manuel-tutar'),
        kdv_oran: value(row, '.manuel-kdv-oran'),
        kdv_dahil: row.querySelector('.manuel-kdv-dahil')?.value === 'dahil',
        tev_oran: value(row, '.manuel-tev-oran')
    }));
    const manualRows = manualLines.map(line => {
        const values = window.HakedisCalculations.normalizeManualLine(line);
        const sign = line.tip === 'gider' ? -1 : 1;
        return '<tr><td>' + (sign < 0 ? 'Gider' : 'Gelir') + '</td><td>' + esc(line.baslik) + '</td>'
            + moneyCell(sign * values.matrah) + moneyCell(sign * values.kdv)
            + moneyCell(sign * values.tev) + moneyCell(sign * values.toplam) + '</tr>';
    }).join('');
    const yakit = number(overlay.querySelector('#modal-yakit-total')?.dataset.val);
    const fuelItems = Array.from(overlay.querySelectorAll('#yakitlar-list-container > div'), row => {
        const rawDate = row.querySelector('.text-xs.font-bold')?.textContent.trim() || '';
        return {
            date: /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate.split('-').reverse().join('.') : rawDate,
            detail: row.querySelector('.text-xs.font-bold + div')?.textContent.trim() || '',
            amount: row.querySelector('.text-sm.font-black')?.textContent.trim() || ''
        };
    });
    // Pair entries across the page; retain every fuel record without tall cards.
    const pairedFuel = fuelItems.length > 6;
    const fuelCell = item => item
        ? '<td>' + esc(item.date) + '</td><td>' + esc(item.detail) + '</td><td class="money">' + esc(item.amount) + '</td>'
        : '<td></td><td></td><td></td>';
    let fuelRows = '';
    for (let i = 0; i < fuelItems.length; i += pairedFuel ? 2 : 1) {
        fuelRows += '<tr>' + fuelCell(fuelItems[i]) + (pairedFuel ? fuelCell(fuelItems[i + 1]) : '') + '</tr>';
    }
    const autoGider = Array.from(
        overlay.querySelectorAll('.auto-gider-row:not([data-dismissed="true"])')
    ).reduce((sum, row) => sum + number(row.dataset.tutar), 0);
    const totals = window.HakedisCalculations.calculateTotals({
        serviceBrut, serviceKdv, serviceTev, yakit, autoGider, manualLines
    });
    const invoiceGross = totals.matrah + totals.kdv;
    const beforeDeductions = invoiceGross - totals.tev;
    const owner = overlay.querySelector('#modal-sahip-bilgisi')?.textContent.trim() || 'Belirtilmedi';
    const company = branding.currentCompany;
    const billingField = (label, content) => '<div><dt>' + label + '</dt><dd>'
        + (content ? esc(content) : '<span class="missing">Bilgi tanımlanmamış</span>') + '</dd></div>';
    const summaryRow = (label, amount, className = '') => '<div class="summary-row ' + className
        + '"><span>' + label + '</span><strong>' + fmt(amount) + '</strong></div>';
    const table = (headers, rows) => '<table><thead><tr>' + headers.map((heading, i) =>
        '<th' + (i > 1 ? ' class="money"' : '') + '>' + heading + '</th>').join('')
        + '</tr></thead><tbody>' + rows + '</tbody></table>';
    const win = window.open('', '_blank', 'height=900,width=1050');
    if (!win) {
        window.Toast?.error('Yazdırma penceresi açılamadı. Tarayıcınızın açılır pencere iznini kontrol edin.');
        return;
    }
    win.document.write('<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8">'
        + '<meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<title>' + esc(plaka + ' - ' + period + ' Hakediş Bildirimi') + '</title>'
        + '<style>'
        + '*{box-sizing:border-box}body{margin:0;background:#eef1f4;color:#17212b;font:12px/1.5 Arial,Helvetica,sans-serif}'
        + '.sheet{max-width:900px;margin:24px auto;padding:32px;background:#fff}'
        + '.print-tools{position:sticky;top:0;display:flex;justify-content:center;align-items:center;gap:16px;padding:12px;background:#17212b;color:#fff;font-size:13px}'
        + '.print-tools button{padding:10px 18px;border:0;border-radius:6px;background:#fff;color:#17212b;font-weight:700;cursor:pointer}'
        + 'header{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #d96750;padding-bottom:16px;margin-bottom:16px}'
        + 'h1{font-size:24px;line-height:1.2;margin:4px 0 6px;letter-spacing:-.5px}header p{margin:0;color:#53616d;font-size:11px}'
        + '.eyebrow{font-size:10px;letter-spacing:1.5px;font-weight:700;color:#53616d}.company-mark{text-align:right;font-size:18px;font-weight:700;letter-spacing:1px}'
        + '.identity{border-radius:5px;display:grid;grid-template-columns:1fr 1fr 2fr;gap:14px;margin:0 0 20px;padding:12px 14px;background:#f5f7f9;border:1px solid #dbe1e7}'
        + 'dt{font-size:10px;font-weight:700;color:#53616d;margin-bottom:3px}dd{margin:0;font-size:12px;font-weight:600;overflow-wrap:anywhere}'
        + 'h2{font-size:14px;margin:20px 0 8px;break-after:avoid}table{width:100%;border-collapse:collapse;table-layout:auto;margin:0 0 12px;font-size:10px}'
        + 'th,td{padding:7px 6px;border-bottom:1px solid #dbe1e7;text-align:left;vertical-align:top;overflow-wrap:anywhere}'
        + 'thead th{background:#edf1f4;color:#34424e;font-size:9px;font-weight:700}thead{display:table-header-group}tr{break-inside:avoid}'
        + '.money{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.factory th{background:#f5f7f9;border-top:1px solid #aeb9c3;font-size:11px}.factory span{float:right;font-size:9px;font-weight:400}'
        + '.factory{break-after:avoid}.service-total td{font-weight:700;border-top:2px solid #53616d}'
        + '.summary-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:20px 0;break-inside:avoid}'
        + '.summary{padding:12px 14px;border:0;border-top:2px solid #17212b;background:#f6f8fa}.summary h2{margin:0 0 12px}'
        + '.summary-row{display:flex;justify-content:space-between;gap:12px;margin:7px 0;font-size:11px}.summary-row strong{white-space:nowrap;font-variant-numeric:tabular-nums}'
        + '.subtotal{border-top:1px solid #bfc9d2;padding-top:8px;font-weight:700}.net{border-top:1px solid #d96750;margin-top:12px;padding:10px 8px;background:#fbefe9;font-weight:700}.net strong{font-size:17px}'
        + '.note{font-size:10px;color:#53616d;margin:8px 0 0}.billing{padding:12px 0;border:0;border-top:1px solid #aeb9c3;break-inside:avoid;margin-top:20px}'
        + '.billing h2{margin:0 0 4px}.billing dl{display:grid;grid-template-columns:1fr 1fr;gap:10px 18px;margin:12px 0 0}.billing .wide,.billing dl>div:first-child{grid-column:1/-1}'
        + '.missing{color:#9c382f}.empty{padding:10px 12px;border:1px solid #dbe1e7;color:#53616d;font-size:11px}'
        + 'footer{display:flex;justify-content:space-between;gap:20px;margin-top:20px;padding-top:8px;border-top:1px solid #dbe1e7;font-size:9px;color:#53616d}'
        + '@page{size:A4 portrait;margin:12mm} @media print{body{background:#fff;font-size:11px}.sheet{max-width:none;margin:0;padding:0}.print-tools{display:none}h1{font-size:22px}header{padding-bottom:10px;margin-bottom:12px}.identity{padding:8px 12px;margin-bottom:12px}h2{margin-top:14px}th,td{padding:5px 6px}.summary-grid{margin:14px 0}.summary{padding:10px 12px}.summary-row{margin:5px 0}.billing{padding:8px 0;margin-top:12px}.billing dl{gap:7px 16px;margin-top:8px}footer{margin-top:12px}header,.identity,.closing{break-inside:avoid}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}'
        + '.fuel-section h2{display:flex;justify-content:space-between;align-items:center}.fuel-section h2 span{font-size:9px;color:#53616d;font-weight:400}.fuel-ledger{font-size:8px;line-height:1.3;table-layout:fixed}.fuel-ledger th,.fuel-ledger td{padding:3px 5px;font-size:8px}.fuel-ledger th:nth-child(3n+1){width:16%}.fuel-ledger th:nth-child(3n+2){width:18%}.fuel-ledger th:nth-child(3n){width:16%}.fuel-ledger th:nth-child(4),.fuel-ledger td:nth-child(4){border-left:2px solid #bfc9d2;padding-left:9px}.fuel-ledger tbody tr:nth-child(even){background:#f7f9fa}'
        + '.factory-name{width:20%;border-right:1px solid #dbe1e7;background:#f7f9fa}.factory-name strong{display:block;font-size:9px}.factory-name small{display:block;margin-top:3px;color:#53616d;font-size:8px;font-weight:400}'
        + '@media print{.dense-print{line-height:1.25}.dense-print header{margin-bottom:8px;padding-bottom:8px}.dense-print h1{font-size:19px}.dense-print .identity{padding:6px 9px;margin-bottom:8px}.dense-print h2{font-size:12px;margin:10px 0 5px}.dense-print table{font-size:9px;margin-bottom:7px}.dense-print th,.dense-print td{padding:3px 5px}.dense-print .summary-grid{gap:12px;margin:10px 0}.dense-print .summary{padding:8px 10px}.dense-print .summary h2{margin-top:0}.dense-print .summary-row{font-size:10px;margin:4px 0}.dense-print .subtotal{padding-top:5px}.dense-print .net{margin-top:6px;padding-top:6px}.dense-print .net strong{font-size:15px}.dense-print .billing{padding:6px 0;margin-top:8px}.dense-print .billing dl{gap:5px 14px;margin-top:6px}.dense-print .billing dd{font-size:10px}.dense-print .billing dl>div{display:flex;align-items:baseline;gap:6px}.dense-print .billing dt{margin:0;font-size:9px;flex-shrink:0}.dense-print .billing dl{gap:4px 12px}.dense-print .billing h2{margin:0 0 4px}.dense-print .identity dt{font-size:9px}.dense-print header{line-height:1.1}.dense-print .factory-name small{margin-top:1px}.dense-print footer{margin-top:8px;padding-top:5px}.dense-print .fuel-ledger th,.dense-print .fuel-ledger td{padding:2px 5px}}'
        + '@media screen and (max-width:650px){.sheet{padding:18px;margin:0}.summary-grid{grid-template-columns:1fr}.print-tools span{display:none}.table-wrap{overflow-x:auto}}'
        + '</style></head><body>'
        + '<div class="print-tools"><span>Hakediş çıktısı · A4</span><button type="button" onclick="window.print()">Yazdır / PDF Kaydet</button></div>'
        + '<main class="sheet' + (densePrint ? ' dense-print' : '') + '"><header><div><span class="eyebrow">DÖNEMSEL HAKEDİŞ</span>'
        + '<h1>Hakediş Bildirimi</h1></div>'
        + '<div class="company-mark">' + esc(company.shortName || company.name) + '</div></header>'
        + '<dl class="identity">' + billingField('Dönem', period) + billingField('Araç plakası', plaka)
        + billingField('Hizmet veren / araç sahibi', owner) + '</dl>'
        + '<h2>Hizmet dökümü</h2><div class="table-wrap">'
        + (serviceRows ? table((densePrint ? ['Fabrika'] : []).concat(['Hizmet', 'Adet', 'Birim fiyat', 'Matrah', 'KDV', 'TEV', 'TEV sonrası']),
            serviceRows + '<tr class="service-total"><td colspan="' + (densePrint ? 4 : 3) + '">Hizmet toplamı</td>'
            + moneyCell(serviceBrut) + moneyCell(serviceKdv) + moneyCell(serviceTev)
            + moneyCell(serviceBrut + serviceKdv - serviceTev) + '</tr>')
            : '<p class="empty">Bu dönem için hizmet satırı bulunmuyor.</p>') + '</div>'
        + (manualRows ? '<h2>Ek kalemler</h2>'
            + table(['Tür', 'Açıklama', 'Matrah', 'KDV', 'TEV', 'Toplam'], manualRows) : '')
        + (fuelRows ? '<section class="fuel-section"><h2>Yakıt dökümü <span>' + fuelItems.length + ' kayıt</span></h2>'
            + '<table class="fuel-ledger"><thead><tr><th>Tarih</th><th>Litre × birim fiyat</th><th class="money">Tutar</th>'
            + (pairedFuel ? '<th>Tarih</th><th>Litre × birim fiyat</th><th class="money">Tutar</th>' : '')
            + '</tr></thead><tbody>' + fuelRows + '</tbody></table></section>' : '')
        + '<section class="summary-grid"><div class="summary"><h2>Fatura özeti</h2>'
        + summaryRow('Fatura matrahı (KDV hariç)', totals.matrah)
        + summaryRow('+ KDV', totals.kdv)
        + summaryRow('KDV dahil toplam', invoiceGross, 'subtotal')
        + summaryRow('− TEV / tevkifat', totals.tev)
        + summaryRow('Tevkifat sonrası tutar', beforeDeductions, 'subtotal')
        + '</div><div class="summary"><h2>Ödeme özeti</h2>'
        + summaryRow('Tevkifat sonrası tutar', beforeDeductions)
        + summaryRow('− Yakıt kesintisi', yakit)
        + (autoGider ? summaryRow('− Bakım / sigorta kesintisi', autoGider) : '')
        + summaryRow('Net ödenecek tutar', totals.net, 'net')
        + '</div></section>'
        + '<div class="closing"><section class="billing"><h2>Fatura bilgileri</h2>'
        + '<dl>'
        + billingField('Tam ticari unvan', company.legalName)
        + billingField('Vergi dairesi', company.taxOffice)
        + billingField('Vergi numarası / VKN', company.taxNumber)
        + (company.email ? billingField('E-posta', company.email) : '')
        + (company.phone ? billingField('Telefon', company.phone) : '')
        + '<div class="wide"><dt>Fatura adresi</dt><dd>' + (company.address ? esc(company.address)
            : '<span class="missing">Bilgi tanımlanmamış</span>') + '</dd></div></dl></section>'
        + '<footer><span>Fatura yerine geçmez.</span><span>'
        + esc(new Date().toLocaleString('tr-TR')) + '</span></footer></div></main></body></html>');
    win.document.close();
    win.focus();
};
/* === 9. HARİTA & ROTA MANTIĞI === */
window.mainMap = null;
let mapMarkers = [];

window.initMap = async function () {
    await window.ensureLeaflet?.();
    if (!window.L) { console.error('[MAP] Leaflet yüklenemedi'); return; }


    // Harita konteynerinin görünür olduğundan emin olalım
    const mapContainer = document.getElementById('factory-map');
    if (!mapContainer) {
        console.error("[MAP] factory-map konteyneri bulunamadı!");
        return;
    }

    // Harita boyutlarını Leaflet'e tekrar hesaplattıralım (Hidden modülden çıktığı için)
    if (!window.mainMap) {
        // İlk kez oluşturuluyor
        window.mainMap = L.map('factory-map', {
            zoomControl: true,
            scrollWheelZoom: true
        }).setView([39.9334, 32.8597], 6); // Türkiye merkezi

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; OpenStreetMap contributors'
        }).addTo(mainMap);

        // İlk yüklemede boyut hatasını önlemek için
        setTimeout(() => mainMap.invalidateSize(), 300);
    } else {
        // Zaten varsa sadece boyutu düzelt ve merkezle
        setTimeout(() => {
            mainMap.invalidateSize();
        }, 100);
    }

    // Mevcut markerları temizle
    mapMarkers.forEach(m => mainMap.removeLayer(m));
    mapMarkers = [];

    try {
        const { data: musteriler, error } = await window.supabaseClient.from('musteriler').select('*');
        if (error) throw error;

        if (!musteriler || musteriler.length === 0) return;

        musteriler.forEach(m => {
            // Demo amaçlı koordinat simülasyonu
            const lat = m.lat || (39.5 + (Math.random() - 0.5) * 5);
            const lng = m.lng || (32.0 + (Math.random() - 0.5) * 8);

            const marker = L.marker([lat, lng]).addTo(mainMap);
            marker.bindPopup(`
                <div class="p-2 min-w-[150px]">
                    <h4 class="font-bold text-orange-500 mb-1 leading-tight">${m.unvan}</h4>
                    <p class="text-[10px] text-gray-500 mb-3 uppercase tracking-wider">${m.sehir || 'Şehir Belirtilmemiş'}</p>
                    <p class="text-xs text-gray-400 mb-4 line-clamp-2">${m.adres || 'Adres bilgisi yok'}</p>
                    <button onclick="window.showRoute([${lat}, ${lng}])" 
                        class="w-full bg-orange-500 hover:bg-orange-600 text-white text-[10px] py-2 rounded-lg font-bold transition-all shadow-lg shadow-orange-500/20 flex items-center justify-center gap-2">
                        <i data-lucide="navigation" class="w-3 h-3"></i> Rota Çiz
                    </button>
                </div>
            `);
            mapMarkers.push(marker);
        });

        // Haritayı markerlara göre sığdır
        if (mapMarkers.length > 0) {
            const group = new L.featureGroup(mapMarkers);
            mainMap.fitBounds(group.getBounds().pad(0.1));
        }

        if (window.lucide) window.lucide.createIcons();

    } catch (e) {
        console.error("Harita yükleme hatası:", e);
    }
};

window.showRoute = function (destCoords) {
    const startCoords = [41.0082, 28.9784]; // Örn: Merkez (İstanbul)

    if (window.currentRouteLine) mainMap.removeLayer(window.currentRouteLine);

    window.currentRouteLine = L.polyline([startCoords, destCoords], {
        color: '#f97316',
        weight: 4,
        dashArray: '10, 15',
        lineCap: 'round',
        opacity: 0.8
    }).addTo(mainMap);

    mainMap.fitBounds(window.currentRouteLine.getBounds().pad(0.3));

    L.popup()
        .setLatLng(destCoords)
        .setContent('<div class="text-xs font-bold text-orange-500 p-1">Rota Planlandı!</div>')
        .openOn(window.mainMap);
};

window.handleOdemeTuruChange = function (value, prefix) {
    const ccContainer = document.getElementById(`${prefix}-kredi-karti-container`);
    const cariContainer = document.getElementById(`${prefix}-cari-hesap-container`);

    if (ccContainer) ccContainer.classList.toggle('hidden', value !== 'KREDİ KARTI');
    if (cariContainer) cariContainer.classList.toggle('hidden', value !== 'CARİ HESABI');
};

window.openYakitRaporu = function () {
    const period = document.getElementById('filter-yakit-ay')?.value || new Date().toISOString().substring(0, 7);
    const mulkiyet = window.currentYakitMulkiyet || 'hepsi';
    const sirket = window.currentYakitSirket || 'hepsi';

    void sirket;
    // Yakıt raporu artık uygulama içinde: Yakıt & KM > Yakıt Raporu
    if (window.FuelReport && typeof window.switchFuelAnalyticsTab === 'function') {
        const nav = document.querySelector('#main-nav-buttons [data-target="module-yakit-km"]');
        const fuelModule = document.getElementById('module-yakit-km');
        if (nav && fuelModule && fuelModule.classList.contains('hidden')) nav.click();
        const ayInput = document.getElementById('fr-ay');
        if (ayInput) ayInput.value = period;
        setTimeout(() => {
            window.switchFuelAnalyticsTab('report');
            window.FuelReport.open({ ay: period, mulkiyet: mulkiyet, reload: true });
        }, 60);
        return;
    }
    const url = `yakit_raporu.html?ay=${period}&mulkiyet=${mulkiyet}&sirket=${sirket}`;
    window.open(url, '_blank');
};

window.filterYakitlar = function (mulkiyet, sirket) {
    window.currentYakitMulkiyet = mulkiyet;
    window.currentYakitSirket = sirket;

    // Tüm filtre butonlarının renklerini sıfırla
    ['hepsi', 'ozmal', 'taseron', 'ideol', 'dikkan', 'mk'].forEach(key => {
        const btn = document.getElementById(`filter-yakit-btn-${key}`);
        if (btn) {
            btn.classList.remove('bg-orange-500', 'bg-blue-500', 'bg-emerald-500', 'bg-red-500', 'text-white');
            btn.classList.add('text-gray-400', 'hover:bg-white/10');
        }
    });

    // Mülkiyet butonunu vurgula
    const mulkKey = mulkiyet === 'ÖZMAL' ? 'ozmal' : (mulkiyet === 'TAŞERON' ? 'taseron' : 'hepsi');
    const mulkBtn = document.getElementById(`filter-yakit-btn-${mulkKey}`);
    if (mulkBtn) {
        mulkBtn.classList.remove('text-gray-400', 'hover:bg-white/10');
        mulkBtn.classList.add('bg-orange-500', 'text-white');
    }

    // Şirket butonunu vurgula (hepsi değilse)
    if (sirket !== 'hepsi') {
        const sirketKey = sirket === 'IDEOL' ? 'ideol' : (sirket === 'DİKKAN' ? 'dikkan' : 'mk');
        const sirketBtn = document.getElementById(`filter-yakit-btn-${sirketKey}`);
        if (sirketBtn) {
            sirketBtn.classList.remove('text-gray-400', 'hover:bg-white/10');
            if (sirket === 'IDEOL') sirketBtn.classList.add('bg-blue-500', 'text-white');
            else if (sirket === 'DİKKAN') sirketBtn.classList.add('bg-violet-500', 'text-white');
            else if (sirket === 'M.K.') sirketBtn.classList.add('bg-red-500', 'text-white');
        }
    }

    if (typeof fetchYakitlar === 'function') fetchYakitlar();
};

window.filterAraclar = function (filter) {
    if (!filter || filter === 'hepsi') {
        window.resetOwnedFleetFilters();
        return;
    }
    const ownership = document.getElementById('fleet-filter-ownership');
    const license = document.getElementById('fleet-filter-license');
    const company = document.getElementById('fleet-filter-company');
    if (ownership) ownership.value = ['ÖZMAL', 'TAŞERON', 'KİRALIK'].includes(filter) ? filter : '';
    if (license) license.value = ['D2', 'D4S'].includes(filter) ? filter : '';
    if (company) company.value = '';
    window.applyOwnedFleetFilters();
};

window.filterAraclarBySirket = function (sirket) {
    const ownership = document.getElementById('fleet-filter-ownership');
    const license = document.getElementById('fleet-filter-license');
    const company = document.getElementById('fleet-filter-company');
    if (ownership) ownership.value = '';
    if (license) license.value = '';
    if (company) company.value = ['IDEOL', 'DİKKAN', 'M.K.'].includes(sirket) ? sirket : '';
    window.applyOwnedFleetFilters();
};

window.applyOwnedFleetFilters = function (scope = 'ÖZMAL') {
    const prefix = scope === 'TAŞERON' ? 'contractor-' : '';
    const fleetElement = id => document.getElementById(prefix + id);
    const input = fleetElement('fleet-search-input');
    const normalizedQuery = String(input ? input.value : '').toLocaleLowerCase('tr-TR').trim();
    const ownership = fleetElement('fleet-filter-ownership')?.value || '';
    const driver = fleetElement('fleet-filter-driver')?.value || '';
    const company = fleetElement('fleet-filter-company')?.value || '';
    const vehicleClass = fleetElement('fleet-filter-class')?.value || '';
    const license = fleetElement('fleet-filter-license')?.value || '';
    const documentStatus = fleetElement('fleet-filter-document')?.value || '';
    let visibleRows = 0;

    document.querySelectorAll('#'+prefix+'arac-cards-grid [data-fleet-search], #'+prefix+'arac-list-tbody [data-fleet-search]').forEach(item => {
        const haystack = String(item.dataset.fleetSearch || '').toLocaleLowerCase('tr-TR');
        const matches = (!normalizedQuery || haystack.includes(normalizedQuery))
            && (!ownership || item.dataset.fleetOwnership === ownership)
            && (!driver || item.dataset.fleetDriver === driver)
            && (!company || item.dataset.fleetCompany === company)
            && (!vehicleClass || item.dataset.fleetClass === vehicleClass)
            && (!license || item.dataset.fleetLicense === license)
            && (!documentStatus || item.dataset.fleetDocument === documentStatus);
        item.hidden = !matches;
        if (matches && item.closest('#'+prefix+'arac-list-tbody')) visibleRows += 1;
    });

    const visibleCount = fleetElement('fleet-visible-count');
    if (visibleCount) visibleCount.textContent = String(visibleRows);
};

window.filterOwnedFleetSearch = function (value, scope = 'ÖZMAL') {
    const prefix = scope === 'TAŞERON' ? 'contractor-' : '';
    const fleetElement = id => document.getElementById(prefix + id);
    const input = fleetElement('fleet-search-input');
    if (input && input.value !== String(value || '')) input.value = String(value || '');
    window.applyOwnedFleetFilters(scope);
};

window.resetOwnedFleetFilters = function (scope = 'ÖZMAL') {
    const prefix = scope === 'TAŞERON' ? 'contractor-' : '';
    const fleetElement = id => document.getElementById(prefix + id);
    ['fleet-search-input', 'fleet-filter-ownership', 'fleet-filter-driver', 'fleet-filter-company', 'fleet-filter-class', 'fleet-filter-license', 'fleet-filter-document'].forEach(id => {
        const control = fleetElement(id);
        if (control) control.value = '';
    });
    window.applyOwnedFleetFilters(scope);
};

window.applyFleetDriverFilters = function () {
    const query = String(document.getElementById('fleet-driver-search-input')?.value || '').toLocaleLowerCase('tr-TR').trim();
    const company = document.getElementById('fleet-driver-filter-company')?.value || '';
    const assignment = document.getElementById('fleet-driver-filter-assignment')?.value || '';
    const insurance = document.getElementById('fleet-driver-filter-insurance')?.value || '';
    let visibleRows = 0;

    document.querySelectorAll('#sofor-cards-grid [data-fleet-driver-search], #sofor-list-tbody [data-fleet-driver-search]').forEach(item => {
        const haystack = String(item.dataset.fleetDriverSearch || '').toLocaleLowerCase('tr-TR');
        const matches = (!query || haystack.includes(query))
            && (!company || item.dataset.fleetDriverCompany === company)
            && (!assignment || item.dataset.fleetDriverAssignment === assignment)
            && (!insurance || item.dataset.fleetDriverInsurance === insurance);
        item.hidden = !matches;
        if (matches && item.closest('#sofor-list-tbody')) visibleRows += 1;
    });

    const count = document.getElementById('fleet-driver-visible-count');
    if (count) count.textContent = String(visibleRows);
};

window.resetFleetDriverFilters = function () {
    ['fleet-driver-search-input', 'fleet-driver-filter-company', 'fleet-driver-filter-assignment', 'fleet-driver-filter-insurance'].forEach(id => {
        const control = document.getElementById(id);
        if (control) control.value = '';
    });
    window.applyFleetDriverFilters();
};

window.applyCizelgeSearch = function () {
    const query = String(document.getElementById('cizelge-search-input')?.value || '').toLocaleLowerCase('tr-TR').trim();
    let visibleRows = 0;
    document.querySelectorAll('#cizelge-tbody [data-cizelge-search]').forEach(row => {
        const haystack = String(row.dataset.cizelgeSearch || '').toLocaleLowerCase('tr-TR');
        const matches = !query || haystack.includes(query);
        row.hidden = !matches;
        if (matches) visibleRows += 1;
    });
    const count = document.getElementById('cizelge-visible-count');
    if (count) count.textContent = String(visibleRows);
};

window.filterSoforler = function (sirket) {
    ['hepsi', 'ideol', 'mk', 'dikkan'].forEach(key => {
        const btn = document.getElementById(`filter-sofor-btn-${key}`);
        if (btn) {
            btn.classList.remove('bg-blue-500', 'bg-orange-500', 'bg-red-500', 'bg-emerald-500', 'text-white');
            btn.classList.add('hover:bg-white/10');
        }
    });

    const activeKey = sirket === 'IDEOL' ? 'ideol' : (sirket === 'DİKKAN' ? 'dikkan' : (sirket === 'M.K.' ? 'mk' : 'hepsi'));
    ['hepsi', 'ideol', 'dikkan', 'mk'].forEach(key => {
        const personnelButton = document.getElementById(`personnel-filter-btn-${key}`);
        if (personnelButton) personnelButton.classList.toggle('is-active', key === activeKey);
    });
    const btn = document.getElementById(`filter-sofor-btn-${activeKey}`);
    if (btn) {
        const bgClass = sirket === 'IDEOL' ? 'bg-orange-500' : (sirket === 'DİKKAN' ? 'bg-violet-500' : (sirket === 'M.K.' ? 'bg-red-500' : 'bg-blue-500'));
        btn.classList.add(bgClass, 'text-white');
        btn.classList.remove('hover:bg-white/10');
    }

    if (typeof fetchSoforler === 'function') fetchSoforler(sirket);
};

window.toggleViewMode = function (module, mode, colorClass) {
    const gridBtn = document.getElementById(`btn-${module}-grid`);
    const listBtn = document.getElementById(`btn-${module}-list`);
    const gridContainer = document.getElementById(`${module}-cards-grid`);
    const listContainer = document.getElementById(`${module}-list-container`);

    if (!gridContainer || !listContainer) return;
    const viewSurface = gridContainer.closest('.fleet-surface');
    if (viewSurface) viewSurface.dataset.viewMode = mode;

    if (mode === 'grid') {
        gridBtn.classList.add(colorClass, 'text-white');
        gridBtn.classList.remove('bg-white/5', 'text-gray-400', 'hover:bg-white/10');
        listBtn.classList.add('bg-white/5', 'text-gray-400', 'hover:bg-white/10');
        listBtn.classList.remove(colorClass, 'text-white');

        gridContainer.classList.remove('hidden');
        listContainer.classList.add('hidden');
    } else {
        listBtn.classList.add(colorClass, 'text-white');
        listBtn.classList.remove('bg-white/5', 'text-gray-400', 'hover:bg-white/10');
        gridBtn.classList.add('bg-white/5', 'text-gray-400', 'hover:bg-white/10');
        gridBtn.classList.remove(colorClass, 'text-white');

        listContainer.classList.remove('hidden');
        gridContainer.classList.add('hidden');
    }
};

/* === TABLO SIRALAMA (TABLE SORTING) MANTIĞI === */
window.makeTableSortable = function(tableIdOrElem) {
    const table = typeof tableIdOrElem === 'string' ? document.getElementById(tableIdOrElem) : tableIdOrElem;
    if (!table) return;
    
    const headers = table.querySelectorAll('thead th');
    const tbody = table.querySelector('tbody');
    if (!tbody) return;

    // Her başlık için
    headers.forEach((header, index) => {
        // Zaten eklenmişse ekleme
        if (header.classList.contains('sortable-header-added')) return;
        if (header.classList.contains('no-sort')) return;

        header.classList.add('sortable-header-added');
        header.style.cursor = 'pointer';
        header.classList.add('hover:bg-white/5', 'transition-colors', 'select-none', 'relative');
        header.title = "Sıralamak için tıklayın";

        // İkon container ekle
        let iconSpan = document.createElement('span');
        iconSpan.className = "sort-icon ml-1 opacity-40 text-[9px] inline-block";
        iconSpan.innerHTML = '↕';
        header.appendChild(iconSpan);

        // Tıklama event'i
        header.addEventListener('click', () => {
            // Yönü belirle (asc -> desc -> asc)
            const isAsc = header.getAttribute('data-sort-dir') !== 'asc';
            
            // Tüm başlıklardan ikon durumunu temizle
            headers.forEach(th => {
                th.setAttribute('data-sort-dir', '');
                const ic = th.querySelector('.sort-icon');
                if(ic) { ic.innerHTML = '↕'; ic.classList.remove('text-orange-400', 'opacity-100'); ic.classList.add('opacity-40'); }
            });

            // Tıklananı ayarla
            header.setAttribute('data-sort-dir', isAsc ? 'asc' : 'desc');
            const activeIcon = header.querySelector('.sort-icon');
            if (activeIcon) {
                activeIcon.innerHTML = isAsc ? '↑' : '↓';
                activeIcon.classList.remove('opacity-40');
                activeIcon.classList.add('text-orange-400', 'opacity-100');
            }

            // Satırları çek
            const rowsArray = Array.from(tbody.querySelectorAll('tr'));
            
            // Yükleniyor veya boş satırlarını atla (tek td olan satırlar genellikle)
            const validRows = rowsArray.filter(row => row.cells.length > 1);
            const emptyRows = rowsArray.filter(row => row.cells.length <= 1);

            validRows.sort((rowA, rowB) => {
                // Sütun indeksindeki hücre verisini al
                const cellA = rowA.cells[index]?.innerText?.trim() || '';
                const cellB = rowB.cells[index]?.innerText?.trim() || '';

                // Tip kontrolü (Para birimi, Sayı veya Tarih mi?)
                let valA = parseCellValue(cellA);
                let valB = parseCellValue(cellB);

                if (valA < valB) return isAsc ? -1 : 1;
                if (valA > valB) return isAsc ? 1 : -1;
                return 0;
            });

            // Tbody'yi temizle ve yeni sıraya göre ekle
            tbody.innerHTML = '';
            validRows.forEach(row => tbody.appendChild(row));
            emptyRows.forEach(row => tbody.appendChild(row)); // Hata/Boş mesajını en sona koy
        });
    });
};

function parseCellValue(str) {
    if (!str) return '';
    
    // 1. Para birimi veya Noktalı/Virgüllü sayı kontrolü (örn: 1.500,00 ₺ -> 1500.00)
    // TL, ₺, USD gibi sembolleri at
    const currencyMatch = str.match(/^[\d\.\,\-]+\s*(\u20BA|TL|USD|EUR)?$/);
    if (currencyMatch || str.includes('₺')) {
        let clean = str.replace(/[\u20BAa-zA-Z\s]/g, ''); // Harfleri, boşlukları ve ₺ at
        // Eğer format 1.500,00 ise:
        if (clean.includes(',') && clean.includes('.')) {
            // Noktaları (binlik ayracı) sil, virgülü noktaya çevir
            clean = clean.replace(/\./g, '').replace(',', '.');
        } else if (clean.includes(',')) {
            // Sadece virgül varsa ondalık olabilir (1500,00 -> 1500.00)
            clean = clean.replace(',', '.');
        }
        const num = parseFloat(clean);
        if (!isNaN(num)) return num;
    }

    // 2. Basit Sayı kontrolü
    if (/^\d+$/.test(str)) {
        return parseInt(str, 10);
    }

    // 3. Tarih kontrolü (GG.AA.YYYY veya YYYY-AA-GG)
    // 30.03.2024 -> 2024-03-30
    if (/^\d{2}\.\d{2}\.\d{4}$/.test(str)) {
        const parts = str.split('.');
        const dateObj = new Date(parts[2], parts[1] - 1, parts[0]);
        if (!isNaN(dateObj.getTime())) return dateObj.getTime();
    }
    const possibleDate = new Date(str);
    if (str.includes('-') && !isNaN(possibleDate.getTime())) {
        return possibleDate.getTime();
    }

    // 4. Standart metin
    return str.toLowerCase();
}

/* === 6. Özmal Çizelge Yazdırma Fonksiyonu === */
window.printOzmalCizelge = function() {
    const branding = window.CompanyBranding;
    const tbody = document.getElementById('cizelge-tbody');
    if (!tbody || tbody.querySelectorAll('tr').length === 0) {
        alert("Yazdırılacak veri bulunamadı.");
        return;
    }
    
    const firstTd = tbody.querySelector('td');
    if (firstTd && firstTd.colSpan >= 7) {
        alert("Tablo boş veya henüz yükleniyor.");
        return;
    }

    const rows = tbody.querySelectorAll('tr');
    
    // Satır sayısına göre %100 dinamik zoom hesapla (ortalama 22 satır tam sığar kabul ediyoruz, 28'de taşıyordu)
    const rowCount = rows.length;
    const dynamicZoom = rowCount > 0 ? Math.min(1.0, 22 / rowCount).toFixed(2) : 1.0;

    let printHtml = `
    <html>
    <head>
        <title>${branding.getBrowserTitle('Özmal Çizelge Raporu')}</title>
        ${branding.getFaviconLink()}
        <style>
            ${branding.getPrintStyles()}
            @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800;900&display=swap');
            
            /* Tarayıcı kenar boşluklarını ve başlık/altbilgileri yoksaymak için SIFIR MARGIN */
            @page { size: A4 landscape; margin: 0; }
            
            body { 
                font-family: 'Inter', sans-serif; 
                margin: 0; padding: 4mm 6mm; 
                color: #0f172a; background: #fff; 
                zoom: ${dynamicZoom}; 
                -webkit-print-color-adjust: exact !important; 
                print-color-adjust: exact !important; 
            }
            
            .header { 
                display: flex; justify-content: space-between; align-items: flex-end; 
                margin-bottom: 4px; border-bottom: 4px solid #f97316; padding-bottom: 4px; 
            }
            .title { font-size: 20px; font-weight: 900; color: #0f172a; margin: 0; letter-spacing: -0.5px; }
            .subtitle { font-size: 10px; color: #64748b; margin-top: 2px; font-weight: 600; text-transform: uppercase; letter-spacing: 1px; }
            
            table { 
                width: 100%; border-collapse: collapse; margin-top: 2px; 
                border-radius: 8px; overflow: hidden; box-shadow: 0 0 0 1px #e2e8f0; 
            }
            
            th, td { 
                padding: 4px 6px; text-align: left; line-height: 1.1; 
                border-bottom: 1px solid #e2e8f0; 
            }
            tr:last-child td { border-bottom: none; }
            
            th { 
                background: #f8fafc; color: #475569; font-weight: 900; 
                text-transform: uppercase; font-size: 10px; letter-spacing: 0.5px; 
                border-bottom: 2px solid #cbd5e1;
            }
            
            tr:nth-child(even) { background-color: #f8fafc; }
            tr:nth-child(odd) { background-color: #ffffff; }
            
            .date-cell { text-align: center; font-weight: 900; font-size: 13px; color: #0f172a; }
            
            /* Modern Badges */
            .badge { 
                display: inline-flex; align-items: center; justify-content: center; 
                font-size: 10px; font-weight: 900; padding: 3px 6px; 
                border-radius: 6px; margin-left: 6px; letter-spacing: 0.5px; 
            }
            .badge-expired { background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5; }
            .badge-soon { background: #fefce8; color: #a16207; border: 1px solid #fde047; }
            
            .expired-cell { background-color: #fef2f2 !important; }
            .soon-cell { background-color: #fefce8 !important; }
            
            @media print {
                .no-print { display: none !important; }
            }
        </style>
    </head>
    <body>
        <div class="print-container">
            <div class="no-print" style="margin-bottom: 15px; text-align: right;">
                <button onclick="window.print()" style="padding: 8px 20px; background: #ea580c; color: white; border: none; border-radius: 6px; cursor: pointer; font-weight: bold; box-shadow: 0 4px 6px -1px rgba(234, 88, 12, 0.2);">Yazdır</button>
            </div>
        ${branding.getPrintHeader({ title: 'Özmal Araç Evrak Çizelgesi', subtitle: 'Çıktı Tarihi: ' + new Date().toLocaleDateString('tr-TR') + ' ' + new Date().toLocaleTimeString('tr-TR', {hour: '2-digit', minute:'2-digit'}) })}
        <table>
            <thead>
                <tr>
                    <th style="width: 3%; text-align: center;">#</th>
                    <th style="width: 14%;">🏢 Hesap Adı</th>
                    <th style="width: 8%;">🚗 Plaka</th>
                    <th style="width: 11%;">🏷️ Marka / Model</th>
                    <th class="date-cell" style="width: 16%;">🛡️ Trafik Sigortası</th>
                    <th class="date-cell" style="width: 16%;">💺 Koltuk Sigortası</th>
                    <th class="date-cell" style="width: 16%;">🛡️ Kasko</th>
                    <th class="date-cell" style="width: 16%;">🔧 Vize Tarihi</th>
                </tr>
            </thead>
            <tbody>
    `;

    const today = new Date();
    today.setHours(0,0,0,0);
    
    const formatDateStr = (dateString) => {
        if (!dateString) return { text: '-', class: '' };
        const d = new Date(dateString);
        if (isNaN(d.getTime())) return { text: '-', class: '' };
        
        const diff = Math.ceil((d - today) / 86400000);
        let cls = 'ok';
        let marker = '';
        if (diff < 0) { cls = 'expired-cell'; marker = ' <span class="badge badge-expired">🚨 SÜRESİ DOLDU</span>'; }
        else if (diff <= 30) { cls = 'soon-cell'; marker = ' <span class="badge badge-soon">⚠️ YAKLAŞTI</span>'; }
        
        return { 
            text: d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }) + marker,
            class: cls 
        };
    };

    let count = 1;
    rows.forEach(row => {
        const tds = row.querySelectorAll('td');
        if (tds.length < 7) return;

        const sirket = tds[0].innerText.trim();
        const plaka = tds[1].innerText.trim();
        const marka = tds[2].innerText.trim();
        
        const getInputValue = (td) => {
            const input = td.querySelector('input[type="date"]');
            return input ? input.value : null;
        };

        const trafik = formatDateStr(getInputValue(tds[3]));
        const koltuk = formatDateStr(getInputValue(tds[4]));
        const kasko = formatDateStr(getInputValue(tds[5]));
        const vize = formatDateStr(getInputValue(tds[6]));

        printHtml += `
            <tr>
                <td style="text-align: center; color: #94a3b8; font-weight: 900; font-size: 10px;">${count++}</td>
                <td style="font-weight: 900; color: #1e293b; font-size: 12px; letter-spacing: -0.5px;">${window.CompanyBranding.companyDisplayName(sirket)}</td>
                <td style="font-size: 14px; font-weight: 900; color: #f97316; letter-spacing: -0.5px;">${plaka}</td>
                <td style="color: #64748b; font-weight: 800; font-size: 11px;">${marka}</td>
                <td class="date-cell ${trafik.class}">${trafik.text}</td>
                <td class="date-cell ${koltuk.class}">${koltuk.text}</td>
                <td class="date-cell ${kasko.class}">${kasko.text}</td>
                <td class="date-cell ${vize.class}">${vize.text}</td>
            </tr>
        `;
    });

    printHtml += `
            </tbody>
        </table>
        <div style="margin-top: 10px; font-size: 8px; color: #94a3b8; text-align: center; border-top: 1px dashed #cbd5e1; padding-top: 6px;">
            Toplam ${count - 1} kayıt listelenmiştir.
        </div>
        ${branding.getPrintFooter()}
        </div> <!-- end .print-container -->
    </body>
    </html>
    `;

    const printWin = window.open('', '', 'width=1100,height=800');
    printWin.document.open();
    printWin.document.write(printHtml);
    printWin.document.close();
    
    setTimeout(() => {
        printWin.focus();
    }, 500);
};

// Keep existing field IDs and save handlers while presenting a compact entry form.
function simplifyEntryForm(title, body) {
    const definitions = {
        'Yeni Cari Hesap': {basic:['cari-unvan','cari-tur','cari-telefon'], extra:['cari-dinamik-alanlar']},
        'Yeni Bakım/Parça Kaydı': {prefix:'bakim', basic:['bakim-arac','bakim-tarih','bakim-tur','bakim-cari','bakim-aciklama','bakim-tutar','bakim-dinamik-alanlar'], extra:['bakim-km','bakim-dosya'], payment:['bakim-odeme-turu','bakim-kredi-karti-container','bakim-cari-hesap-container']},
        'Yeni Poliçe Kaydı': {prefix:'police', basic:['police-arac','police-tur','police-cari','police-baslangic','police-bitis','police-tutar'], extra:['police-dosya'], payment:['police-odeme-turu','police-taksit','police-kredi-karti-container','police-cari-hesap-container']}
    };
    const config = definitions[title];
    if (!config) return;
    const form = document.createElement('div'); form.className='basic-entry-form';
    function section(label, ids, collapsible) {
        const group=document.createElement(collapsible?'details':'section');
        const heading=document.createElement(collapsible?'summary':'h3'); heading.textContent=label; group.appendChild(heading);
        const grid=document.createElement('div');grid.className='basic-entry-grid';group.appendChild(grid);
        ids.forEach(id => {const element=body.querySelector('#'+id);if(element)grid.appendChild(element.matches('input,select,textarea')?element.parentElement:element);});
        form.appendChild(group);
    }
    section('Temel bilgiler',config.basic,false);
    if(config.payment)section('Ödeme durumu',config.payment,false);
    section('Belge ve ek bilgiler',config.extra,true);
    body.replaceChildren(form);
    if(config.prefix) {
        const prefix=config.prefix;
        const payment=body.querySelector('#'+prefix+'-odeme-turu');
        const labels={'VADELİ (Cariye Yaz)':'Henüz ödenmedi · cariye borç yaz','KREDİ KARTI':'Ödendi · kredi kartı','CARİ HESABI':'Ödendi · cari hesabından','NAKİT / HAVALE':'Ödendi · nakit / havale'};
        if(payment)Array.from(payment.options).forEach(option=>{option.textContent=labels[option.value]||option.textContent;});
        const summary=document.createElement('p');summary.className='basic-entry-summary';summary.setAttribute('aria-live','polite');form.appendChild(summary);
        const refresh=()=>{
            const amount=Number(body.querySelector('#'+prefix+'-tutar')?.value)||0;
            const cari=body.querySelector('#'+prefix+'-cari');
            const name=cari?.selectedOptions[0]?.textContent||'Seçilen cari';
            const deferred=payment?.value==='VADELİ (Cariye Yaz)';
            const text=name+' · '+amount.toLocaleString('tr-TR',{style:'currency',currency:'TRY'})+' · '+(deferred?'Ödenmedi; cari borcu oluşacak.':payment?.selectedOptions[0]?.textContent||'Ödeme yöntemi seçin.');
            if(summary.textContent!==text)summary.textContent=text;
        };
        form.addEventListener('input',refresh);form.addEventListener('change',refresh);
        const observer=new MutationObserver(refresh);observer.observe(form,{childList:true,subtree:true});
        // Observe only asynchronous option loading; detach before the next form opens.
        setTimeout(()=>observer.disconnect(),5000);refresh();
    }
}
