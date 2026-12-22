// ============================================================
// asm-hizli.js — HYP Hızlı İlerleme Paneli v1 (salt-okunur)
// İzlem/Tarama sayfalarını tespit eder ve panelde durumu gösterir.
// Sayfada hiçbir alanı değiştirmez ve hiçbir tuşa basmaz.
// ============================================================
(function () {
  'use strict';

  let _durum         = 'bekliyor';
  let _panelAcik     = false;
  let _mevcutSayfa   = null;

  // ── Hastalık kaydı ─────────────────────────────────────────
  const _hastaliklar = [];
  function hastalıkKaydet(tanim) { _hastaliklar.push(tanim); }

  // ── Sayfa adresi eşleşmeleri ───────────────────────────────
  const CONFIG_URLS = {
    'ht-ozet': /\/hipertansiyon\/?$/,
    'ht-anamnez': /\/hipertansiyon\/anamnez/,
    'ht-tetkik': /\/hipertansiyon\/tetkik/,
    'ht-ilac': /\/hipertansiyon\/ilac/,
    'ht-tani': /\/hipertansiyon\/tani/,
    'ht-yasamtarzi': /\/hipertansiyon\/yasamtarzi/,
    'astim-ozet': /\/astim\/?$/,
    'astim-fizik': /\/astim\/fizikmuayene/,
    'astim-anamnez': /\/astim\/anamnez/,
    'astim-ilac': /\/astim\/ilac/,
    'astim-nonfarmakolojik': /\/astim\/nonfarmakolojik/,
    'astim-yasamtarzi': /\/astim\/yasamtarzi/,
    'astim-tetkik': /\/astim\/tetkik/,
    'yasli-ozet': /\/yasli\/?$/,
    'yasli-anamnez': /\/yasli\/anamnezfizikmuayene/,
    'yasli-birincilgeriatrik': /\/yasli\/birincilgeriatrik/,
    'yasli-ilac': /\/yasli\/ilac/,
    'yasli-tetkik': /\/yasli\/tetkik/,
    'yasli-geneldurum': /\/yasli\/geneldurumdegerlendirme/,
    'osb-ozet': /\/osb\/?$/,
    'osb-risk': /\/osb\/riskdegerlendirme/,
    'koah-ozet': /\/koah\/?$/,
    'koah-anamnez': /\/koah\/anamnez/,
    'koah-fizik': /\/koah\/fizikmuayene/,
    'koah-evreleme': /\/koah\/evreleme/,
    'koah-tetkik': /\/koah\/tetkik/,
    'koah-ilac': /\/koah\/ilac/,
    'koah-nonfarmakolojik': /\/koah\/nonfarmakolojik/,
    'koah-yasamtarzi': /\/koah\/yasamtarzi/,
    'kvh-ozet': /\/kvh\/?$/,
    'kvh-anamnez': /\/kvh\/anamnez/,
    'kvh-medikalozgecmis': /\/kvh\/medikalozgecmis/,
    'kvh-tetkik': /\/kvh\/tetkik/,
    'kvh-hesaplama': /\/kvh\/hesaplama/,
    'diyabet-ozet': /\/diyabet\/?$/,
    'diyabet-anamnez': /\/diyabet\/anamnez/,
    'diyabet-glikoz': /\/diyabet\/glikoz/,
    'diyabet-risk': /\/diyabet\/risk/,
    'diyabet-tetkik': /\/diyabet\/tetkik/,
    'diyabet-tani': /\/diyabet\/tani/,
    'diyabet-yasamtarzi': /\/diyabet\/yasamtarzi/,
    'diyabet-hedef': /\/diyabet\/hedef/,
    'diyabet-ilac': /\/diyabet\/ilac/,
    'diyabet-konsultasyon': /\/diyabet\/konsultasyon/,
    'inme-ozet': /\/inme\/?$/,
    'inme-anamnez': /\/inme\/anamnez/,
    'inme-medikalozgecmis': /\/inme\/medikalozgecmis/,
    'inme-degerlendirme': /\/inme\/degerlendirme/,
    'inme-lipidhedefler': /\/inme\/lipid-hedefler/,
    'inme-komplikasyon': /\/inme\/komplikasyon/,
    'inme-sosyaluyum': /\/inme\/sosyaluyum/,
    'inme-tetkik': /\/inme\/tetkik/,
    'kah-ozet': /\/kah\/?$/,
    'kah-anamnez': /\/kah\/anamnez/,
    'kah-medikalozgecmis': /\/kah\/medikalozgecmis/,
    'kah-tetkik': /\/kah\/tetkik/,
    'kah-hedef': /\/kah\/hedef/,
    'kah-ilac': /\/kah\/ilac/,
    'kah-yasamtarzi': /\/kah\/yasamtarzi/,
    'kbh-ozet': /\/kbh\/?$/,
    'kbh-anamnez': /\/kbh\/anamnez/,
    'kbh-tetkik': /\/kbh\/tetkik/,
    'kbh-medikalozgecmis': /\/kbh\/medikalozgecmis/,
    'kbh-ilerlemehizi': /\/kbh\/ilerlemehizi/,
    'obezite-ozet': /\/obezite\/?$/,
    'obezite-anamnez': /\/obezite\/anamnez/,
    'obezite-oyku': /\/obezite\/oyku/,
    'obezite-ilac': /\/obezite\/ilac/,
    'obezite-tetkik': /\/obezite\/tetkik/,
    'obezite-eslikedenhastalik': /\/obezite\/eslikedenhastalik/,
    'obezite-yasamtarzi': /\/obezite\/yasamtarzi/,
    'genel-ozet-son': /\/ozet/,
  };

  // ── Sayfa tespiti — URL-keyed memoize ───────────────────────
  // _navObs her DOM mutation'ında _durumGuncelle(_sayfaTespit()) çağırıyor;
  // mutation çoğunda URL değişmediği için 10 hastalık × N regex tarama
  // boşa yapılıyordu. URL değişmedikçe aynı sonucu döndür → CPU kazancı.
  // İçerik bağımlı tespit'ler için fallback: URL değişmese de cache yoksa
  // tara. Cache invalidasyon: location.href !== _sayfaTespitSonURL.
  let _sayfaTespitSonURL = '';
  let _sayfaTespitSonSonuc = null;
  function _sayfaTespit() {
    const url = location.href;
    if (url === _sayfaTespitSonURL) return _sayfaTespitSonSonuc;
    let sonuc = null;
    for (const h of _hastaliklar) {
      for (const s of h.sayfalar) {
        const re = CONFIG_URLS[s.id];
        if (!re) continue;
        try {
          if (!re.test(url)) continue;
          if (typeof s.tespitIcerik === 'function' && !s.tespitIcerik(document)) continue;
          sonuc = { hastalik: h, sayfa: s };
          break;
        } catch (_) {}
      }
      if (sonuc) break;
    }
    _sayfaTespitSonURL = url;
    _sayfaTespitSonSonuc = sonuc;
    return sonuc;
  }

  function _durumGuncelle(eslesen) {
    const onceki = _mevcutSayfa;
    _mevcutSayfa = eslesen;
    if (!eslesen) {
      _durumAta('bekliyor');
      if (onceki) _panelAc(false);
      _hypKapatildi = false; // matched sayfalardan çıkıldı → tekrar kapatmaya izin ver
      return;
    }
    _durumAta('hazir');
    if (!onceki) _panelAc(true);
    // Hızlı panel aktif → HYP paneli açıksa kendi toggle'ı ile kapat (tek sefer)
    _hypPaneliniKapat();
  }

  function _durumAta(yeni) {
    _durum = yeni;
    _panelGuncelle();
  }

  // ── Hızlı panel aktifken HYP "Aylık Hedefler" paneli AÇIKSA, onu
  // kendi CSS class'ıyla (panel-acik) kapatır. Toggle butonu yerinde kalır
  // → kullanıcı isterse tekrar açabilir. Sentetik tıklama KULLANILMAZ;
  // panel görünürlüğü doğrudan class ile ayarlanır.
  // Tek sefer: kapattıktan sonra kullanıcı yeniden açarsa zorlamayız;
  // bayrak sayfadan çıkınca (eslesen=null) sıfırlanır.
  let _hypKapatildi = false;
  function _hypPaneliniKapat() {
    if (_hypKapatildi) return;
    _hypKapatildi = true; // eşzamanlı tick'ler birden fazla retry başlatmasın
    let deneme = 0;
    (function dene() {
      const panel = document.getElementById('asm-tarama-panel');
      if (panel) {
        if (panel.classList.contains('panel-acik')) {
          panel.classList.remove('panel-acik');
        }
        return; // panel bulundu (açıksa kapatıldı) — iş bitti
      }
      // HYP paneli geç oluşabilir → kısa retry (~6s)
      if (++deneme < 15) setTimeout(dene, 400);
    })();
  }

  // ── Spacer — body'nin layout-wrapper'dan bağımsız scroll alanı ──
  // body.paddingBottom sayfanın sabit-yükseklikli layout-wrapper'ını
  // etkilemiyor; bunun yerine body'e ek div ekliyoruz.
  // Kapalı: 28px (toggle görünür), Açık: tam panel yüksekliği.
  function _spacerGuncelle() {
    let sp = document.getElementById('asm-hizli-spacer');
    if (_dashboardMi()) { if (sp) sp.style.height = '0'; return; }
    if (!sp) {
      sp = document.createElement('div');
      sp.id = 'asm-hizli-spacer';
      sp.style.cssText = 'pointer-events:none;';
      document.body.appendChild(sp);
    }
    const panel = document.getElementById('asm-hizli-panel');
    sp.style.height = (_panelAcik ? (panel?.offsetHeight || 28) : 28) + 'px';
  }

  // ── Aç / Kapat ──────────────────────────────────────────────
  function _panelAc(ac) {
    _panelAcik = ac;
    const panel  = document.getElementById('asm-hizli-panel');
    const arrow  = document.getElementById('asm-hizli-toggle-arrow');
    if (panel) {
      panel.classList.toggle('acik', ac);
      if (ac) {
        // Açılırken transition bittikten sonra tam yüksekliği ölç
        const onEnd = () => {
          panel.removeEventListener('transitionend', onEnd);
          _spacerGuncelle();
        };
        panel.addEventListener('transitionend', onEnd);
      } else {
        // Kapanırken hemen 28px'e dön
        _spacerGuncelle();
      }
    }
    if (arrow) arrow.textContent = ac ? '▼' : '▲';
  }

  // ── Dashboard gizle ─────────────────────────────────────────
  function _dashboardMi() {
    return /hyp\.saglik\.gov\.tr\/(dashboard\/?)?$/.test(location.href) ||
           location.pathname === '/dashboard' || location.pathname === '/';
  }

  function _gorunurlukAyarla() {
    const panel = document.getElementById('asm-hizli-panel');
    if (panel) panel.style.display = _dashboardMi() ? 'none' : '';
    _spacerGuncelle();
  }

  // ── Panel konumlandırma (app-patient-dashboard'a hizala) ────
  let _konumTimer = null;

  function _konumAyarla() {
    const panel = document.getElementById('asm-hizli-panel');
    if (!panel || _dashboardMi()) return;

    const ref = document.querySelector('app-patient-dashboard')
             || document.querySelector('.layout-main')
             || document.querySelector('main');

    if (ref) {
      const r = ref.getBoundingClientRect();
      panel.style.left  = r.left + 'px';
      panel.style.width = r.width + 'px';
    } else {
      // Fallback: viewport'un %90'ı, ortalı
      const w = Math.min(window.innerWidth * 0.9, 1200);
      panel.style.left  = ((window.innerWidth - w) / 2) + 'px';
      panel.style.width = w + 'px';
    }
  }

  // ── Konum izleyici — referans+resize ────────────────────────
  // Panel kaldırıldığında resize listener ve ResizeObserver
  // bellek sızdırmasın diye referansları tutuyoruz.
  let _resizeObs = null;
  let _resizeHandler = null;
  function _konumIzle() {
    // ResizeObserver: referans div boyutu değişince yeniden hizala
    const ref = document.querySelector('app-patient-dashboard');
    if (ref && window.ResizeObserver) {
      _resizeObs = new ResizeObserver(() => {
        clearTimeout(_konumTimer);
        _konumTimer = setTimeout(_konumAyarla, 80);
      });
      _resizeObs.observe(ref);
    }
    _resizeHandler = () => {
      clearTimeout(_konumTimer);
      _konumTimer = setTimeout(_konumAyarla, 80);
    };
    window.addEventListener('resize', _resizeHandler);
  }

  // ── Navigasyon izle ─────────────────────────────────────────
  let _navTimer = null;
  let _navObs   = null;

  function _navBaslat() {
    if (_navObs) return;
    _navObs = new MutationObserver(() => {
      if (document.hidden) return; // perf: arka planda SPA mutasyonlarını işleme
      clearTimeout(_navTimer);
      _navTimer = setTimeout(() => {
        _gorunurlukAyarla();
        _konumAyarla();
        _durumGuncelle(_sayfaTespit());
      }, 400);
    });
    // Perf-4 (canlı SPA testi ile doğrulandı): HYP Angular kabuğunda
    // SPA navigasyonu div.layout-main İÇİNDE olur; bu düğüm geçişlerde
    // AYNI kalır (kimlik+bağlılık korunur → observer ölmez). body yerine
    // layout-main gözlemek nav/içerik değişimini yine yakalar ama bizim
    // body-seviyesi panellerimizin gürültüsünü dışlar (observer→kendi
    // DOM→observer geri besleme döngüsü kırılır). Bulunamazsa body fallback.
    _navObs.observe(document.querySelector('div.layout-main') || document.body, { childList: true, subtree: true });
    // Görünür olunca kaçırılan sayfa/nav değişikliğini bir kez uygula.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      _gorunurlukAyarla(); _konumAyarla(); _durumGuncelle(_sayfaTespit());
    });
    _gorunurlukAyarla();
    setTimeout(_konumAyarla, 300); // ilk render beklenir
    _durumGuncelle(_sayfaTespit());
    _konumIzle();
  }

  // ── Panel oluştur ───────────────────────────────────────────
  function panelOlustur() {
    if (document.getElementById('asm-hizli-panel')) return;

    const stil = document.createElement('style');
    stil.id = 'asm-hizli-stil';
    stil.textContent = `
      /* ── Panel kabuk — left/width JS tarafından ayarlanır ── */
      #asm-hizli-panel {
        position: fixed;
        bottom: 0;
        /* left + width: JS → app-patient-dashboard */
        transform: translateY(calc(100% - 28px));
        transition: transform 0.3s cubic-bezier(.4,0,.2,1);
        z-index: 9991;
        display: flex;
        flex-direction: column;
        font-family: 'Segoe UI', Arial, sans-serif;
        font-size: 13px;
        /* Arka plan yok — govde beyaz, toggle şeffaf görünür */
      }
      #asm-hizli-panel.acik {
        transform: translateY(0);
      }

      /* ── Toggle satır — 28px yüksek tam genişlik şerit ── */
      /* (ilk flex çocuğu; bottom:0+translateY(100%-28px) ile görünür) */
      #asm-hizli-toggle-row {
        height: 28px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: transparent;
      }

      /* ── Toggle butonu — 48×28, ortalı sekme ── */
      #asm-hizli-toggle-bar {
        width: 48px;
        height: 28px;
        border: none;
        border-radius: 8px 8px 0 0;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        cursor: pointer;
        padding: 0;
        transition: filter 0.15s;
        /* background: topbar rengi — JS atar */
      }
      #asm-hizli-toggle-bar:hover { filter: brightness(0.82); }
      #asm-hizli-toggle-arrow {
        color: #fff;
        font-size: 13px;
        pointer-events: none;
      }
      #asm-hizli-indiktor {
        width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0;
        background: #636e72; transition: background 0.3s;
        pointer-events: none;
      }
      #asm-hizli-indiktor.hazir    { background:#27ae60; box-shadow:0 0 5px #27ae60aa; }
      @keyframes _hizli-pulse {
        from { box-shadow:0 0 4px #2980b9; }
        to   { box-shadow:0 0 12px #2980b9; }
      }

      /* ── Govde — yatay düzen, kompakt ── */
      #asm-hizli-govde {
        padding: 10px 16px;
        display: flex;
        align-items: center;
        gap: 14px;
        background: #fff;
        border-radius: 10px 10px 0 0;
        box-shadow: 0 -4px 24px rgba(0,0,0,0.18);
        overflow: hidden;
      }

      /* Tespit kutusu */
      #asm-hizli-tespit {
        background: #f4f6fb;
        border-radius: 8px;
        padding: 7px 12px;
        display: flex;
        align-items: center;
        gap: 9px;
        flex: 1;
        min-width: 0;
      }
      #asm-hizli-tespit-ikon  { font-size: 18px; flex-shrink: 0; }
      #asm-hizli-tespit-metin { min-width: 0; }
      #asm-hizli-tespit-isim  {
        font-weight: 700; color: #1a2a4a; font-size: 13px;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      #asm-hizli-tespit-sayfa { font-size: 11px; color: #777; margin-top: 1px; }

    `;
    document.head.appendChild(stil);

    const panel = document.createElement('div');
    panel.id = 'asm-hizli-panel';
    panel.innerHTML = `
      <div id="asm-hizli-toggle-row">
        <button id="asm-hizli-toggle-bar">
          <span id="asm-hizli-indiktor"></span>
          <span id="asm-hizli-toggle-arrow">▲</span>
        </button>
      </div>
      <div id="asm-hizli-govde">
        <div id="asm-hizli-tespit">
          <span id="asm-hizli-tespit-ikon">⚕</span>
          <div id="asm-hizli-tespit-metin">
            <div id="asm-hizli-tespit-isim">Sayfa tanınmadı</div>
            <div id="asm-hizli-tespit-sayfa">İzlem veya tarama sayfasına gidin</div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(panel);

    document.getElementById('asm-hizli-toggle-row')
      .addEventListener('click', () => _panelAc(!_panelAcik));

    // ── Topbar rengi → toggle bar (HYP toggle ile aynı mekanizma) ──
    let _sonRenk = '';
    const _renkUygula = () => {
      if (document.hidden) return; // perf: arka planda getComputedStyle yapma
      const tb = document.querySelector('.topbar-right');
      if (!tb) return;
      let renk = getComputedStyle(tb).backgroundColor;
      if (!renk || renk === 'rgba(0, 0, 0, 0)') {
        const m = getComputedStyle(tb).backgroundImage.match(/rgb[a]?\([^)]+\)/);
        if (m) renk = m[0];
      }
      if (!renk || renk === 'rgba(0, 0, 0, 0)' || renk === _sonRenk) return;
      _sonRenk = renk;
      let s = document.getElementById('_asm-hrs');
      if (!s) {
        s = document.createElement('style');
        s.id = '_asm-hrs';
        document.head.appendChild(s);
      }
      s.textContent = `#asm-hizli-toggle-bar { background: ${renk} !important; }`;
    };
    _renkUygula();
    // C2: renk nadiren değişir (yalnızca tema/route geçişi). Sürekli 2sn
    // interval'da getComputedStyle çağırmak yerine 10sn'lik düşük frekanslı
    // fallback + visibilitychange + transitionend (Angular animasyonu
    // bitince) ile event-driven yaklaşım. Hidden-guard CPU tasarrufu sürer.
    setInterval(_renkUygula, 10000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) _renkUygula(); });
    document.addEventListener('transitionend', (e) => {
      // Topbar veya alt elementleri renk geçişi bitince yeniden ölç
      if (e.target?.closest?.('.topbar')) _renkUygula();
    }, true);

    if (_dashboardMi()) panel.style.display = 'none';

    _panelGuncelle();
    _spacerGuncelle(); // ilk yüklemede 28px spacer uygula
  }

  // ── Panel UI güncelle ───────────────────────────────────────
  function _panelGuncelle() {
    const indiktor      = document.getElementById('asm-hizli-indiktor');
    const tespiIsim     = document.getElementById('asm-hizli-tespit-isim');
    const tespiSayfa    = document.getElementById('asm-hizli-tespit-sayfa');
    const tespiIkon     = document.getElementById('asm-hizli-tespit-ikon');
    if (!indiktor) return;

    indiktor.className = '';

    if (_durum === 'bekliyor' || !_mevcutSayfa) {
      tespiIsim.textContent   = 'Sayfa tanınmadı';
      tespiSayfa.textContent  = 'İzlem veya tarama sayfasına gidin';
      tespiIkon.textContent   = '⚕';
      return;
    }

    const { hastalik, sayfa } = _mevcutSayfa;
    tespiIsim.textContent   = hastalik.isim;
    tespiSayfa.textContent  = sayfa.aciklama || sayfa.id;
    tespiIkon.textContent   = hastalik.ikon || '⚕';

    // Tanınan her sayfada "hazir" göstergesi (yeşil).
    indiktor.className = 'hazir';
  }

  function _baslat() {
    panelOlustur();
    _navBaslat();
  }

  window.__hypHizliKaydet = hastalıkKaydet;

  // ════════════════════════════════════════════════════════════
  // HİPERTANSİYON
  // ════════════════════════════════════════════════════════════
  hastalıkKaydet({
    id:   'ht',
    isim: 'Hipertansiyon',
    ikon: '🩺',
    sayfalar: [
      { id: 'ht-ozet',        aciklama: 'Özet' },
      { id: 'ht-anamnez',     aciklama: 'Anamnez' },
      { id: 'ht-tetkik',      aciklama: 'Tetkik' },
      { id: 'ht-ilac',        aciklama: 'İlaç' },
      { id: 'ht-tani',        aciklama: 'Tanı' },
      { id: 'ht-yasamtarzi',  aciklama: 'Yaşam Tarzı' },
    ] // sayfalar
  });

  // ── ASTIM İZLEMİ ─────────────────────────────────────────────
  hastalıkKaydet({
    id:   'astim',
    isim: 'Astım',
    ikon: '🫁',
    sayfalar: [
      { id: 'astim-ozet',            aciklama: 'Özet' },
      { id: 'astim-fizik',           aciklama: 'Fizik Muayene' },
      { id: 'astim-anamnez',         aciklama: 'Anamnez' },
      { id: 'astim-ilac',            aciklama: 'İlaç' },
      { id: 'astim-nonfarmakolojik', aciklama: 'İlaç Dışı Tedavi' },
      { id: 'astim-yasamtarzi',      aciklama: 'Yaşam Tarzı' },
      { id: 'astim-tetkik',          aciklama: 'Tetkik' },
    ] // sayfalar
  });

  // ── YAŞLI DEĞERLENDİRME İZLEMİ ──────────────────────────────
  hastalıkKaydet({
    id:   'yasli',
    isim: 'Yaşlı Değerlendirme',
    ikon: '🧓',
    sayfalar: [
      { id: 'yasli-ozet',             aciklama: 'Özet' },
      { id: 'yasli-anamnez',          aciklama: 'Anamnez' },
      { id: 'yasli-birincilgeriatrik', aciklama: 'Geriatrik Değerlendirme' },
      { id: 'yasli-ilac',             aciklama: 'İlaç' },
      { id: 'yasli-tetkik',           aciklama: 'Tetkik' },
      { id: 'yasli-geneldurum',       aciklama: 'Genel Durum' },
    ] // sayfalar
  });

  // ── OTİZM (OSB) TARAMASI ────────────────────────────────────
  hastalıkKaydet({
    id:   'osb',
    isim: 'Otizm Taraması',
    ikon: '🧩',
    sayfalar: [
      { id: 'osb-ozet', aciklama: 'Özet' },
      { id: 'osb-risk', aciklama: 'Risk Değerlendirme' },
    ] // sayfalar
  });

  // ── KOAH İZLEMİ ─────────────────────────────────────────────
  hastalıkKaydet({
    id:   'koah',
    isim: 'KOAH',
    ikon: '🌬️',
    sayfalar: [
      { id: 'koah-ozet',            aciklama: 'Özet' },
      { id: 'koah-anamnez',         aciklama: 'Anamnez' },
      { id: 'koah-fizik',           aciklama: 'Fizik Muayene' },
      { id: 'koah-evreleme',        aciklama: 'Evreleme' },
      { id: 'koah-tetkik',          aciklama: 'Tetkik' },
      { id: 'koah-ilac',            aciklama: 'İlaç' },
      { id: 'koah-nonfarmakolojik', aciklama: 'İlaç Dışı Tedavi' },
      { id: 'koah-yasamtarzi',      aciklama: 'Yaşam Tarzı' },
    ] // sayfalar
  });

  // ── KVH (Kardiyovasküler Hastalık) ──────────────────────────
  hastalıkKaydet({
    id:   'kvh',
    isim: 'Kardiyovasküler Hastalık',
    ikon: '💗',
    sayfalar: [
      { id: 'kvh-ozet',            aciklama: 'Özet' },
      { id: 'kvh-anamnez',         aciklama: 'Anamnez' },
      { id: 'kvh-medikalozgecmis', aciklama: 'Tıbbi Özgeçmiş' },
      { id: 'kvh-tetkik',          aciklama: 'Tetkik' },
      { id: 'kvh-hesaplama',       aciklama: 'Risk Hesaplama' },
      { id: 'kvh-tani',            aciklama: 'Tanı' },
      { id: 'kvh-hedef',           aciklama: 'Hedefler' },
      { id: 'kvh-yasamtarzi',      aciklama: 'Yaşam Tarzı' },
    ] // sayfalar
  });

  // ── DİYABET ─────────────────────────────────────────────────
  hastalıkKaydet({
    id:   'diyabet',
    isim: 'Diyabet',
    ikon: '🩸',
    sayfalar: [
      { id: 'diyabet-ozet',         aciklama: 'Özet' },
      { id: 'diyabet-anamnez',      aciklama: 'Anamnez' },
      { id: 'diyabet-glikoz',       aciklama: 'Glikoz' },
      { id: 'diyabet-risk',         aciklama: 'Risk Değerlendirme' },
      { id: 'diyabet-tetkik',       aciklama: 'Tetkik' },
      { id: 'diyabet-tani',         aciklama: 'Tanı' },
      { id: 'diyabet-yasamtarzi',   aciklama: 'Yaşam Tarzı' },
      { id: 'diyabet-hedef',        aciklama: 'Hedefler' },
      { id: 'diyabet-ilac',         aciklama: 'İlaç' },
      { id: 'diyabet-konsultasyon', aciklama: 'Konsültasyon' },
    ] // sayfalar
  });

  // ── İNME İZLEMİ ─────────────────────────────────────────────
  hastalıkKaydet({
    id:   'inme',
    isim: 'İnme',
    ikon: '🧠',
    sayfalar: [
      { id: 'inme-ozet',            aciklama: 'Özet' },
      { id: 'inme-anamnez',         aciklama: 'Anamnez' },
      { id: 'inme-medikalozgecmis', aciklama: 'Tıbbi Özgeçmiş' },
      { id: 'inme-degerlendirme',   aciklama: 'Değerlendirme' },
      { id: 'inme-lipidhedefler',   aciklama: 'Lipid Hedefleri' },
      { id: 'inme-komplikasyon',    aciklama: 'Komplikasyon' },
      { id: 'inme-sosyaluyum',      aciklama: 'Sosyal Uyum' },
      { id: 'inme-tetkik',          aciklama: 'Tetkik' },
    ] // sayfalar
  });

  // ── KAH (Koroner Arter Hastalığı) İZLEMİ ────────────────────
  hastalıkKaydet({
    id:   'kah',
    isim: 'Koroner Arter Hastalığı',
    ikon: '❤️',
    sayfalar: [
      { id: 'kah-ozet',            aciklama: 'Özet' },
      { id: 'kah-anamnez',         aciklama: 'Anamnez' },
      { id: 'kah-medikalozgecmis', aciklama: 'Tıbbi Özgeçmiş' },
      { id: 'kah-tetkik',          aciklama: 'Tetkik' },
      { id: 'kah-hedef',           aciklama: 'Hedefler' },
      { id: 'kah-ilac',            aciklama: 'İlaç' },
      { id: 'kah-yasamtarzi',      aciklama: 'Yaşam Tarzı' },
    ] // sayfalar
  });

  // ── KBH (Kronik Böbrek Hastalığı) İZLEMİ ────────────────────
  hastalıkKaydet({
    id:   'kbh',
    isim: 'Kronik Böbrek Hastalığı',
    ikon: '🫘',
    sayfalar: [
      { id: 'kbh-ozet',            aciklama: 'Özet' },
      { id: 'kbh-anamnez',         aciklama: 'Anamnez' },
      { id: 'kbh-tetkik',          aciklama: 'Tetkik' },
      { id: 'kbh-medikalozgecmis', aciklama: 'Tıbbi Özgeçmiş' },
      { id: 'kbh-ilerlemehizi',    aciklama: 'İlerleme Hızı' },
    ] // sayfalar
  });

  // ── OBEZİTE ─────────────────────────────────────────────────
  hastalıkKaydet({
    id:   'obezite',
    isim: 'Obezite',
    ikon: '⚖️',
    sayfalar: [
      { id: 'obezite-ozet',              aciklama: 'Özet' },
      { id: 'obezite-anamnez',           aciklama: 'Anamnez' },
      { id: 'obezite-oyku',              aciklama: 'Öykü' },
      { id: 'obezite-ilac',              aciklama: 'İlaç' },
      { id: 'obezite-tetkik',            aciklama: 'Tetkik' },
      { id: 'obezite-eslikedenhastalik', aciklama: 'Eşlik Eden Hastalık' },
      { id: 'obezite-yasamtarzi',        aciklama: 'Yaşam Tarzı' },
    ] // sayfalar
  });

  // ════════════════════════════════════════════════════════════
  // GENEL — Tarama/İzlem Sonlandırma
  // ────────────────────────────────────────────────────────────
  // /ozet URL'i tüm hastalıklarda aynı şekilde geliyor (hastalık prefix'i
  // YOK). Bu yüzden hastalıktan bağımsız bir "Genel" kart olarak tanımlı.
  // Kart başlığı "Tarama / İzlem Sonlandırma", ikon: 🏁 (bitiş bayrağı).
  // ════════════════════════════════════════════════════════════
  hastalıkKaydet({
    id:   'genel',
    isim: 'Tarama / İzlem Sonlandırma',
    ikon: '🏁',
    sayfalar: [
      { id: 'genel-ozet-son', aciklama: 'Özet Bilgiler' },
    ]
  });

  _baslat();
})();
