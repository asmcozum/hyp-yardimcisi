// ============================================================
// hyp-content.js — HYP Hastalık Yönetimi Platformu
//
// VERİ KAYNAĞI: "Takip İşlemi İstatistikleri" (tab id=5)
// BİRİM EŞLEŞTİRME: p-select'ten seçili birim okunur,
//   SINA'daki birim numarasıyla eşleştirilir
// ============================================================

(function () {
  'use strict';

  // ---- Panel genişliği (ayardan okunur, domOlustur öncesi set edilir) ----
  let _panelGenislik = 360;

  // ---- Seçili ay/yil ----
  let _seciliAy  = new Date().getMonth();
  let _seciliYil = new Date().getFullYear();

  // ---- Header açma kancası — baslat() auth durumunu öğrenince çağırır ----
  let _headerAcFn = null;

  // ---- Tarama/İzlem eşik ayarları (alt/üst yüzde) ----
  // SALT GÖRSEL: rozet "Kalan min.(%X)" + kart rengi + özet renkleri.
  // Hedef hesabı (background.js) bu eşikleri BİLMEZ — hedef/yapılan değişmez.
  // settings.html'de düzenlenir → chrome.storage.local hypAyarlar.esikler
  const VARSAYILAN_ESIKLER = {
    'HİPERTANSİYON TARAMASI':     { alt: 70, ust: 90 },
    'HİPERTANSİYON İZLEM':        { alt: 50, ust: 90 },
    'DİYABET TARAMASI':           { alt: 70, ust: 90 },
    'DİYABET İZLEMİ':             { alt: 50, ust: 90 },
    'KVR TARAMASI':               { alt: 70, ust: 90 },
    'KVR İZLEMİ':                 { alt: 50, ust: 90 },
    'OBEZİTE TARAMASI':           { alt: 70, ust: 90 },
    'OBEZİTE İZLEMİ':             { alt: 50, ust: 90 },
    'YAŞLI SAĞLIĞI İZLEMİ':       { alt: 50, ust: 90 },
    'KORONERARTER İZLEMİ':        { alt: 40, ust: 85 },
    'İNME İZLEMİ':                { alt: 40, ust: 85 },
    'KRONİK BOBREK İZLEMİ':       { alt: 40, ust: 85 },
    'KOAH İZLEMİ':                { alt: 40, ust: 85 },
    'ASTIM İZLEMİ':               { alt: 40, ust: 85 },
    'KANSER KOLOREKTAL TARAMASI': { alt: 50, ust: 90 },
    'KANSER MAMOGRAFİ TARAMASI':  { alt: 40, ust: 90 },
    'KANSER SERVİKS TARAMASI':    { alt: 50, ust: 90 },
    'OTİZM TARAMASI':             { alt: 40, ust: 90 },
  };
  const VARSAYILAN_OZET_ESIK = asmTT.VARSAYILAN_OZET;
  const GENEL_ESIK = { alt: 70, ust: 90 }; // tabloda olmayan beklenmedik tür

  let _esikAyar     = { ...VARSAYILAN_ESIKLER };
  let _ozetEsikAyar = { ...VARSAYILAN_OZET_ESIK };
  let _ttEsikAyar   = { ...asmTT.VARSAYILAN };
  let _sonVeri      = null; // ayar değişince yeniden render için
  let _sonPanelImza = '';   // perf: render imzası değişmediyse #asm-kartlar'ı yeniden kurma

  // Tek tür için güvenli eşik (0..100, alt < üst garanti)
  function _esikGetir(tur) {
    const e   = _esikAyar[tur] || GENEL_ESIK;
    const alt = Math.min(99, Math.max(0, Number(e.alt)  || 0));
    const ust = Math.min(100, Math.max(alt + 1, Number(e.ust) || alt + 1));
    return { alt, ust };
  }

  function _esikAyarlariYukle(cb) {
    try {
      chrome.storage.local.get('hypAyarlar', (r) => {
        const a = (r && r.hypAyarlar) || {};
        _esikAyar     = { ...VARSAYILAN_ESIKLER,  ...(a.esikler  || {}) };
        _ozetEsikAyar = { ...VARSAYILAN_OZET_ESIK, ...(a.ozetEsik || {}) };
        _ttEsikAyar   = { ...asmTT.VARSAYILAN, ...(a.ttEsik || {}) };
        if (cb) cb();
      });
    } catch (e) { if (cb) cb(); }
  }
  _esikAyarlariYukle();

  // Ayar değişince paneli yeniden çiz (settings.html ayrı sekmede kaydeder)
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.birimNufus && _sonVeri) veriYukle(true); // TT sınırı değişti
      if (area === 'local' && changes.hypAyarlar) {
        // Panel genişliği canlı uygula (sayfa yenilemeden)
        const yeni = changes.hypAyarlar.newValue;
        if (yeni && yeni.panelGenislik) {
          _panelGenislik = yeni.panelGenislik;
          _panelGenisligiUygula();
        }
        const kesinGunDegisti = yeni?.sinaKesinGun !== changes.hypAyarlar.oldValue?.sinaKesinGun; // arka plan yeniden hesaplar
        _esikAyarlariYukle(() => { if (_sonVeri) kesinGunDegisti ? veriYukle(true) : panelGuncelle(_sonVeri); });
      }
    });
  } catch (e) { /* context invalidated */ }

  // ---- Topbar-items kaydırma — dış scope'ta ----
  function _topbarKaydir(acik) {
    const items = document.querySelector('.topbar-right ul.topbar-items');
    if (!items) return;
    // Inline style ile: CSS'teki sabit 330px yerine dinamik _panelGenislik kullanılır
    items.style.transition = 'transform 0.3s ease';
    items.style.transform  = acik ? `translateX(-${_panelGenislik}px)` : '';
  }

  // ---- Panel genişliğini DOM'a uygula (module scope: storage.onChanged'den
  // de canlı çağrılabilir — sayfa yenilemeden ayar değişikliği yansır).
  // CSS'teki sabit 360px yerine inline _panelGenislik. getElementById ile
  // çalışır (domOlustur closure'larına bağımlı değil).
  function _panelGenisligiUygula() {
    const w = _panelGenislik + 'px';
    const panelEl  = document.getElementById('asm-tarama-panel');
    const headerEl = document.getElementById('asm-panel-header');
    const btnEl    = document.getElementById('asm-panel-toggle-btn');
    if (panelEl)  panelEl.style.width  = w;
    if (headerEl) headerEl.style.width = w;
    // Panel açıkken toggle butonu ve topbar-items kaydırması genişlikle
    // tutarlı kalmalı (aksi halde panel 360 ↔ offset farklı → görsel kayma).
    const acik = !!panelEl && panelEl.classList.contains('panel-acik');
    if (btnEl) {
      btnEl.style.transform = acik
        ? `translateY(-50%) translateX(-${_panelGenislik}px)`
        : 'translateY(-50%)';
    }
    if (acik) _topbarKaydir(true);
  }

  function seciliAyGetir() {
    return { ay: _seciliAy, yil: _seciliYil };
  }

  // ayKalsin: panelde açık olan ay listede varsa seçili kalır (yoksa bu ay seçilir)
  function aySeciciDoldur(birimNo, ayKalsin = false) {
    const AY_ISIM = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran',
                     'Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
    chrome.runtime.sendMessage({ type: 'GET_SINA_AYLAR', birimNo: birimNo || null }, (resp) => {
      const aylar = resp?.aylar || [];
      const simdi = new Date();
      const buAy  = simdi.getMonth();
      const buYil = simdi.getFullYear();

      const secici = document.getElementById('asm-ay-secici');
      if (!secici) return;
      secici.innerHTML = '';

      // Mevcut ay her zaman listede olsun
      const mevcutVar = aylar.some(a => a.ay === buAy && a.yil === buYil);
      if (!mevcutVar) {
        const opt = document.createElement('option');
        opt.value = `${buYil}_${buAy}`;
        opt.textContent = `${AY_ISIM[buAy]} ${buYil}`;
        opt.dataset.ay = buAy; opt.dataset.yil = buYil;
        opt.selected = true;
        secici.appendChild(opt);
      }
      for (const a of aylar) {
        const opt = document.createElement('option');
        opt.value = `${a.yil}_${a.ay}`;
        opt.textContent = a.etiket;
        opt.dataset.ay = a.ay; opt.dataset.yil = a.yil;
        if (a.ay === buAy && a.yil === buYil) opt.selected = true;
        secici.appendChild(opt);
      }

      const acik = ayKalsin && [...secici.options].find(o => o.value === `${_seciliYil}_${_seciliAy}`);
      if (acik) acik.selected = true;

      const sel = secici.selectedOptions[0];
      _seciliAy  = parseInt(sel?.dataset.ay  ?? buAy,  10);
      _seciliYil = parseInt(sel?.dataset.yil ?? buYil, 10);
      yenileButonuGuncelle();
    });
  }

  // Eklenti yenilenince açık sayfadaki eski betik eklentiye ulaşamaz
  // ("Extension context invalidated"). Kullanıcıya sayfayı yenilemesi söylenir.
  function _baglantiVar() {
    if (chrome.runtime?.id) return true;
    const baslik = document.querySelector('#asm-panel-header .asm-panel-title');
    if (baslik) baslik.textContent = 'Sayfayı yenileyin (F5)';
    return false;
  }

  // Tuşun yazısı. metin verilmezse asıl yazısına (data-metin) döner; dönerli ok yalnız asıl yazıyla görünür.
  function _tusYaz(tus, metin) {
    (tus.querySelector('span') ?? tus).textContent = metin ?? tus.dataset.metin;
    const ok = tus.querySelector('svg');
    if (ok) ok.style.display = metin ? 'none' : '';
  }

  // ---- SINA çekim tuşları: alt çubuktaki ve veri yokken ortadaki ----
  const SINA_TUSLARI = ['asm-sina-cek', 'asm-hedef-cek-btn'];
  const _sinaTuslari = () => SINA_TUSLARI.map(id => document.getElementById(id)).filter(Boolean);

  function _sinaTusuAc(tus, metin) {
    delete tus.dataset.yukleniyor;
    tus.style.pointerEvents = '';
    _tusYaz(tus, metin);
  }

  // Panelde seçili ayı SINA'dan çeker
  function _hedefCekTetikle(el) {
    if (el.dataset.yukleniyor || !_baglantiVar()) return;
    el.dataset.yukleniyor = '1';
    _tusYaz(el, '⏳ Yükleniyor...');
    el.style.pointerEvents = 'none';
    const { ay, yil } = seciliAyGetir();
    chrome.runtime.sendMessage({ type: 'SINA_HEDEF_CEK', ay, yil }, (resp) => {
      if (chrome.runtime.lastError || !resp?.ok) {
        _tusYaz(el, '⚠️ Bağlanamadı');
        setTimeout(() => _sinaTusuAc(el), 3000);
      }
      // Başarıda SINA_GUNCELLENDI gelince element sıfırlanır. Veri gelmezse
      // (ör. SINA'ya giriş yapılmadı) tuş 5 dakika sonra yeniden açılır.
      else setTimeout(() => {
        if (el.dataset.yukleniyor) _sinaTusuAc(el);
      }, 5 * 60 * 1000);
    });
  }

  // HYP "Takip İşlemi İstatistikleri" sekmesi (PrimeNG p-tab)
  const ISTAT_SEKME = 'p-tab[id$="_tab_5"]';

  // ── "HYP verisi güncelle" (kodda Yenile) = HYP'nin GERÇEK istatistik sekmesi ──────────────
  // Fare Yenile tuşuna gelince sekme (DOM'da yerinden ayrılmadan, yalnız CSS
  // ile) tuşun üstüne görünmez oturur; kullanıcının tıklaması doğrudan sekmeye
  // gider. Sentetik tıklama yok. Fare uzaklaşınca sekme eski haline döner.
  let _sekmeOrtusu = null;

  // ── Maaş sayfasının güncelleme talebi: Yenile tuşunu işaretle ──
  // Sayfa kararır, yalnız Yenile aydınlık kalır ve yanıp söner. İşaret hiçbir
  // tıklamayı engellemez, hiçbir tuşa basmaz. Kullanıcı Yenile'ye (ya da
  // istatistik sekmesine) basınca panel her zamanki gibi güncellenir ve maaş
  // sayfasına dönülür.
  let _rehber = null; // { birimNo, basildi, sekmeAcikti, iv, isik, kutu }

  function _rehberBaslat(birimNo) {
    _rehberKapat();
    const isik = document.createElement('div');
    isik.id = 'asm-rehber-isik';
    const kutu = document.createElement('div');
    kutu.id = 'asm-rehber-kutu';
    const metin = document.createElement('div');
    const vazgec = document.createElement('button');
    vazgec.textContent = 'Vazgeç';
    vazgec.addEventListener('click', _rehberBitir);
    kutu.append(metin, vazgec);
    document.body.append(isik, kutu);
    _rehber = { birimNo, basildi: false, sekmeAcikti: _istatistikAcik(), isik, kutu, metin };
    // Panel kapalıysa aç, geçmiş ay seçiliyse bu aya dön
    window.__asmHedefPanelAc?.();
    const simdi = new Date();
    const secici = document.getElementById('asm-ay-secici');
    if (secici && (_seciliAy !== simdi.getMonth() || _seciliYil !== simdi.getFullYear())) {
      secici.value = `${simdi.getFullYear()}_${simdi.getMonth()}`;
      _seciliAy = simdi.getMonth(); _seciliYil = simdi.getFullYear();
      veriYukle(true);
    }
    yenileButonuGuncelle();
    _rehber.iv = setInterval(_rehberCiz, 300);
    _rehberCiz();
  }

  function _rehberKapat() {
    if (!_rehber) return;
    clearInterval(_rehber.iv);
    _rehber.isik.remove();
    _rehber.kutu.remove();
    _rehber = null;
  }

  function _rehberBitir() {
    _rehberKapat();
    try { chrome.runtime.sendMessage({ type: 'HYP_TALEP_BITTI' }); } catch (e) { /* eklenti yenilenmiş */ }
  }

  const _istatistikAcik = () =>
    document.querySelector(ISTAT_SEKME)?.getAttribute('aria-selected') === 'true';

  function _rehberCiz() {
    const { isik, kutu, metin, birimNo } = _rehber;
    const btn = document.getElementById('asm-panel-yenile');
    const secili = seciliBirimNo();
    const acik = _istatistikAcik();
    // Kullanıcı Yenile yerine sekmenin kendisine bastıysa da güncelle
    if (acik && !_rehber.sekmeAcikti && !_rehber.basildi && btn) _istatistikBekleVeYenile(btn);
    _rehber.sekmeAcikti = acik;

    let yazi, isaretle = false;
    if (_rehber.basildi) yazi = '⏳ İstatistikler okunuyor, birazdan maaş sayfasına dönülecek…';
    else if (!btn || btn.style.display === 'none') yazi = 'HYP\'ye giriş yapın; sonra "HYP verisi güncelle" tuşu işaretlenecek.';
    else if (birimNo && secili && asmOrtak.noSade(secili) !== asmOrtak.noSade(birimNo)) yazi = `Önce "Seçili Kurum" listesinden ${birimNo} nolu birimi seçin.`;
    else if (!document.querySelector(ISTAT_SEKME)) yazi = '"HYP verisi güncelle" tuşu ana sayfada çalışır; HYP ana sayfasına dönün.';
    else { yazi = '👇 Yapılanları güncellemek için "HYP verisi güncelle" tuşuna basın.'; isaretle = true; }

    if (metin.textContent !== yazi) metin.textContent = yazi;
    isik.style.display = isaretle ? 'block' : 'none';
    kutu.classList.toggle('isaretli', isaretle);
    if (!isaretle) { kutu.style.right = ''; kutu.style.bottom = ''; return; }
    const r = btn.getBoundingClientRect();
    Object.assign(isik.style, {
      left: r.left - 5 + 'px', top: r.top - 5 + 'px', width: r.width + 10 + 'px', height: r.height + 10 + 'px',
    });
    kutu.style.right  = Math.max(8, innerWidth - r.right - 5) + 'px';
    kutu.style.bottom = innerHeight - r.top + 18 + 'px';
  }

  function _sekmeOrtusunuKaldir() {
    if (!_sekmeOrtusu) return;
    const { sekme, stil, komsu, komsuKenar, btn, izle, tikla } = _sekmeOrtusu;
    _sekmeOrtusu = null;
    document.removeEventListener('mousemove', izle, true);
    sekme.removeEventListener('click', tikla);
    if (stil === null) sekme.removeAttribute('style'); else sekme.setAttribute('style', stil);
    if (komsu) komsu.style.marginLeft = komsuKenar;
    btn.style.background = '';
  }

  function _sekmeyiYenileUstuneAl(btn) {
    if (_sekmeOrtusu || btn.disabled) return;
    const sekme = document.querySelector(ISTAT_SEKME);
    if (!sekme) return; // sekme yoksa tuş eski davranışıyla çalışır
    const r = btn.getBoundingClientRect();
    const komsu = sekme.nextElementSibling;
    const komsuKenar = komsu ? komsu.style.marginLeft : '';
    const genislik = sekme.getBoundingClientRect().width;
    const izle = (e) => {
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
        _sekmeOrtusunuKaldir();
      }
    };
    const tikla = () => {
      setTimeout(_sekmeOrtusunuKaldir, 0); // HYP'nin kendi handler'ı çalışsın
      _istatistikBekleVeYenile(btn);
    };
    _sekmeOrtusu = { sekme, stil: sekme.getAttribute('style'), komsu, komsuKenar, btn, izle, tikla };
    if (komsu) komsu.style.marginLeft = genislik + 'px'; // sekme çubuğu kaymasın
    const css = {
      position: 'fixed', left: r.left + 'px', top: r.top + 'px',
      width: r.width + 'px', height: r.height + 'px', margin: '0', padding: '0',
      overflow: 'hidden', opacity: '0', 'z-index': '2147483647', cursor: 'pointer',
    };
    for (const [k, v] of Object.entries(css)) sekme.style.setProperty(k, v, 'important');
    sekme.title = 'HYP verisi güncelle';
    btn.style.background = '#e8e8e8';
    sekme.addEventListener('click', tikla);
    document.addEventListener('mousemove', izle, true);
  }

  // Sekme açıldıktan sonra sayılar oturunca (art arda iki aynı okuma) paneli yenile
  async function _istatistikBekleVeYenile(btn) {
    const bekle = (ms) => new Promise(r => setTimeout(r, ms));
    if (_rehber) _rehber.basildi = true;
    _tusYaz(btn, '⏳ Yükleniyor');
    let onceki = '';
    for (let i = 0; i < 30; i++) {
      await bekle(500);
      const veri = parseIstatistikler();
      const imza = Object.keys(veri).length ? JSON.stringify(veri) : '';
      if (imza && imza === onceki) break;
      onceki = imza;
    }
    for (let i = 0; i < 10 && veriYukleniyor; i++) await bekle(500);
    _tusYaz(btn);
    veriYukle(true);
  }

  function yenileButonuGuncelle() {
    const btn = document.getElementById('asm-panel-yenile');
    if (!btn) return;
    // Oturum kapalıyken (landing/login) Yenile gösterilmez. Belirteçler
    // hyp-davet.js'teki _hypGirisliMi ile aynı.
    const girisli = !!document.querySelector(
      'p-tab, p-select[optionlabel="OrganizationName"], .hyp-topbar-user-role');
    btn.style.display = girisli ? '' : 'none';
    const simdi = new Date();
    const ayAktif = _seciliAy === simdi.getMonth() && _seciliYil === simdi.getFullYear();
    // Dashboard'da değilsek (stats tabı erişilemez) Yenile işlevsiz —
    // hypVeriCek() boş döner. Tab 5 anchor'unun varlığı = erişilebilir.
    const tab5Var = !!document.querySelector(ISTAT_SEKME);
    const dashErisilebilir = /\/(dashboard\/?)?$/.test(location.pathname) || tab5Var;
    const aktif = ayAktif && dashErisilebilir;
    btn.disabled = !aktif;
    btn.style.opacity = aktif ? '1' : '0.4';
    btn.style.cursor  = aktif ? 'pointer' : 'default';
    btn.title = !ayAktif ? 'Geçmiş ay için yenileme yapılamaz'
              : !dashErisilebilir ? 'Yenileme için ana sayfaya (Dashboard) dönün'
              : '';
  }
  // URL değişimini gözle — tarama/izlem sayfasına geçince Yenile butonu
  // durumunu güncelle. setInterval 2sn yeterli (event sistemi SPA route'a
  // güvenilir hook vermiyor, bu kontrol çok hafif: bir DOM query + style set).
  // M6: topbar element cache — 4 ayrı yerde aynı querySelector tekrarlanıyordu.
  // SPA nav'da topbar re-create olabilir → isConnected kontrolü ile invalidate.
  let _topbarCache = null;
  function _topbarEl() {
    if (_topbarCache && _topbarCache.isConnected) return _topbarCache;
    _topbarCache = document.querySelector('app-topbar .topbar') || document.querySelector('.topbar');
    return _topbarCache;
  }

  // URL polling — Angular Router'ı monkey-patch yerine basit 2sn poll.
  // (history.pushState wrap denendi → bazı sayfa state'lerinde stack
  // overflow yaşandı, geri çekildi. setInterval düşük maliyet, güvenli.)
  if (typeof setInterval !== 'undefined') {
    setInterval(() => {
      if (document.hidden) return;
      yenileButonuGuncelle();
      if (sonVeriZamani) birimIzleyiciBaslat();
    }, 2000);
  }

  // ---- Seçili HYP birimini oku ----
  function seciliBirimNo() {
    // DOM: <span class="p-select-label">İL İLÇE 1 NOLU AİLE HEKİMLİĞİ BİRİMİ</span>
    const label = document.querySelector(
      'p-select[optionlabel="OrganizationName"] .p-select-label'
    );
    if (label) {
      const no = asmOrtak.birimNo(label.textContent);
      if (no) return no;
    }
    // Alternatif: aria-label
    const input = document.querySelector(
      'p-select[optionlabel="OrganizationName"] [aria-label]'
    );
    if (input) {
      const no = asmOrtak.birimNo(input.getAttribute('aria-label'));
      if (no) return no;
    }
    return null;
  }

  // ---- HYP'nin kurum seçicisini sakla (maaş sayfası aynı birimi seçer) ----
  // Diğer birimler yalnız kullanıcı listeyi açınca sayfada bulunur; o an okunur.
  function _birimleriSakla() {
    const aktif = seciliBirimNo();
    if (!aktif) return;
    const secenekler = [...document.querySelectorAll('.p-select-overlay [role="option"]')]
      .map(e => e.textContent.trim()).filter(ad => asmOrtak.birimNo(ad));
    const adlar = [...secenekler,
      document.querySelector('p-select[optionlabel="OrganizationName"] .p-select-label')?.textContent.trim() || ''];
    try {
      chrome.storage.local.get('hypBirim', ({ hypBirim }) => {
        const liste = secenekler.length ? {} : { ...hypBirim?.liste }; // açık liste tamdır, eskisinin yerine geçer
        for (const ad of adlar) {
          const no = asmOrtak.birimNo(ad);
          if (no) liste[no] = ad;
        }
        const yeni = { aktif, liste };
        if (JSON.stringify(yeni) !== JSON.stringify(hypBirim)) chrome.storage.local.set({ hypBirim: yeni });
      });
    } catch (e) { /* eklenti yenilenmiş */ }
  }

  // ---- Hastalık başlık → SINA anahtarı ----
  const BASLIK_MAP = [
    { anahtar: 'HİPERTANSİYON', tip: 'TARAMA', sina: 'HİPERTANSİYON TARAMASI' },
    { anahtar: 'HİPERTANSİYON', tip: 'İZLEM',  sina: 'HİPERTANSİYON İZLEM' },
    { anahtar: 'KARDİYOVASKÜLER', tip: 'TARAMA', sina: 'KVR TARAMASI' },
    { anahtar: 'KARDİYOVASKÜLER', tip: 'İZLEM',  sina: 'KVR İZLEMİ' },
    { anahtar: 'DİYABET', tip: 'TARAMA', sina: 'DİYABET TARAMASI' },
    { anahtar: 'DİYABET', tip: 'İZLEM',  sina: 'DİYABET İZLEMİ' },
    { anahtar: 'OBEZİTE', tip: 'TARAMA', sina: 'OBEZİTE TARAMASI' },
    { anahtar: 'OBEZİTE', tip: 'İZLEM',  sina: 'OBEZİTE İZLEMİ' },
    { anahtar: 'KOLOREKTAL', tip: 'TARAMA', sina: 'KANSER KOLOREKTAL TARAMASI' },
    { anahtar: 'MAMOGRAFİ', tip: 'TARAMA', sina: 'KANSER MAMOGRAFİ TARAMASI' },
    { anahtar: 'SERVİKS', tip: 'TARAMA', sina: 'KANSER SERVİKS TARAMASI' },
    { anahtar: 'YAŞLI', tip: 'İZLEM', sina: 'YAŞLI SAĞLIĞI İZLEMİ' },
    { anahtar: 'KORONER ARTER', tip: 'İZLEM', sina: 'KORONERARTER İZLEMİ' },
    { anahtar: 'İNME', tip: 'İZLEM', sina: 'İNME İZLEMİ' },
    { anahtar: 'KRONİK BÖBREK', tip: 'İZLEM', sina: 'KRONİK BOBREK İZLEMİ' },
    // HYP Tab 5: "KRONİK OBSTRÜKTİF AKCİĞER HASTALIĞI İZLEM" → KOAH İZLEMİ
    { anahtar: 'KRONİK OBSTRÜKTİF', tip: 'İZLEM', sina: 'KOAH İZLEMİ' },
    { anahtar: 'ASTIM', tip: 'İZLEM', sina: 'ASTIM İZLEMİ' },
  ];

  // ---- Hastalık → HYP renk eşlemesi (sitenin kendi disease-box renkleri) ----
  const HASTALIK_RENK = {
    'HİPERTANSİYON TARAMASI': '#526eb2',
    'HİPERTANSİYON İZLEM':    '#526eb2',
    'DİYABET TARAMASI':        '#74b78a',
    'DİYABET İZLEMİ':          '#74b78a',
    'KVR TARAMASI':            '#b26f95',
    'KVR İZLEMİ':              '#b26f95',
    'OBEZİTE TARAMASI':        '#607d8b',
    'OBEZİTE İZLEMİ':          '#607d8b',
    'YAŞLI SAĞLIĞI İZLEMİ':   '#4b116f',
    'KORONERARTER İZLEMİ':    '#b23a48',
    'İNME İZLEMİ':             '#b74a33',
    'KRONİK BOBREK İZLEMİ':   '#3e95ac',
    'KOAH İZLEMİ':             '#9f8082',
    'ASTIM İZLEMİ':            '#c4a95e',
    'KANSER KOLOREKTAL TARAMASI': '#7e6b9a',
    'KANSER MAMOGRAFİ TARAMASI':  '#7e6b9a',
    'KANSER SERVİKS TARAMASI':    '#7e6b9a',
  };

  function hexToRgba(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function baslikToSina(hastalik, tip) {
    const h = hastalik.toUpperCase();
    const t = tip.toUpperCase();
    for (const k of BASLIK_MAP) {
      if (h.includes(k.anahtar) && t.includes(k.tip)) return k.sina;
    }
    return null;
  }

  // ---- Tab 5 istatistiklerini parse et ----
  function parseIstatistikler() {
    const yapilan = {};
    // M1: scope daralt — query'i tüm document yerine ana içerik kapsayıcısına
    // (varsa) uygula. Bulunamazsa tüm document'a düş.
    const scope = document.querySelector('.layout-main') || document;
    const kartlar = scope.querySelectorAll(
      'hyp-episode-statistics .content, .population-target-analysis .content'
    );
    for (const kart of kartlar) {
      const titleEl = kart.querySelector('.title');
      const sayiEl  = kart.querySelector('.performance-statistics-value');
      if (!titleEl || !sayiEl) continue;

      const spanlar = titleEl.querySelectorAll('span');
      let hastalik = '', tip = '';
      for (const s of spanlar) {
        const t = s.textContent.trim().replace(/\s+/g, ' ');
        if (!t || t.includes('✓')) continue;
        if (t.includes('TARAMA') || t.includes('İZLEM')) tip = t;
        else if (!hastalik) hastalik = t;
      }
      if (!hastalik || !tip) continue;

      const sayi = parseInt(sayiEl.textContent.trim(), 10);
      if (isNaN(sayi)) continue;

      const sinaKey = baslikToSina(hastalik, tip);
      if (sinaKey) yapilan[sinaKey] = (yapilan[sinaKey] || 0) + sayi;
    }
    return yapilan;
  }

  // ---- DOM oluştur ----
  function domOlustur() {
    if (document.getElementById('asm-tarama-panel')) return;

    // ── Toggle butonu ─────────────────────────────────────────
    // position:fixed; topbar seviyesinde (top:0), panel açılınca sola kayar.
    // ÖNEMLI: panel (transform'lu) dışında — aksi hâlde fixed konumlanma bozulur.
    const toggleBtn = document.createElement('button');
    toggleBtn.id = 'asm-panel-toggle-btn';
    toggleBtn.title = 'Tarama Hedeflerini Göster/Gizle';
    toggleBtn.textContent = '◀';
    document.body.appendChild(toggleBtn);

    // ── Panel header — position:fixed, document.body'e eklenir ─
    // top ve height JS ile .topbar'ın gerçek konumundan hesaplanır.
    // Böylece topbar-right'a hiç dokunulmaz, HYP layout'u bozulmaz.
    const header = document.createElement('div');
    header.id = 'asm-panel-header';
    header.innerHTML = `
      <span class="asm-panel-icon">🏥</span>
      <span class="asm-panel-title">Aylık Hedefler</span>
      <button id="asm-panel-ayarlar" class="asm-ayarlar-btn" title="Ayarlar">⚙</button>`;
    document.body.appendChild(header);

    // ── Ana panel — header DIŞARIDA, body üstten başlar ──────
    const DONERLI_OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"/></svg>';
    const panel = document.createElement('div');
    panel.id = 'asm-tarama-panel';
    panel.innerHTML = `
      <div id="asm-panel-body">
        <div id="asm-panel-yukleniyor" class="asm-yukleniyor">
          <div class="asm-spinner"></div>
          <span>Yükleniyor...</span>
        </div>
        <div id="asm-panel-icerik" style="display:none">
          <div class="asm-ozet" id="asm-ozet"></div>
          <div id="asm-kaynak-bilgi" class="asm-sina-bilgi"></div>
          <div id="asm-kartlar"></div>
        </div>
        <div id="asm-panel-hata" style="display:none" class="asm-hata">
          <span class="asm-hata-ikon">📋</span>
          <span class="asm-hata-mesaj">SINA verisi yok</span>
          <a id="asm-hedef-cek-btn" class="asm-hata-btn" href="#" data-metin="Hedefleri Çek →">Hedefleri Çek →</a>
        </div>
      </div>
      <div id="asm-panel-footer">
        <select id="asm-ay-secici" title="Ay seç"></select>
        <button id="asm-sina-cek" class="asm-alt-tus" style="display:none" title="Seçili ayın hedeflerini SINA'dan çeker" data-metin="SİNA verisi çek"><span>SİNA verisi çek</span>${DONERLI_OK}</button>
        <button id="asm-panel-yenile" class="asm-alt-tus" style="display:none" data-metin="HYP verisi güncelle"><span>HYP verisi güncelle</span>${DONERLI_OK}</button>
      </div>`;
    document.body.appendChild(panel);

    // ── Header'ı topbar konumuna hizala ─────────────────────
    // .topbar'ın getBoundingClientRect() ile gerçek viewport pozisyonu okunur;
    // header tam topbar yüksekliğinde yerleştirilir.
    // Toggle butonu CSS top:50% ile panel orta hizasında kalır — burada ayarlanmaz.
    function _konumGuncelle() {
      const tb = document.querySelector('app-topbar .topbar')
              || document.querySelector('.topbar');
      if (!tb) return;
      const rect = tb.getBoundingClientRect();
      if (rect.height === 0) return;
      // Header — topbar ile aynı dikey alan
      header.style.top    = rect.top    + 'px';
      header.style.height = rect.height + 'px';
    }

    // ── Topbar items kaydırma ─────────────────────────────────
    // ── Toggle: panel + header + topbar-items eş zamanlı ────
    function _toggle() {
      const acik = panel.classList.toggle('panel-acik');
      header.classList.toggle('panel-acik', acik);
      toggleBtn.textContent = acik ? '▶' : '◀';
      toggleBtn.classList.toggle('panel-acik', acik);
      // CSS'teki sabit translateX(-360px) yerine dinamik değer
      toggleBtn.style.transform = acik
        ? `translateY(-50%) translateX(-${_panelGenislik}px)`
        : 'translateY(-50%)';
      _topbarKaydir(acik);
    }

    // Davet ve hızlı panel bu işlevle kapatır: panel, başlık, tuş ve üst bar
    // birlikte eski haline döner (içerik betikleri aynı ortamı paylaşır).
    window.__asmHedefPanelKapat = () => { if (panel.classList.contains('panel-acik')) _toggle(); };
    window.__asmHedefPanelAc    = () => { if (!panel.classList.contains('panel-acik')) _toggle(); };

    // Panel başlangıç durumu — settings.html "Varsayılan açık" toggle'ına göre.
    // _panelAcikVarsayilan false ise panel-acik sınıfı eklenmez; toggle ◀ kalır
    // ve translateX uygulanmaz → panel kapalı başlar.
    if (_panelAcikVarsayilan) {
      panel.classList.add('panel-acik');
      toggleBtn.textContent = '▶';
      toggleBtn.classList.add('panel-acik');
      toggleBtn.style.transform = `translateY(-50%) translateX(-${_panelGenislik}px)`;
    } else {
      toggleBtn.textContent = '◀';
      toggleBtn.style.transform = 'translateY(-50%)';
    }
    // Ayardaki genişliği panele + header'a inline uygula (CSS 360 yerine).
    _panelGenisligiUygula();

    // Header: topbar çizildikten sonra konumlanır. Panel varsayılan olarak
    // açık ayarlıysa panel-acik sınıfı eklenir, değilse yalnız konum hesaplanır.
    _headerAcFn = function (ac) {
      // rAF (60fps) yerine 100ms aralıklı retry — topbar render için yeterli
      (function _bekleVeAc(kalan) {
        const tb = _topbarEl();
        if (tb) {
          const rect = tb.getBoundingClientRect();
          if (rect.height > 0) {
            header.style.top    = rect.top    + 'px';
            header.style.height = rect.height + 'px';
            if (ac && panel.classList.contains('panel-acik')) {
              header.classList.add('panel-acik');
              _topbarKaydir(true);
            }
            return;
          }
        }
        if (kalan > 0) setTimeout(() => _bekleVeAc(kalan - 1), 100);
      })(150); // en çok 15 sn: yavaş bilgisayarda üst bar geç çizilir
    };

    // Güvenlik: 2s içinde açılmazsa yalnız konumu hesapla
    setTimeout(() => { if (_headerAcFn) { _headerAcFn(false); _headerAcFn = null; } }, 2000);

    toggleBtn.addEventListener('click', _toggle);

    // Hover
    toggleBtn.addEventListener('mouseenter', () => {
      if (toggleBtn.dataset.topbarRenk) toggleBtn.style.filter = 'brightness(0.8)';
    });
    toggleBtn.addEventListener('mouseleave', () => { toggleBtn.style.filter = ''; });

    // Ayarlar butonu (header henüz DOM'da olmayabilir, querySelector header üzerinde)
    header.querySelector('#asm-panel-ayarlar').addEventListener('click', () => {
      if (_baglantiVar()) chrome.runtime.sendMessage({ type: 'AYARLAR_AC' });
    });

    // Yenile butonu — geçmiş ay VE dashboard erişilebilirliği kontrolü.
    // Görsel disabled stale olsa bile (URL change polling 2sn) tıklama
    // anında güvenli kontrol: tab 5 yoksa hypVeriCek boş döner, panel SINA-
    // only'a düşmesin diye hiç çağrılmaz.
    const yenileBtn = document.getElementById('asm-panel-yenile');
    yenileButonuGuncelle();
    yenileBtn.addEventListener('mouseenter', () => _sekmeyiYenileUstuneAl(yenileBtn));
    // Sekme yoksa (dashboard dışı) veya klavyeyle basılırsa:
    yenileBtn.addEventListener('click', () => {
      const { ay, yil } = seciliAyGetir();
      const simdi = new Date();
      if (ay !== simdi.getMonth() || yil !== simdi.getFullYear()) return;
      const tab5Var = !!document.querySelector(ISTAT_SEKME);
      const dashErisilebilir = /\/(dashboard\/?)?$/.test(location.pathname) || tab5Var;
      if (!dashErisilebilir) {
        yenileButonuGuncelle();
        return;
      }
      veriYukle(true);
    });

    // SINA sekmesini açar ya da bulur, seçili ayın çekimini başlatır
    for (const tus of _sinaTuslari()) tus.addEventListener('click', (e) => {
      e.preventDefault();
      _hedefCekTetikle(tus);
    });

    // Ay seçici — listener bir kez bağlanır, aySeciciDoldur yalnızca option'ları doldurur
    aySeciciDoldur(seciliBirimNo());
    document.getElementById('asm-ay-secici').addEventListener('change', (e) => {
      const sel = e.target.selectedOptions[0];
      _seciliAy  = parseInt(sel.dataset.ay,  10);
      _seciliYil = parseInt(sel.dataset.yil, 10);
      yenileButonuGuncelle();
      sonVeriZamani = 0;
      veriYukle(true);
    });

    // ── Topbar rengi → toggle butona uygula ─────────
    // Interval sonsuza çalışır: Angular SPA'da sayfa geçişlerinde .topbar-right
    // yeniden oluşturulur; MutationObserver eski elemana bağlı kalır ve ölür.
    // _sonRenk dedup ile her saniyede yalnızca 2 okuma — kabul edilebilir maliyet.
    let _sonRenk = '';

    function _renkUygula() {
      if (document.hidden) return; // perf: sekme arka plandayken getComputedStyle yapma
      const tb = document.querySelector('.topbar-right');
      if (!tb) return;
      let renk = getComputedStyle(tb).backgroundColor;
      if (!renk || renk === 'rgba(0, 0, 0, 0)') {
        const m = getComputedStyle(tb).backgroundImage.match(/rgb[a]?\([^)]+\)/);
        if (m) renk = m[0];
      }
      if (!renk || renk === 'rgba(0, 0, 0, 0)' || renk === _sonRenk) return;
      _sonRenk = renk;

      const eskiStil = document.getElementById('_asm-trs');
      if (eskiStil) eskiStil.remove();
      const stil = document.createElement('style');
      stil.id = '_asm-trs';
      stil.textContent = `#asm-panel-toggle-btn{background:${renk}!important}`;
      document.head.appendChild(stil);
      toggleBtn.dataset.topbarRenk = renk;
    }

    _renkUygula();
    // C2: 2sn → 10sn (event-driven + slow fallback). Hidden-guard zaten var.
    setInterval(_renkUygula, 10000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) _renkUygula(); });
    document.addEventListener('transitionend', (e) => {
      if (e.target?.closest?.('.topbar')) _renkUygula();
    }, true);

    (function _initObservers(kalan) {
      const topbarEl = _topbarEl();
      if (topbarEl) {
        new ResizeObserver(_konumGuncelle).observe(topbarEl);
        return;
      }
      if (kalan > 0) setTimeout(() => _initObservers(kalan - 1), 500);
    })(30);
  }

  // Kanser taramalarında yapılan her zaman SINA'dan gelir: HYP istatistik sayfasındaki değer kullanılmaz.
  // Diğerlerinde HYP değeri, yoksa SINA değeri. Özet, kartlar ve TT aynı değeri kullanır.
  const HYP_OLMAYAN = new Set(['KANSER MAMOGRAFİ TARAMASI','KANSER SERVİKS TARAMASI','KANSER KOLOREKTAL TARAMASI']);
  const _hamYapilan = (tur, h, hyp_veri) => (!HYP_OLMAYAN.has(tur) && hyp_veri[tur]) || h.sinaDaYapilan || 0;

  // ---- Tarama-takip katsayısı: { tt, tavan, nufus } ya da null ----
  function _ttGetir(veri, birimNo) {
    const kriterler = {};
    for (const [tur, h] of Object.entries(veri.gunlukHedefler)) {
      if (tur === 'OTİZM TARAMASI') continue; // aşağıda ayrıca eklenir
      kriterler[tur] = { gereken: h.aylikHedef || 0, yapilan: _hamYapilan(tur, h, veri.hyp_yapilan), devir: h.devir || 0 };
    }
    if (veri.otizm) kriterler['OTİZM TARAMASI'] = { gereken: veri.otizm.hedef || 0, yapilan: veri.otizm.yapilan || 0 };
    return new Promise((resolve) => {
      setTimeout(() => resolve(null), 4000);
      chrome.runtime.sendMessage({ type: 'TT_HESAPLA', birimNo, ay: veri.sinaAy, yil: veri.sinaYil, kriterler },
        (y) => resolve(chrome.runtime.lastError ? null : y));
    });
  }

  function _ttKutusu(veri) {
    const t = veri.tt;
    if (!t) return `<div class="asm-ozet-kutu"><div class="asm-ozet-sayi">-</div><div class="asm-ozet-etiket">TT</div></div>`;
    const m = asmTT.metin(t.tt, t.tavan);
    // Seçili ayın nüfusu hedeflerle birlikte SINA'dan çekilir; çekilmediyse kutuda "nüfus?" yazar
    const ayi = asmOrtak.ayAnahtari(veri.sinaAy, veri.sinaYil), guncel = t.nufusDonem === ayi;
    const ayYaz = (d) => new Date(d + '-01T00:00').toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
    const aciklama = [
      `${asmTT.tam(t.tt)} / ${asmTT.tam(t.tavan)}`,
      `Hesaplanan TT / alınabilecek en yüksek TT`,
      t.nufus ? `Birim nüfusu: ${t.nufus.toLocaleString('tr-TR')} (${ayYaz(t.nufusDonem)})`
        : 'Birim nüfusu bilinmiyor: üst sınır nüfusa bakılmadan gösteriliyor.',
      guncel ? '' : `${ayYaz(ayi)} nüfusu henüz okunmamış. ${veri.sinaKesin ? 'SINA panelinden' : 'SINA verisi'} çekilince birlikte okunur.`,
      veri.otizmVar && !veri.otizm ? 'Otizm verisi yok, hesaba katılmadı.' : '',
    ].filter(Boolean).join('\n');
    return `
      <div class="asm-ozet-kutu asm-ozet-${asmTT.renk(t.tt, t.tavan, _ttEsikAyar)}" title="${_kacis(aciklama)}">
        <div class="asm-ozet-sayi asm-ozet-tt">${m.tt}<small> / ${m.tavan}</small></div>
        <div class="asm-ozet-etiket">TT${guncel ? '' : ' <span>(nüfus?)</span>'}</div>
      </div>`;
  }

  // ---- Panel içeriğini güncelle ----
  function panelGuncelle(veri) {
    const yukEl  = document.getElementById('asm-panel-yukleniyor');
    const icerik = document.getElementById('asm-panel-icerik');
    const hata   = document.getElementById('asm-panel-hata');
    if (!yukEl) return;

    // Veri yoksa ortadaki "Hedefleri Çek" tuşu yeter; kesinleşmiş ay yeniden çekilmez
    document.getElementById('asm-sina-cek').style.display = veri?.ok && !veri.sinaKesin ? '' : 'none';

    if (!veri || !veri.ok) {
      yukEl.style.display  = 'none';
      icerik.style.display = 'none';
      hata.style.display   = 'flex';
      return;
    }

    yukEl.style.display  = 'none';
    hata.style.display   = 'none';
    icerik.style.display = 'block';

    _sonVeri = veri; // eşik ayarı değişince yeniden render edebilmek için

    // Perf (düşük donanım): render çıktısını etkileyen her girdinin imzası
    // değişmediyse 18 kartlık innerHTML yeniden kurmayı + reflow'u atla.
    // Görünürlük yukarıda zaten ayarlandı; mevcut DOM doğru kalır.
    try {
      const _imza = JSON.stringify([
        veri.gunlukHedefler, veri.hyp_yapilan, veri.otizm,
        veri.mevcutAyMi, veri.sinaGuncelleme, veri.sinaKesin, veri.hypGuncelleme,
        veri.tt, _esikAyar, _ozetEsikAyar, _ttEsikAyar, _seciliAy, _seciliYil
      ]);
      if (_imza === _sonPanelImza) return;
      _sonPanelImza = _imza;
    } catch (e) { /* imza üretilemezse normal render'a devam */ }

    const hedefler = veri.gunlukHedefler || {};
    const hyp_veri = veri.hyp_yapilan   || {};

    // SINA "Devreden" eşik kuralı: bir tarama/izlemde yapılan/hedef oranı
    // %10 VE ÜZERİ ise SINA'dan gelen devreden sayısı mevcut yapılana eklenir;
    // %10 altında devir hesaba KATILMAZ (SINA pozitif performans politikası).
    // Eşik, devir EKLENMEDEN önceki yapılan/hedef oranına göre değerlendirilir.
    // Örn: KVR izlem yapılan=3 hedef=60 → %5 → devir yok; yapılan=6 → %10 → +devir.
    function _devirliYapilan(yapilan, hedef, devir) {
      if (!devir || devir <= 0 || !hedef || hedef <= 0) return yapilan;
      if (yapilan * 100 >= hedef * 10) return yapilan + devir; // %10 ve üzeri
      return yapilan;                                          // %10 altı → devir yok
    }

    // Özet hesapları
    const KHT_TURLER = [
      'DİYABET TARAMASI',
      'HİPERTANSİYON TARAMASI',
      'OBEZİTE TARAMASI',
      'KVR TARAMASI',
    ];

    // KHT yüzdesi (4 tarama programı, izlem hariç)
    let khtYapilan = 0, khtHedef = 0;
    // Genel HYP yüzdesi (tüm programlar)
    let toplamYapilan = 0, toplamHedef = 0;

    const yapilanBul = (tur, h) => _devirliYapilan(_hamYapilan(tur, h, hyp_veri), h.aylikHedef || 0, h.devir || 0);

    for (const [tur, h] of Object.entries(hedefler)) {
      if (tur === 'OTİZM TARAMASI') continue; // aşağıda ayrıca eklenir
      const yapilan_h = yapilanBul(tur, h);
      const aylik_h   = h.aylikHedef || 0;
      // Hedefi aşan tarama/izlem aggregate'e EN ÇOK hedefi kadar katkı verir.
      // (Aşan bir kalem, eksik kalemleri maskelemesin — KHT/HYP gerçek
      //  tamamlanma oranını yansıtsın. Per-kart gösterimi etkilenmez.)
      const katki_h = Math.min(yapilan_h, aylik_h);
      toplamYapilan += katki_h;
      toplamHedef   += aylik_h;
      if (KHT_TURLER.includes(tur)) {
        khtYapilan += katki_h;
        khtHedef   += aylik_h;
      }
    }

    // Otizm TARAMASI → HYP% toplamına dahil et (hedefler dışında ayrı alanda gelir).
    // Aynı kural: hedefi aşarsa en çok hedef kadar sayılır.
    if (veri.otizm?.hedef > 0) {
      toplamYapilan += Math.min(veri.otizm.yapilan || 0, veri.otizm.hedef);
      toplamHedef   += veri.otizm.hedef;
    }

    const khtYuzde = khtHedef > 0
      ? Math.min(100, Math.round((khtYapilan / khtHedef) * 100)) : 0;
    const hypYuzde = toplamHedef > 0
      ? Math.min(100, Math.round((toplamYapilan / toplamHedef) * 100)) : 0;

    const _oe = _ozetEsikAyar;
    const hypRenk = 'asm-ozet-' + asmTT.yuzdeRenk(hypYuzde, _oe.hypYesil, _oe.hypMavi);
    const khtRenk = 'asm-ozet-' + asmTT.yuzdeRenk(khtYuzde, _oe.khtYesil, _oe.khtMavi);

    document.getElementById('asm-ozet').innerHTML = `
      <div class="asm-ozet-kutu ${khtRenk}">
        <div class="asm-ozet-sayi">%${khtYuzde}</div>
        <div class="asm-ozet-etiket">KHT</div>
      </div>
      ${_ttKutusu(veri)}
      <div class="asm-ozet-kutu ${hypRenk}">
        <div class="asm-ozet-sayi">%${hypYuzde}</div>
        <div class="asm-ozet-etiket">HYP</div>
      </div>`;

    // Kaynak bilgisi
    const hypVarMi = Object.keys(hyp_veri).length > 0;
    const zaman    = veri.hypGuncelleme
      ? new Date(veri.hypGuncelleme).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
      : null;
    // "2026-12-28 02:05" → "28.12.2026 02:05"; başka biçim olduğu gibi yazılır
    const sinaZaman = String(veri.sinaGuncelleme || '—').replace(/^(\d{4})-(\d{2})-(\d{2})/, '$3.$2.$1');
    document.getElementById('asm-kaynak-bilgi').innerHTML =
      `<span>SINA <b>${_kacis(sinaZaman)}</b>${hypVarMi && zaman ? ` · HYP <b>${zaman}</b>` : ''}</span>`;

    // Kartlar — günlük değil, aylık yüzde bazlı.
    // M5: appendChild 17× yerine DocumentFragment ile tek pass.
    // innerHTML temizleme + fragment'e ekleme + tek replaceChildren →
    // reflow sayısı 17'den 1'e iner.
    const kartlarEl = document.getElementById('asm-kartlar');
    const kartFrag  = document.createDocumentFragment();
    let _kanserAyracEklendi = false;
    let _otizmKartEklendi   = false;

    // Kartın içi: üstte ad ve rozet, altta sayılar ve yüzde; çubuk kartın alt kenarındadır
    // Adın son sözcüğü (TARAMASI, İZLEMİ) ikinci satıra, sayıların soluna yazılır
    const _kartIci = (ad, rozet, renk, yuzde, yapilan, hedef) => {
      const son = ad.lastIndexOf(' ');
      return `
        <div class="asm-kart-baslik">
          <span class="asm-kart-tur">${_kacis(ad.slice(0, Math.max(son, 0)))}</span>
          <span class="asm-kart-rozet ${renk}">${rozet}</span>
        </div>
        <div class="asm-kart-detay">
          <span class="asm-kart-tur">${_kacis(ad.slice(son + 1))}</span>
          <span class="asm-kart-sayilar">
            <b>${yapilan}</b><span>yapılan</span>
            <b>${hedef}</b><span>hedef</span>
            <span class="asm-progress-yuzde ${renk}">%${yuzde}</span>
          </span>
        </div>
        <div class="asm-progress-bar">
          <div class="asm-progress-dolu ${renk}" style="width:${yuzde}%"></div>
        </div>`;
    };

    // Otizm Tarama kartı oluşturucu (kanserden önce veya en sona eklenir)
    function _otizmKartEkle() {
      if (_otizmKartEklendi || !veri.otizm) return;
      _otizmKartEklendi = true;
      const otizm   = veri.otizm;
      const oHedef  = otizm.hedef   || 0;
      const oYap    = otizm.yapilan || 0;
      const oYuzde  = oHedef > 0 ? Math.min(100, Math.round((oYap / oHedef) * 100)) : 0;
      const oEsik   = _esikGetir('OTİZM TARAMASI');
      const oTamam  = oYuzde >= oEsik.ust;
      const oRenk   = oTamam ? 'yesil' : oYuzde >= oEsik.alt ? 'mavi' : 'kirmizi';
      const oBorder = oTamam ? 'asm-kart-tamam' : (oRenk === 'mavi' ? 'asm-kart-mavi' : 'asm-kart-devam');
      const oRozet  = oTamam
        ? '✓ Tamamlandı'
        : (oYuzde >= oEsik.alt
            ? `Kalan min.(%${oEsik.ust}): ${Math.max(0, Math.ceil(oHedef * oEsik.ust / 100) - oYap)}`
            : `Kalan min.(%${oEsik.alt}): ${Math.max(0, Math.ceil(oHedef * oEsik.alt / 100) - oYap)}`);
      const oKart = document.createElement('div');
      oKart.className = `asm-kart ${oBorder}`;
      oKart.style.background = hexToRgba('#6d4c8e', 0.07);
      oKart.innerHTML = _kartIci('OTİZM TARAMASI', oRozet, oRenk, oYuzde, oYap, oHedef);
      oKart.style.setProperty('--kart-ad', '#6d4c8e');
      kartFrag.appendChild(oKart);
    }

    const SABIT_SIRA = [
      'HİPERTANSİYON TARAMASI',
      'HİPERTANSİYON İZLEM',
      'DİYABET TARAMASI',
      'DİYABET İZLEMİ',
      'KVR TARAMASI',
      'KVR İZLEMİ',
      'OBEZİTE TARAMASI',
      'OBEZİTE İZLEMİ',
      'YAŞLI SAĞLIĞI İZLEMİ',
      'KORONERARTER İZLEMİ',
      'İNME İZLEMİ',
      'KRONİK BOBREK İZLEMİ',
      'KOAH İZLEMİ',
      'ASTIM İZLEMİ',
      'KANSER KOLOREKTAL TARAMASI',
      'KANSER MAMOGRAFİ TARAMASI',
      'KANSER SERVİKS TARAMASI',
    ];
    const sirali = Object.entries(hedefler)
      .filter(([, h]) => h.aylikHedef > 0)
      .sort((a, b) => {
        const iA = SABIT_SIRA.indexOf(a[0]);
        const iB = SABIT_SIRA.indexOf(b[0]);
        if (iA === -1 && iB === -1) return 0;
        if (iA === -1) return 1;
        if (iB === -1) return -1;
        return iA - iB;
      });

    // Tarama türüne göre eşik değerleri — artık ayarlanabilir
    // (_esikGetir → hypAyarlar.esikler, varsayılan VARSAYILAN_ESIKLER).

    for (const [tur, h] of sirali) {
      // Otizm taraması HYP istatistik sayfasında yer alsa bile değer kullanılmaz —
      // kart, _otizmKartEkle() ile ayraçtan SONRA, mamografi'den önce çizilir.
      // Veri kaynağı veri.otizm (SINA scrape) — kanser gibi SINA-only davranış.
      if (tur === 'OTİZM TARAMASI') continue;
      const yapilan = yapilanBul(tur, h);

      const yuzde = h.aylikHedef > 0
        ? Math.min(100, Math.round((yapilan / h.aylikHedef) * 100)) : 0;

      const esik  = _esikGetir(tur);
      const tamam = yuzde >= esik.ust;
      const renk  = tamam ? 'yesil' : yuzde >= esik.alt ? 'mavi' : 'kirmizi';

      let rozetMetin;
      if (tamam) {
        rozetMetin = '✓ Tamamlandı';
      } else if (yuzde >= esik.alt) {
        const kalanUst = Math.ceil(h.aylikHedef * esik.ust / 100) - yapilan;
        rozetMetin = `Kalan min.(%${esik.ust}): ${Math.max(0, kalanUst)}`;
      } else {
        const kalanAlt = Math.ceil(h.aylikHedef * esik.alt / 100) - yapilan;
        rozetMetin = `Kalan min.(%${esik.alt}): ${Math.max(0, kalanAlt)}`;
      }

      // SINA-only ayraç (ay kesinleşmediyse) + Otizm kartı (ayraçtan SONRA, mamografi'den ÖNCE)
      if (HYP_OLMAYAN.has(tur) && !_kanserAyracEklendi) {
        if (!veri.sinaKesin) {
          const ayrac = document.createElement('div');
          ayrac.className = 'asm-sina-only-ayrac';
          ayrac.innerHTML = `<span class="asm-sina-only-uyari">⚠️ ${veri.otizmVar === false ? 'Kanser' : 'Otizm ve Kanser'} hedefleri yalnızca SINA'dan veri çekildiğinde güncellenir.</span>`;
          kartFrag.appendChild(ayrac);
        }
        _kanserAyracEklendi = true;
        // Otizm: ayraçtan hemen sonra (mamografi'nin üstünde) — SINA'dan veri
        _otizmKartEkle();
      }

      const kart = document.createElement('div');
      // border-left rengi progress bar rengiyle aynı olmalı
      const borderSinif = tamam ? 'asm-kart-tamam' : (renk === 'mavi' ? 'asm-kart-mavi' : 'asm-kart-devam');
      kart.className = `asm-kart ${borderSinif}${tur.startsWith('KVR ') ? ' asm-kart-uzun-ad' : ''}`;
      kart.innerHTML = _kartIci(turKisalt(tur), rozetMetin, renk, yuzde, yapilan, h.aylikHedef);

      // Hastalığa özgü renk uygula — başlık metni + kart arkaplanı
      const _hr = HASTALIK_RENK[tur];
      if (_hr) {
        kart.style.background = hexToRgba(_hr, 0.07);
        if (!HYP_OLMAYAN.has(tur)) kart.style.setProperty('--kart-ad', _hr);
      }

      kartFrag.appendChild(kart);
    }

    // Kanser kartı hiç yoksa Otizm kartını en sona ekle (edge case)
    _otizmKartEkle();
    // M5: Tüm kartlar fragment'te → tek seferde replaceChildren ile uygula.
    // 17× appendChild'ın neden olduğu layout reflow'unu 1'e indirir.
    kartlarEl.replaceChildren(kartFrag);
  }

  // ---- İstatistikleri oku (yalnızca "Takip İşlemi İstatistikleri" sekmesi
  //       zaten aktifken) ----
  // Sentetik sekme tıklaması KALDIRILDI: HYP'nin kendi sekme anchor'unu
  // programatik tıklamak isTrusted=false click üretiyordu. Artık veriler
  // yalnızca kullanıcı id=5 sekmesindeyken okunur; başka sekmedeyken panel
  // son bilinen (birim-bazlı cache'li) değerleri korur — {} dönerek.
  function hypVeriCek() {
    return new Promise(resolve => {
      const tab5Link  = document.querySelector(ISTAT_SEKME);

      // Sekme menüsü yoksa (farklı sayfa) → mevcut DOM'u oku (fallback)
      if (!tab5Link) { resolve(parseIstatistikler()); return; }

      // İstatistik sekmesi aktifse oku; değilse dokunma (cache korunur)
      if (tab5Link.getAttribute('aria-selected') === 'true') { resolve(parseIstatistikler()); return; }
      resolve({});
    });
  }

  // ---- Ana veri yükle ----
  let veriYukleniyor = false;
  let _bekleyenYukleme = false; // yükleme sürerken ay ya da birim değişti
  let sonVeriZamani  = 0;
  let sonBirimNo     = null;
  // Per-birim in-memory cache — disk cache miss/timeout fallback'i.
  // Tarama/izlem sub-sayfalarında hypVeriCek() boş dönüyor (stats DOM yok)
  // ve kayıt okuma geçici yavaş yanıt verirse _hypCacheGetir 4sn timeout ile {}
  // dönüyordu → panel SINA-only'a düşüyordu. Bu map oturum içinde her
  // birim için son başarılı veriyi tutar, disk fail durumunda devreye girer.
  // Cross-contamination yok: yalnızca AYNI birim için.
  const _hypYapilanPerBirim = {};
  const _hypOkumaZamani = {}; // sayfadan en son okunduğu an (kayıttan gelende yok)
  // Birim-bazlı HYP yapılan cache okuyucu. Yalnızca verilen birimNo'nun
  // cache'ini döndürür. Arka plan sessizse
  // 4sn timeout ile boş döner — veriYukle bloklanmaz.
  function _hypCacheGetir(birimNo) {
    return new Promise((resolve) => {
      let _bitti = false;
      const fin = (v) => { if (!_bitti) { _bitti = true; resolve(v || {}); } };
      try {
        chrome.runtime.sendMessage({ type: 'HYP_CACHE_GET', birimNo: birimNo || '' }, (cache) => {
          fin(chrome.runtime.lastError ? {} : (cache || {}));
        });
      } catch (e) { fin({}); }
      setTimeout(() => fin({}), 4000);
    });
  }

  async function veriYukle(zorla = false) {
    if (veriYukleniyor) {
      if (zorla || (seciliBirimNo() || sonBirimNo) !== sonBirimNo) _bekleyenYukleme = true;
      return;
    }

    // Öncelik sırası:
    //   1) DOM'dan kurum dropdown'undan oku (HYP açıkken doğru kaynak)
    //   2) DOM'da yoksa (SPA nav anı / dropdown geçici render) → sonBirimNo
    //      (kullanıcının son aktif seçimi — görevlendirme birimine geçtiyse
    //      5dk timer'ında lisans birimine geri DÖNMESİN)
    //   3) Hiç değer yoksa arka plan kayıtlı ilk birimi kullanır
    const birimNo = seciliBirimNo() || sonBirimNo;
    const birimDegisti = birimNo !== sonBirimNo;
    if (!zorla && !birimDegisti && Date.now() - sonVeriZamani < 60000) return;

    veriYukleniyor = true;
    sonBirimNo = birimNo;

    if (zorla || birimDegisti) {
      const yukEl  = document.getElementById('asm-panel-yukleniyor');
      const icerik = document.getElementById('asm-panel-icerik');
      const hata   = document.getElementById('asm-panel-hata');
      if (yukEl)  yukEl.style.display  = 'flex';
      if (icerik) icerik.style.display = 'none';
      if (hata)   hata.style.display   = 'none';
    }

    // Panel başlığı DAİMA gösterilen VERİNİN ait olduğu birimden yazılır
    // (sinaVeri.birimNo). Yerel birimNo'dan erken yazılırsa, SINA cache'inde
    // o birim yoksa background başka birim döndürdüğünde başlık veriyle
    // ÇELİŞİR (eski bug: başlık "37", veri 031). Bu yüzden başlık yalnızca
    // GET_HEDEFLER yanıtı geldiğinde, gerçek veri birimiyle set edilir.
    function _basligiYaz(no) {
      const titleEl = document.querySelector('#asm-panel-header .asm-panel-title');
      if (!titleEl) return;
      titleEl.textContent = no ? `${no} AHB Aylık Hedefler` : 'Aylık Hedefler';
    }

    const { ay: istAy, yil: istYil } = seciliAyGetir();
    const simdi = new Date();
    const mevcutAyMi = istAy === simdi.getMonth() && istYil === simdi.getFullYear();

    // try/catch wrapper: sendMessage synchronous throw atabilir (extension
    // reload sırasında). Yakalanmayan async callback rejection'ı önlemek için.
    let _gonderildi = false;
    try {
      chrome.runtime.sendMessage({ type: 'GET_HEDEFLER', birimNo, ay: istAy, yil: istYil }, async (sinaVeri) => {
        try { await _veriCekCallback(sinaVeri, birimNo, mevcutAyMi); }
        catch (e) { /* Extension context invalidated vb. — sessizce geç */ }
        veriYukleniyor = false;
        if (_bekleyenYukleme) { _bekleyenYukleme = false; veriYukle(true); }
      });
      _gonderildi = true;
    } catch (_) { veriYukleniyor = false; }
    if (!_gonderildi) return;
    async function _veriCekCallback(sinaVeri, birimNo, mevcutAyMi) {
      if (chrome.runtime.lastError) { panelGuncelle(null); return; }

      // Başlık = verinin GERÇEKTEN ait olduğu birim (background'ın
      // çözümlediği). Böylece başlık ile kartlar asla farklı birim
      // gösteremez. Veri yoksa "Aylık Hedefler" kalır.
      if (sinaVeri && sinaVeri.ok) {
        _basligiYaz(sinaVeri.birimNo || birimNo);
      }

      let hyp_yapilan = {};

      // Sadece mevcut ay seçiliyse HYP'den veri çek
      if (mevcutAyMi) {
        try { hyp_yapilan = await hypVeriCek(); } catch (e) { /* sessiz */ }
      }

      // HYP'den veri geldiyse o BİRİM için cache'e kaydet; gelmediyse
      // (oturum kapalı) YALNIZCA istenen birimin cache'li yapılanını kullan.
      // Böylece bir birimin yapılanı diğerinin görünümüne KARIŞMAZ.
      const hypVeriGeldi = Object.keys(hyp_yapilan).length > 0;
      if (hypVeriGeldi) {
        _hypYapilanPerBirim[birimNo] = hyp_yapilan;
        _hypOkumaZamani[birimNo] = new Date().toISOString();
        try { chrome.runtime.sendMessage({ type: 'HYP_CACHE_SAVE', birimNo, cache: hyp_yapilan }); }
        catch (_) { /* context invalidated — disk cache atlandı, in-memory yine de var */ }
      } else if (mevcutAyMi) {
        // 1) Kayıtlı veri — birim bazlı
        const c = await _hypCacheGetir(birimNo);
        if (c && Object.keys(c).length > 0) {
          hyp_yapilan = c;
          _hypYapilanPerBirim[birimNo] = c; // in-memory'i de tazele
        } else if (_hypYapilanPerBirim[birimNo] && Object.keys(_hypYapilanPerBirim[birimNo]).length > 0) {
          // 2) Disk yok/timeout → in-memory fallback (aynı birim için, oturum içi)
          hyp_yapilan = _hypYapilanPerBirim[birimNo];
        }
        // Hiçbiri yoksa hyp_yapilan {} kalır → sadece SINA değeri (eski davranış)
      }
      // Geçmiş ay seçiliyse hyp_yapilan {} kalır → sadece SINA verisi gösterilir

      let birlesik = sinaVeri ? { ...sinaVeri, hyp_yapilan, mevcutAyMi } : null;

      if (birlesik?.ok) {
        const g = { ...birlesik.gunlukHedefler };

        // SINA'nın kendi "yapılan" değeri ayrı alanda tutulur; oranlar
        // panelGuncelle içinde hesaplanır.
        for (const [k, h] of Object.entries(g)) {
          g[k] = { ...h, sinaDaYapilan: h.yapilan || 0, devir: h.devir || 0 };
        }

        birlesik = { ...birlesik, gunlukHedefler: g, hyp_yapilan, hypGuncelleme: _hypOkumaZamani[birimNo] || null };
        birlesik.tt = await _ttGetir(birlesik, birlesik.birimNo || birimNo);
      }

      panelGuncelle(birlesik);
      sonVeriZamani  = Date.now();
      if (_rehber?.basildi) {
        const istenen = !_rehber.birimNo || asmOrtak.noSade(birimNo) === asmOrtak.noSade(_rehber.birimNo);
        if (hypVeriGeldi && istenen) _rehberBitir();
        else _rehber.basildi = false; // okunamadı: tuş yeniden işaretlenir
      }
    } // _veriCekCallback fonksiyon kapanışı
  }

  // SINA tablosundan gelen metin HYP sayfasına HTML olarak yazılmadan kaçışlanır
  const _kacis = (s) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

  function turKisalt(tur) {
    return tur
      .replace('KANSER KOLOREKTAL TARAMASI', 'KOLOREKTAL TARAMASI')
      .replace('KANSER MAMOGRAFİ TARAMASI',  'MAMOGRAFİ TARAMASI')
      .replace('KANSER SERVİKS TARAMASI',    'SERVİKS TARAMASI')
      .replace(/^KVR /, 'KARDİYOVASKÜLER ');
  }

  // ---- Başlat ----
  // Modül-değişkeni: panelin varsayılan açık olup olmadığı (settings.html
  // → "Varsayılan açık" toggle). DOM oluşmadan önce set edilir.
  let _panelAcikVarsayilan = true;
  function _panelOlusturVeBaslat() {
    // Panel genişliği + varsayılan açık ayarını oku; DOM oluşmadan önce
    // set edilir → flicker yok ve panel-acik sınıfı doğru başlangıçta uygulanır.
    chrome.storage.local.get('hypAyarlar', (r) => {
      _panelGenislik = r.hypAyarlar?.panelGenislik || 360;
      // Varsayılan true; ayar yoksa true. Açıkça false ise kapalı.
      _panelAcikVarsayilan = r.hypAyarlar?.panelAcik !== false;
      domOlustur();
      setTimeout(() => { if (_headerAcFn) { _headerAcFn(true); _headerAcFn = null; } }, 80);
      setTimeout(() => { veriYukle(true); birimIzleyiciBaslat(); }, 1200);
      chrome.runtime.sendMessage({ type: 'HYP_TALEP_KONTROL' }, (talep) => {
        if (!chrome.runtime.lastError && talep) _rehberBaslat(talep.birimNo);
      });
    });
  }

  function baslat() {
    _panelOlusturVeBaslat();
    // Perf: sekme arka plandayken periyodik yenileme yapma; görünür
    // olunca bir kez tazele (renk + veri). Düşük donanım/pil kazancı.
    setInterval(() => { if (!document.hidden) veriYukle(false); }, 5 * 60 * 1000);
    // Görünür olunca veriyi bir kez tazele (renk: 2sn'lik interval
    // hidden-guard'lı olduğundan görünür olunca kendiliğinden uygular).
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) veriYukle(false);
    });
  }

  chrome.runtime.onMessage.addListener((msg, _gonderen, yanitla) => {
    if (msg.type === 'HYP_YENILE_ISARETLE') {
      _rehberBaslat(msg.birimNo);
      yanitla({ ok: true });
    }
    if (msg.type === 'SINA_KAYIT_YOK') {
      // SINA'da bu ayın hedefi yok: tuş bunu yazar, sonra yeniden açılır
      for (const tus of _sinaTuslari()) {
        if (!tus.dataset.yukleniyor) continue;
        _sinaTusuAc(tus, 'ℹ️ Kayıt yok');
        setTimeout(() => { if (!tus.dataset.yukleniyor) _tusYaz(tus); }, 8000);
      }
    }
    if (msg.type === 'SINA_GUNCELLENDI') {
      for (const tus of _sinaTuslari()) {
        if (!tus.dataset.yukleniyor) continue;
        _sinaTusuAc(tus, '✅ Güncellendi');
        setTimeout(() => { if (!tus.dataset.yukleniyor) _tusYaz(tus); }, 3000);
      }
      setTimeout(() => { aySeciciDoldur(seciliBirimNo(), true); veriYukle(true); }, 500);
    }
  });

  // Birim dropdown değişikliğini izle (dar scope - sadece dropdown alanı).
  // Kutu geç çizilebilir ya da yeniden oluşturulabilir: 2 sn'lik denetim yeniden çağırır.
  let _izlenenBirimKutusu = null;
  let _birimIzleyici = null;
  function birimIzleyiciBaslat() {
    if (_izlenenBirimKutusu?.isConnected) return;
    const hedef = document.querySelector('p-select[optionlabel="OrganizationName"]') ||
                  document.querySelector('.selected-organization-text-div')?.parentElement;
    if (!hedef) return;
    _birimIzleyici?.disconnect();
    _izlenenBirimKutusu = hedef;

    let saklaTimer = null;
    const denetle = () => {
      clearTimeout(saklaTimer);
      saklaTimer = setTimeout(_birimleriSakla, 250); // liste açılınca seçenekler çizilsin
      const birimNo = seciliBirimNo();
      if (birimNo && birimNo !== sonBirimNo) {
        setTimeout(() => {
          aySeciciDoldur(birimNo); // birime göre ayları filtrele
          veriYukle(false);
        }, 300);
      }
    };
    denetle();
    _birimIzleyici = new MutationObserver(denetle);
    _birimIzleyici.observe(hedef, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label', 'aria-expanded'] });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', baslat);
  } else {
    baslat();
  }
})();
