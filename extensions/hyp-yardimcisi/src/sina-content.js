// ============================================================
// sina-content.js — SINA Pozitif Performans Hekim Ekranı
//
// Panel Mimarisi:
//   Sağ orta kayar panel (sağ kenar toggle butonu)
//   Kullanıcı "Hedefleri Çek" tuşuna basar → veri çekme başlar
//   Giriş sayfası: "SİNA'ya giriş yapınız" mesajı
//
// Veri çekme akışı:
//   1. Hekim Ekranı yıl + ay süzgeciyle açılır
//   2. Tablo, SINA'nın kendi yanıtından okunur; sunucunun bildirdiği satır sayısına ulaşılmadan geçilmez
//   3. SINA'da o ayın kaydı yoksa → "kayıt yok" gösterilir, eksik sayılmaz, isteyen sekmeye dönülür
//   4. Birlikte: otizm (Mayıs 2026 öncesinde yok) ve birimlerin nüfusu (sina-maas.js).
//      Muayene, memnuniyet, aşı ve izlemler yalnız maaş sayfası istediyse okunur
// ============================================================

(function () {
  'use strict';

  // SINA auth sayfası mı (/auth/login, /auth/sso-login, /auth/callback ...).
  // Content script OAuth'u BOZMAZ (ağ patch'lemez; o MAIN-world interceptor'dı
  // ve manifest'te /auth/* hariç). Ancak auth sayfalarında NAVİGASYON/scrape
  // tetiklenmesin diye basla() burada erken çıkar — yalnız panel iskeleti.
  // SPA ile auth→veri sayfasına geçince (reload yok) _routeIzle paneli başlatır.
  function _authSayfasiMi() {
    return /^\/auth(\/|$)/i.test(location.pathname);
  }

  // ── SINA sayfa adresleri ──────────────────────────────────
  const SHOWCASE_URL = 'https://sina.saglik.gov.tr/showcases';
  const HEKIM_URL    = SHOWCASE_URL + '/SC-DBBEMXEEDFCCEAB/SCI-2N8Y5C2ADDC1FCD';
  const OTIZM_URL    = SHOWCASE_URL + '/SC-DBBEMXEEDFCCEAB/SCI-4N2O921XV9IX02M';

  // ── Filtre Widget ID'leri (SINA DB sabitleri — showcase ID'den bağımsız) ──
  // Değişirse DOM'dan yeniden keşfedilebilir; showcase/content ID'lerinden farklı
  const HEKIM_AY_WIDGET      = '252840';  // Hekim Ekranı – Ay filtresi
  const HEKIM_YIL_WIDGET     = '252916';  // Hekim Ekranı – Yıl filtresi
  const OTIZM_DONEM_WIDGET   = '372137';  // Otizm – Performans Dönemi (legacy, hâlâ set ediliyor)
  const OTIZM_YAPILAN_WIDGET = '372145';  // Otizm – Yapılan Tarama Dönemi (legacy, hâlâ set ediliyor)
  // Yeni Otizm ekranı (SCI-4N2O921XV9IX02M) tek "Ay" filtresi kullanıyor;
  // UYGULA bastığında ÜÇ parametreyi birden set ediyor (372137 + 372145 + bu yeni ID).
  // Backend'in hangisini tükettiği belirsiz → SINA'nın kendi davranışını birebir
  // taklit etmek için üçü de gönderilir.
  const OTIZM_AY_WIDGET_YENI = 'dbmfl-0eebb5447f112m8'; // Yeni "Ay" filtresi widget ID
  // AHB (birim) filtresi — görevlendirmeli hekimde her birimi AYRI çekmek için.
  // Değer: birimin tam adı (Hekim tablosundaki ad ile birebir aynı).
  // URL'de encodeURIComponent ile gönderilir.
  const OTIZM_AHB_WIDGET = '372121';
  const OTIZM_KOD_WIDGET = '372133'; // Zorunlu "Birim Kodu" filtresi

  // ── Navigasyon Metin Etiketleri (showcase ID değişse bile stabili) ──
  const HEKIM_VITRIN_METIN = 'Pozitif Performans AHB';
  const HEKIM_EKRAN_METIN  = 'Pozitif Performans Hekim Ekranı';
  // 'Otizm Tarama' — hem eski ('Otizm Tarama Performansı') hem yeni
  // ('Otizm TaramaPerformansı-AHB', boşluksuz) metni kapsayan stabil substring.
  const OTIZM_EKRAN_METIN  = 'Otizm Tarama';

  // Hekim Ekranı Ay dropdown değerleri. Bu ekran "AGUSTOS", "SUBAT" yazar;
  // memnuniyet ekranı ise "AĞUSTOS", "ŞUBAT" ister (sina-maas.js), ortaklaştırılamaz.
  const HEKIM_AY_ADLARI = ['OCAK','SUBAT','MART','NISAN','MAYIS','HAZIRAN','TEMMUZ','AGUSTOS','EYLÜL','EKIM','KASIM','ARALIK'];
  const AY_ISIM         = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];

  // ── State ─────────────────────────────────────────────────
  let _panelAcik     = true;
  let _panelGenislik = 300;
  // Kart rengi: ayarlardaki KHT başarı aralığı (hyp-content.js ile aynı varsayılan)
  let _khtEsik       = { khtYesil: 90, khtMavi: 70 };
  let _otoAktif      = false;
  let _otizmSonuc    = null;
  // Çekimi HYP paneli ya da maaş sayfası istediyse talebi (kullanıcı bu panelden başlattıysa null).
  // `maas` doluysa muayene, memnuniyet, aşı, izlemler de okunur. Tekrar Dene bu talebi yeniden açar; bitince isteyen sekmeye dönülür.
  let _talep         = null;

  // Seçili ay/yıl (panelden)
  let _secAy  = new Date().getMonth();
  let _secYil = new Date().getFullYear();

  // Scrape durumu
  let scrapeYapildi       = false;

  // SINA'nın tablo yanıtları: çerçeve adı ('' = bu sayfa) → son tablo (sina-interceptor.js). sina-maas.js de kullanır.
  const _tablolar = globalThis.asmSinaTablo = new Map();
  document.addEventListener('__sina_api_veri__', (e) => {
    try { const t = JSON.parse(e.detail); _tablolar.set(t.cerceve, t); } catch {}
  });

  // Birlikte açılan çerçevelerden biri bazen yarıda kalır (hiçbir dosya ya da veri istemez). Dönen işlev, tablo
  // sorgusu başlamadan 15 sn boyunca hiçbir şey yüklenmediyse true verir; yavaş ama ilerleyen çerçeve beklenir.
  const takilmaIzle = globalThis.asmTakilmaIzle = (f) => {
    let adet = -1, an = Date.now();
    return () => {
      if (f.dataset.sorgu) return false;
      const n = f.contentWindow?.performance?.getEntriesByType('resource').length ?? 0;
      if (n !== adet || n >= 250) [adet, an] = [n, Date.now()]; // tarayıcı en çok 250 kayıt tutar
      return Date.now() - an > 15000;
    };
  };

  // ── Yardımcı: Promise bekle ───────────────────────────────
  function bekle(ms) { return new Promise(r => setTimeout(r, ms)); }

  // ── Yardımcı: Path bekle ─────────────────────────────────
  function sparBekle(path, ms = 10000) {
    return new Promise(resolve => {
      const baslangic = Date.now();
      const kontrol = () => {
        if (window.location.pathname.startsWith(path)) { resolve(); return; }
        if (Date.now() - baslangic > ms) { resolve(); return; }
        setTimeout(kontrol, 200);
      };
      kontrol();
    });
  }

  // ── Vue Router URL filtre köprüsü ─────────────────────────
  // filtre : "WIDGET_ID1=DEGER1&WIDGET_ID2=DEGER2" ham string
  // path   : hedef path (varsayılan: mevcut path)
  // MAIN world bridge'i router.push({ path, query:{ filters } }) çağırır.
  // Dropdown yerine SINA'nın kendi URL-filtre mekanizmasını tetikler → çok daha hızlı.
  function routerPush(filtre, path) {
    return new Promise(resolve => {
      const zaman = setTimeout(() => {
        document.removeEventListener('__ASM_ROUTER_PUSH_DONE__', h);
        resolve(false);
      }, 4000);
      const h = e => {
        clearTimeout(zaman);
        document.removeEventListener('__ASM_ROUTER_PUSH_DONE__', h);
        resolve(!!e.detail);
      };
      document.addEventListener('__ASM_ROUTER_PUSH_DONE__', h);
      document.dispatchEvent(new CustomEvent('__ASM_ROUTER_PUSH__', {
        detail: JSON.stringify({ filtre: filtre || '', path: path || window.location.pathname }) // metin: Firefox'ta nesne geçmez
      }));
    });
  }

  // ── Yardımcı: SPA Navigasyon ──────────────────────────────
  // Öncelik: URL tabanlı link → metin tabanlı link → üst vitrin üzerinden
  // Son çare: routerPush (pushState+popstate kullanılmaz — SINA router bug'ı)
  //
  // ekranMetin : tab/link metninin bir kısmı (showcase ID değişince devreye girer)
  // vitrinMetin: üst showcase grubunun metni (iç içe navigasyon için)
  async function navGit(hedefUrl, ekranMetin, vitrinMetin) {
    const hedefPath = new URL(hedefUrl).pathname;

    // ── SINA SPA hazırlık beklemesi ───────────────────────────
    // Login sonrası dashboard'a yönlendirmede Vue/React mount henüz tamamlanmamış
    // olabilir; navigation menüsü (showcase linkleri) görünene kadar max 5sn bekle.
    // Bu olmadan linkBul boş döner → fallback routerPush erken çalışır → URL push
    // edilir ama framework yakalamaz → sayfa hatalı state'te kalır.
    if (document.readyState !== 'complete') {
      await new Promise(r => window.addEventListener('load', r, { once: true }));
    }
    const navHazirlikBaslangic = Date.now();
    while (Date.now() - navHazirlikBaslangic < 5000) {
      // SINA navigation: showcase linkleri (sol menü) — bunlardan en az 1 tane varsa SPA hazır
      const navHazir = document.querySelector('a[href*="/showcase/"]') ||
                       document.querySelector('nav a, .menu a, .sidebar a');
      if (navHazir) break;
      await bekle(200);
    }

    // URL veya metin ile link bul
    function linkBul(path, metin) {
      let l = path ? document.querySelector(`a[href*="${path}"]`) : null;
      if (!l && metin) {
        l = [...document.querySelectorAll('a')]
          .filter(a => a.offsetParent !== null)
          .find(a => a.textContent.trim().includes(metin));
      }
      return l;
    }

    // 1. Direkt link (URL veya metin)
    let link = linkBul(hedefPath, ekranMetin);

    if (!link) {
      // 2. Üst showcase grubuna git → sonra direkt linki ara
      const parentPath = hedefPath.split('/').slice(0, -1).join('/');
      const parentLink = linkBul(parentPath, vitrinMetin);
      if (parentLink) {
        parentLink.click();
        await sparBekle(parentPath, 8000);
        await bekle(1200);
        link = linkBul(hedefPath, ekranMetin);
      }
    }

    if (!link) {
      // 3. Router push (son çare — pushState+popstate YOK)
      const ok = await routerPush('', hedefPath);
      if (!ok) window.history.pushState({}, '', hedefUrl);
      await sparBekle(hedefPath, 8000);
      await bekle(1500);
      return;
    }

    link.click();
    await sparBekle(new URL(link.href).pathname, 10000); // ekran kimliği değiştiyse bağlantınınki geçerlidir
    await bekle(1500);
  }

  // ── Login sayfası tespiti ─────────────────────────────────
  function loginSayfasiMi() {
    if (document.querySelector('input[type="password"]')) return true;
    if (document.body?.id?.toLowerCase().includes('login')) return true;
    if ([...document.body.classList].some(c => c.toLowerCase().includes('login'))) return true;
    return false;
  }

  // ── Scraping Yardımcıları (orijinal) ─────────────────────

  function birimNumarasi(ad) {
    return asmOrtak.birimNo(ad) ?? (ad + '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  const _kacis = (s) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

  function guncellemeTarihiAl() {
    const txt = document.body.textContent; // bir kez oku
    const m = txt.match(/G[üu]ncelleme\s+Tarihi[:\s]+(\d{4}-\d{2}-\d{2}[^0-9]\d{2}:\d{2})/i);
    if (m) return m[1];
    const m2 = txt.match(/(\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2})/);
    return m2 ? m2[1] : new Date().toLocaleString('tr-TR');
  }

  function mapSatirSayisi(birimMap) {
    return Object.values(birimMap)
      .reduce((t, b) => t + Object.keys(b).filter(k => k !== '_tam').length, 0);
  }

  // ── Turboard tablo hücre değeri okuma ─────────────────────
  // Yeni SINA tablosu: <td class="cell"><div class="cell-container" data-value="...">
  // data-value ham sayısal/metinsel değeri taşır — formatlı text'ten (% 71,4 ) daha güvenilir.
  // data-value yoksa (ör. "Evet"/"Hayır" bazı sürümlerde attr'siz) .cell-text içeriğine düş.
  function turboardDegerAl(td) {
    if (!td) return '';
    const container = td.querySelector('.cell-container');
    if (container) {
      const dv = container.getAttribute('data-value');
      if (dv !== null && dv.trim() !== '') return dv.trim();
    }
    const textEl = td.querySelector('.cell-text');
    if (textEl) return textEl.textContent.trim();
    return td.textContent.trim();
  }

  // Skeleton (yüklenme) hücresi mi? — veri henüz gelmemiş placeholder satır
  function turboardSkeletonMi(tr) {
    return !!tr.querySelector('.pivot-skeleton-cell');
  }

  function satirlariTopla(birimMap) {
    // Yeni Turboard tablosu (Vuetify tabanlı) — eski ReactVirtualized yerine geldi.
    // Her satır <tr class="turboard-table-row"> (zebra alternatif satırlarda),
    // hücreler sırayla: Birim Adı, Kronik Hastalık, Aylık Gereken, Yapılan,
    // Devreden, Gerçekleşme Oranı, Devirli Yüzde, Devirli Yüzde Dahil mi?
    const satirlar = document.querySelectorAll('table.turboard-table tbody tr.turboard-table-row');
    for (const tr of satirlar) {
      if (turboardSkeletonMi(tr)) continue; // henüz yüklenmemiş satır — atla, sonraki taramada tekrar denenir

      const hucreler = tr.querySelectorAll('td.cell');
      if (hucreler.length < 4) continue;

      const birimAd        = turboardDegerAl(hucreler[0]);
      const kronikHastalik = turboardDegerAl(hucreler[1]).toUpperCase();
      const aylikGereken   = parseInt(turboardDegerAl(hucreler[2]), 10);
      const yapilan        = parseInt(turboardDegerAl(hucreler[3]), 10);
      // Sütun 4 = "Devreden" (önceki dönemden devreden tarama/izlem sayısı).
      // HYP panelde %10 eşik kuralıyla mevcut yapılana eklenir.
      const devir          = hucreler.length > 4 ? parseInt(turboardDegerAl(hucreler[4]), 10) : NaN;

      if (!birimAd || !kronikHastalik || isNaN(aylikGereken)) continue;
      const birimNo = birimNumarasi(birimAd);
      if (!birimMap[birimNo]) birimMap[birimNo] = { _tam: birimAd };
      if (!birimMap[birimNo][kronikHastalik]) {
        birimMap[birimNo][kronikHastalik] = {
          aylikGereken,
          yapilan: isNaN(yapilan) ? 0 : yapilan,
          devir:   isNaN(devir)   ? 0 : devir
        };
      }
    }
  }

  // ── Turboard: kaydırarak TÜM satırları okuma ──────────────
  // Satırlar DOM'da baştan var ama içerikleri yalnız görünüme kaydırılınca
  // yükleniyor (öncesinde .pivot-skeleton-cell); 50 satırdan sonrası da dibe
  // inilince ekleniyor. Kaydırmadan okumak birimleri eksik bırakır.
  function turboardKaydirici(tablo) {
    for (let el = tablo.parentElement; el; el = el.parentElement) {
      const o = getComputedStyle(el).overflowY;
      if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 5) return el;
    }
    return null;
  }

  function skeletonSatirlari(tablo) {
    return [...tablo.querySelectorAll('tbody tr.turboard-table-row')].filter(turboardSkeletonMi);
  }

  function gorunurSkeletonVar(tablo, kap) {
    const k = kap.getBoundingClientRect();
    return skeletonSatirlari(tablo).some(tr => {
      const r = tr.getBoundingClientRect();
      return r.bottom > k.top && r.top < k.bottom;
    });
  }

  async function turboardTumunuOku(birimMap) {
    const sonZaman = Date.now() + 60000;
    let kap = null;

    // En fazla 3 tur: skeleton kalan satır olursa baştan tekrar kaydır
    for (let tur = 0; tur < 3 && Date.now() < sonZaman; tur++) {
      let tablo = document.querySelector('table.turboard-table');
      if (!tablo) return;
      kap = turboardKaydirici(tablo);
      if (kap) kap.scrollTop = 0;

      let sabit = 0, oncekiImza = '';
      while (Date.now() < sonZaman) {
        tablo = document.querySelector('table.turboard-table');
        if (!tablo) return;
        if (!kap || !kap.isConnected) kap = turboardKaydirici(tablo);

        // Görünen satırların dolmasını bekle (en çok 4 sn)
        for (let i = 0; i < 20 && kap && gorunurSkeletonVar(tablo, kap); i++) await bekle(200);
        satirlariTopla(birimMap);
        panelMesajGoster(`🔍 Tablo okunuyor... ${mapSatirSayisi(birimMap)} satır`);

        if (kap && kap.scrollTop + kap.clientHeight < kap.scrollHeight - 2) {
          kap.scrollTop += Math.floor(kap.clientHeight * 0.6);
          sabit = 0;
          await bekle(350);
          continue;
        }
        // Dipteyiz: yeni satır eklenebilir — 4 kontrol boyunca değişmezse bitti
        const imza = [kap?.scrollHeight, mapSatirSayisi(birimMap), skeletonSatirlari(tablo).length].join('|');
        sabit = imza === oncekiImza ? sabit + 1 : 0;
        oncekiImza = imza;
        // Tablo 50'lik parçalarla gelir ve toplam yazmaz. Sayı 50'nin tam katıysa
        // sonraki parça yolda olabilir (yavaş sunucu): 1,6 sn yerine ~10 sn beklenir.
        const parcaSonu = tablo.querySelectorAll('tbody tr.turboard-table-row').length % 50 === 0;
        if (sabit >= (parcaSonu ? 25 : 4)) break;
        await bekle(400);
      }
      if (!skeletonSatirlari(tablo).length) break;
    }
    if (kap) kap.scrollTop = 0;
  }

  // scrapeYap: Veriyi kazır, panelGuncelle ÇAĞIRMAZ — veriyi döndürür
  // toplam: sunucunun bildirdiği satır sayısı (biliniyorsa)
  async function scrapeYap(secAy, secYil, toplam = 0) {
    if (scrapeYapildi) return null;
    if (!document.querySelector('table.turboard-table')) return null;

    const birimMap = {};
    await turboardTumunuOku(birimMap);

    // Yüklenemeyen satır kaldıysa "okunan/beklenen" farkı panelde görünür
    const tablo = document.querySelector('table.turboard-table');
    const kalan = tablo ? skeletonSatirlari(tablo).length : 0;
    return _birimMapToScrapeData(birimMap, Math.max(mapSatirSayisi(birimMap) + kalan, toplam), secAy, secYil);
  }

  // ── Hedef tablosu: SINA'nın yanıtından ────────────────────
  // Yalnız istenen ayın ve yılın sorgusu kabul edilir.
  const suzgecDogru = (t, secAy, secYil) => t.suzgec.includes(HEKIM_AY_ADLARI[secAy]) && t.suzgec.includes(String(secYil));

  function hekimTablosu(secAy, secYil) {
    const t = _tablolar.get('');
    if (!t || !suzgecDogru(t, secAy, secYil)) return null;
    const sutunlar = ['birim_adi', 'kronik_hastalik', 'Aylık Gereken', 'Yapılan', 'Devreden'].map(b => t.basliklar.indexOf(b));
    return sutunlar.includes(-1) ? null : { ...t, sutunlar };
  }

  // Tablonun tamamı gelince döner. İlk yanıtta en çok 50 satır bulunur; SINA kalanını tablo dibe inince ister.
  // Yanıt hiç tanınmazsa ya da kalan satırlar gelmezse eldekiyle (ya da null) döner; o zaman ekrandan okunur.
  // sorgulandi: ekran açılıp sorgu gönderilince bir kez çağrılır.
  async function hekimTablosuBekle(secAy, secYil, sorgulandi, sure = 45000) {
    const son = Date.now() + sure;
    let satir = -1, gelis = 0, kaydirma = 0, cizildi = 0, yaziBakis = 0;
    while (Date.now() < son) {
      const t = hekimTablosu(secAy, secYil), simdi = Date.now();
      if (sorgulandi && document.querySelector('table.turboard-table')) { sorgulandi(); sorgulandi = null; }
      if (t) {
        if (t.satirlar.length >= t.toplam) return t;
        if (t.satirlar.length !== satir) {
          [satir, gelis, kaydirma] = [t.satirlar.length, simdi, 0];
          panelMesajGoster(`🔍 Tablo okunuyor... ${satir}/${t.toplam} satır`);
        }
        if (simdi - gelis > 12000) return t;
        const tablo = document.querySelector('table.turboard-table');
        const kap = tablo && turboardKaydirici(tablo);
        if (kap && simdi - kaydirma > 1500) {
          if (kaydirma) { kap.scrollTop = 0; await bekle(100); } // dipte takıldıysa kaydırma olayı yeniden doğsun
          kap.scrollTop = kap.scrollHeight;
          kaydirma = simdi;
        }
      } else if (hekimEkraniCizildi()) { // satırlar ekranda ama yanıt tanınmadı
        cizildi ||= simdi;
        if (simdi - cizildi > 3000) return null;
      } else if (simdi - yaziBakis > 1000) { // sayfanın bütün metni okunur, seyrek bakılır
        yaziBakis = simdi;
        if (kayitYokYazisi(document)) return null; // boşluğu tabloVeyaBosBekle doğrular
      }
      await bekle(100);
    }
    return hekimTablosu(secAy, secYil);
  }

  function tablodanHedefler(t, secAy, secYil) {
    const birimMap = {};
    for (const r of t.satirlar) {
      const [birimAd, hastalik, gereken, yapilan, devir] = t.sutunlar.map(i => r[i]);
      const aylikGereken = parseInt(gereken, 10);
      if (!birimAd || !hastalik || isNaN(aylikGereken)) continue;
      const birim = birimMap[birimNumarasi(birimAd)] ??= { _tam: birimAd };
      birim[hastalik.trim().toUpperCase()] ??= { aylikGereken, yapilan: parseInt(yapilan, 10) || 0, devir: parseInt(devir, 10) || 0 };
    }
    return _birimMapToScrapeData(birimMap, mapSatirSayisi(birimMap), secAy, secYil);
  }

  // ── Tablo veya "Sonuç Bulunamadı" Bekleme ─────────────────
  const kayitYokYazisi = (doc) => /uygun veri yok/i.test(doc.body?.innerText || '');

  // SINA bazen tabloyu önce yalnız 2 BOYUT sütunuyla (Birim Adı + Kronik Hastalık) çizer; ölçü sütunları birkaç
  // yüz ms sonra gelir. Tam o anda okunursa satırlar atlanır → EKSİK VERİ. Bu yüzden en az bir iskelet-olmayan
  // satırın TAM sütun setine (>=5 td.cell: Birim, Hastalık, Gereken, Yapılan, Devreden) sahip olması aranır.
  function hekimEkraniCizildi() {
    const tablo = document.querySelector('table.turboard-table');
    return !!tablo && tablo.offsetParent !== null && [...tablo.querySelectorAll('tbody tr.turboard-table-row')]
      .some(tr => !turboardSkeletonMi(tr) && tr.querySelectorAll('td.cell').length >= 5);
  }

  async function tabloVeyaBosBekle(timeout = 45000) {
    return new Promise((resolve) => {
      const baslangic = Date.now();
      let bos = 0;

      const kontrol = () => {
        if (hekimEkraniCizildi()) { resolve('tablo'); return; }

        // Ayın kaydı yoksa tablo yerine "Filtrelere uygun veri yok" yazar; 5 sn boyunca durursa kabul edilir
        bos = !document.querySelector('table.turboard-table') && kayitYokYazisi(document) ? bos + 1 : 0;
        if (bos * 400 >= 5000) { resolve('bos'); return; }

        if (Date.now() - baslangic > timeout) { resolve('zaman_asimi'); return; }
        setTimeout(kontrol, 400);
      };
      kontrol();
    });
  }

  // ── Otizm Verisi Alma ─────────────────────────────────────
  // KPI kart yapısı (DOM'dan doğrulandı): v-row → [SPAN(sayı), SPAN(etiket)]
  // XPath ile etiket SPAN'ı bulunur → en yakın v-row'dan sayı alınır.
  // İki KPI döndürür: { hedef: N, yapilan: N } — ikisi de bulunamazsa null.
  function otizmVeriAl(doc = document) {
    // Tek bir KPI için sayıyı al (etiket metni → v-row → ilk sayısal SPAN)
    function kpiSayiAl(spanMetin) {
      // Yöntem 1: SPAN'ın tam text içeriği eşleşmesi
      try {
        const xp = doc.evaluate(
          `//span[normalize-space(text())="${spanMetin}"]`,
          doc, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null
        );
        const span = xp.singleNodeValue;
        if (span && span.offsetParent !== null) {
          const vRow = span.closest('.v-row') || span.parentElement?.parentElement?.parentElement;
          if (vRow) {
            const sayiEl = [...vRow.querySelectorAll('span,div,p')]
              .find(e => e.children.length === 0 && e.offsetParent !== null && /^\d+$/.test(e.textContent.trim()));
            if (sayiEl) return parseInt(sayiEl.textContent.trim());
          }
        }
      } catch {}
      // Yöntem 2: "NMetin" bitişik format (sayı etiketle aynı container'da)
      try {
        const xp2 = doc.evaluate(
          `//*[contains(normalize-space(.),"${spanMetin}") and string-length(normalize-space(.)) < 40]`,
          doc, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null
        );
        const el = xp2.singleNodeValue;
        if (el && el.offsetParent !== null) {
          const m = el.textContent.trim().match(/^(\d+)/);
          if (m) return parseInt(m[1]);
        }
      } catch {}
      return null;
    }

    const hedef  = kpiSayiAl('Taranacak Çocuk Sayısı');
    const yapilan = kpiSayiAl('Tarama Yapılan Çocuk Sayısı');

    // İkisi de gelmeden okuma sayma (yarım yüklenmiş ekranda yanlış değer)
    if (hedef === null || yapilan === null) return null;
    return { hedef, yapilan };
  }

  // ── Veri çekme durumu: URL Hash + sessionStorage ───────────
  // SINA filtreleri sadece component MOUNT sırasında URL'den okunur.
  // router.push URL'i değiştirir ama mount tetiklemez → filtre uygulanmaz.
  //
  // Çözüm: window.location.href (tam yenileme). Faz bilgisi sessionStorage'da taşınır: SINA Vue Router
  // adresteki hash'i siler, sessionStorage ise yenilemede korunur ve ANINDA okunur (async bekleme yok).
  //   _asm_faz = { faz, secAy, secYil, talep, menuden, deneme }
  //     faz 2 = Hekim tablosu bekleniyor
  //     faz 3 = Otizm bekleniyor (yalnız yedek yol)
  //
  // Akış:
  //   Faz 1 → hekim?filters=...  RELOAD
  //   Faz 2 → tablo → otizm ve maaş ekranları görünmez çerçevelerde → panel
  //   Faz 3 → yalnız çerçevede okunamayan otizm birimi kalırsa: otizm?filters=...  RELOAD

  function filtreliUrlOlustur(path, filtreStr) {
    // filtreStr: "ID=VAL&ID=VAL" → "?filters=ID=VAL%26ID=VAL" (SINA URL formatı)
    return window.location.origin + path +
      '?filters=' + filtreStr.replace(/&/g, '%26');
  }

  // ── FAZ 1: süzgeçli Hekim Ekranı'na git (RELOAD) ────────
  // menuden: bilinen adres sonuç vermediyse ekran menüden, adıyla bulunur (SINA ekran kimliğini değiştirmiş olabilir)
  async function veriCekOto(secAy, secYil, { menuden = false, deneme = 0 } = {}) {
    _otoAktif = true;
    _otizmSonuc = null;
    scrapeYapildi = false;

    try {
      [_secAy, _secYil] = [secAy, secYil]; // Tekrar Dene aynı ayı çeker
      _talep = await talepAl(secAy, secYil);
      panelMesajGoster('🔄 Hekim Ekranına gidiliyor...');
      if (menuden) await navGit(HEKIM_URL, HEKIM_EKRAN_METIN, HEKIM_VITRIN_METIN);

      const hekimPath = menuden ? window.location.pathname : new URL(HEKIM_URL).pathname;
      const filtreStr = `${HEKIM_AY_WIDGET}=${HEKIM_AY_ADLARI[secAy]}&${HEKIM_YIL_WIDGET}=${secYil}`;
      try { sessionStorage.setItem('_asm_faz', JSON.stringify({ faz: 2, secAy, secYil, talep: _talep, menuden, deneme })); } catch(e) {}
      window.location.href = filtreliUrlOlustur(hekimPath, filtreStr); // RELOAD — SINA mount'ta filtre okur

    } catch (e) {
      console.error('[SINA OTO Faz1]', e);
      panelGuncelle('hata');
      _otoAktif = false;
    }
  }

  // ── Yardımcı: birimMap → scrapeData + chrome mesajı ─────
  // API buffer ve DOM scrape yolları aynı kodu paylaşır.
  // birimMap: { birimNo: { _tam, HASTALIK: { aylikGereken, yapilan } } }
  // beklenen: DOM'dan veya API'den gelen toplam satır sayısı (görüntüleme için)
  // Devreden eşik kuralı (hyp-content.js'teki _devirliYapilan ile aynı):
  // yapılan/hedef, devir eklenmeden önce %10 ve üzerindeyse devreden eklenir.
  function _devirliYapilan(yapilan, hedef, devir) {
    if (!devir || devir <= 0 || !hedef || hedef <= 0) return yapilan;
    return yapilan * 100 >= hedef * 10 ? yapilan + devir : yapilan;
  }

  function _birimMapToScrapeData(birimMap, beklenen, secAy, secYil) {
    // Seçilen ayın mevzuatında olmayan hedefler burada elenir; satır sayacına da girmez
    const okunan = mapSatirSayisi(birimMap);
    birimMap = Object.fromEntries(Object.entries(birimMap)
      .map(([bNo, b]) => [bNo, hypMevzuat.ayikla(b, secAy, secYil)]));
    const toplamSatir = mapSatirSayisi(birimMap);
    if (toplamSatir === 0) return null;
    if (beklenen) beklenen -= okunan - toplamSatir;

    scrapeYapildi = true;
    const guncelleme = guncellemeTarihiAl();

    const birimMapTemiz = {}, birimAdlari = {};
    for (const [bNo, data] of Object.entries(birimMap)) {
      const { _tam, ...hedefler } = data;
      birimMapTemiz[bNo] = hedefler;
      if (_tam) birimAdlari[bNo] = _tam;
    }
    try {
      chrome.runtime.sendMessage({
        type: 'SINA_VERI_HAZIR',
        birimMap: birimMapTemiz, birimAdlari,
        guncelleme, ay: secAy, yil: secYil
      }, () => { if (chrome.runtime.lastError) {} });
    } catch(e) {}

    const birimOzet = Object.keys(birimMap)
      .filter(k => k !== '_tam')
      .map(bNo => {
        const b = birimMap[bNo];
        let hedef = 0, yapilan = 0;
        for (const [k, v] of Object.entries(b)) {
          if (k === '_tam') continue;
          hedef   += v.aylikGereken || 0;
          // HYP paneliyle aynı kurallar: önce devreden eklenir, sonra hedefini aşan kalem en çok hedefi kadar
          // sayılır, eksik kalemleri kapatmaz (oran %100'ü geçmez).
          yapilan += Math.min(_devirliYapilan(v.yapilan || 0, v.aylikGereken || 0, v.devir || 0), v.aylikGereken || 0);
        }
        return { bNo, ad: b._tam || bNo, hedef, yapilan };
      });

    return { birimOzet, toplamSatir, beklenen: beklenen || toplamSatir, ay: secAy, yil: secYil };
  }

  // Otizm ekranının yolu: menüdeki bağlantı, yoksa bilinen adres
  function otizmYolu() {
    const link = [...document.querySelectorAll('a')]
      .find(a => a.offsetParent !== null && a.textContent.trim().includes(OTIZM_EKRAN_METIN));
    return new URL(link ? link.href : OTIZM_URL).pathname;
  }

  // ── FAZ 2: Hekim tablosu → otizm ve maaş ekranları ──────
  async function veriCekOtoFaz2(secAy, secYil, { menuden = false, deneme = 0 } = {}) {
    _otoAktif = true;
    scrapeYapildi = false;

    try {
      // Oturum bu arada kapandıysa SINA girişten sonra başka sayfaya döner: ekran yeniden açılır
      if (!location.search.includes('filters')) {
        if (deneme < 2) await veriCekOto(secAy, secYil, { menuden, deneme: deneme + 1 });
        else { panelGuncelle('hata', 'Hekim Ekranı açılamadı.'); _otoAktif = false; }
        return;
      }
      panelMesajGoster('⏳ Tablo bekleniyor...');

      const ayYilStr = asmOrtak.ayAnahtari(secAy, secYil);
      // Otizm "Ay" filtresinin UYGULA'da set ettiği 3 parametre (372137 +
      // 372145 + yeni dbmfl). Değer: YYYY-MM.
      const ayFiltre = `${OTIZM_DONEM_WIDGET}=${ayYilStr}&${OTIZM_YAPILAN_WIDGET}=${ayYilStr}&${OTIZM_AY_WIDGET_YENI}=${ayYilStr}`;

      // Kayıtlı birim adı → { kod }: otizmde açılır listeden seçme adımını atlatır.
      const kodlar = await new Promise(r => {
        try { chrome.storage.local.get('otizmKodlari', s => r(s?.otizmKodlari || {})); } catch(e) { r({}); }
      });

      // Kodu bilinen birimlerin otizmi, hedef tablosunun yanıtı beklenirken açılır. Ekran çizilmeden başlatılmaz:
      // aynı anda açılırlarsa hedef tablosu gecikir.
      const erkenOtizm = {};
      const otizmiBaslat = () => {
        if (!hypMevzuat.otizmVar(secAy, secYil)) return;
        for (const [ad, k] of Object.entries(kodlar)) if (k.kod) erkenOtizm[ad] = otizmBirimOku(otizmYolu(), ayFiltre, ad, k);
      };

      let scrapeData = null, kayitYok = false;
      const t = await hekimTablosuBekle(secAy, secYil, otizmiBaslat);
      if (t && !t.toplam) kayitYok = true;
      else if (t && t.satirlar.length >= t.toplam) scrapeData = tablodanHedefler(t, secAy, secYil);
      else if (_tablolar.has('') && !suzgecDogru(_tablolar.get(''), secAy, secYil)) {
        // SINA ay ya da yıl süzgecini uygulamadı: ekrandaki tablo başka ayın, okunmaz
      } else if (await tabloVeyaBosBekle(15000) === 'bos') kayitYok = true;
      else {
        // Yanıt okunamadı ya da eksik kaldı: ekrandaki tablo kaydırılarak okunur
        panelMesajGoster('🔍 Tablo inceleniyor...');
        scrapeData = await scrapeYap(secAy, secYil, t?.toplam);
      }

      if (kayitYok) {
        if (hypMevzuat.otizmVar(secAy, secYil)) _otizmAdim = { ...OTIZM_SATIRI, ...KAYIT_YOK }; // hedef kaydı olmayan ayda okunmaz
        await _faz3Finalize({ birimOzet: [], toplamSatir: 0, beklenen: 0, kayitYok: true }, secAy, secYil, null, null, null);
        _otoAktif = false;
        return;
      }

      if (!scrapeData) {
        if (!menuden) { await veriCekOto(secAy, secYil, { menuden: true }); return; }
        panelGuncelle('hata', 'Hekim tablosu yüklenemedi veya zaman aşımı.');
        _otoAktif = false;
        return;
      }

      // Eski mevzuat ayı: otizm ekranı hiç açılmaz, çekim burada tamamlanır
      if (!hypMevzuat.otizmVar(secAy, secYil)) {
        await _faz3Finalize(scrapeData, secAy, secYil, null, null, null);
        _otoAktif = false;
        return;
      }

      const otizmPath = otizmYolu();

      // Birim adları Hekim tablosundan gelir (birimOzet[].ad); Otizm AHB filtre
      // değerleriyle birebir aynıdır. AHB filtresiz çekim tüm birimlerin toplamını
      // verir (görevlendirmeli hekimde yanlış), bu yüzden birim birim okunur.
      let birimler = (scrapeData.birimOzet || [])
        .filter(b => b && b.ad && (b.bNo || b.bNo === 0))
        .map(b => ({ bNo: String(b.bNo), ad: b.ad }));
      if (!birimler.length) birimler = [{ bNo: 'birim', ad: null }];

      const otizmMesaji = birimler.length > 1 ? `Otizm — ${birimler.length} birim birlikte okunuyor...` : 'Otizm verisi okunuyor...';
      // Nüfus ve maaş ekranları otizmi beklemez; sonucu _faz3Finalize alır
      _otizmAdim = { ...OTIZM_SATIRI, mesaj: otizmMesaji, durum: 'okunuyor', deger: '' };
      cekimSatirlariGoster(scrapeData, bekleyenEkler());
      _ekSozu = ekVeriOku(scrapeData, secAy, secYil).catch(ekHatasi);
      const okunan = await Promise.all(birimler.map(b =>
        erkenOtizm[b.ad] ?? otizmBirimOku(otizmPath, ayFiltre, b.ad, kodlar[b.ad])));

      // Kod kaydı yalnız güncel birimleri tutar
      const yeniKodlar = {};
      birimler.forEach((b, i) => {
        const { kod, kpi } = okunan[i];
        // Yalnız hedef getirmiş kod saklanır: sonraki aylarda 0 dönerse ona güvenilir, ikinci okuma yapılmaz
        const k = kod && kpi?.hedef > 0 ? { kod } : kodlar[b.ad];
        if (b.ad && k) yeniKodlar[b.ad] = k;
      });
      try { chrome.storage.local.set({ otizmKodlari: yeniKodlar }); } catch(e) {}

      const sonuclar = {};
      birimler.forEach((b, i) => { if (okunan[i].kpi) sonuclar[b.bNo] = okunan[i].kpi; });
      const kalan = birimler.filter((b, i) => !okunan[i].kpi);
      const degerler = Object.values(sonuclar);
      Object.assign(_otizmAdim, kalan.length ? { durum: 'yok', deger: 'okunamadı' }
        : degerler.every(k => k.kayitYok) ? KAYIT_YOK
        : { durum: 'tamam', deger: `${degerler.reduce((n, k) => n + k.yapilan, 0)}/${degerler.reduce((n, k) => n + k.hedef, 0)}` });
      _adimlariCiz?.();

      if (!kalan.length) {
        await _otizmBitir(scrapeData, secAy, secYil, sonuclar, []);
        _otoAktif = false;
        return;
      }

      // Yedek yol: okunamayan birimler sayfa yenilenerek tek tek çekilir
      const durum = { birimler: kalan, idx: 0, sonuclar, ayFiltre, ek: await _ekSozu };
      try {
        sessionStorage.setItem('_asm_sd', JSON.stringify(scrapeData));
        sessionStorage.setItem('_asm_otz_path', otizmPath);
        sessionStorage.setItem('_asm_otz', JSON.stringify(durum));
        sessionStorage.setItem('_asm_faz', JSON.stringify({ faz: 3, secAy, secYil, talep: _talep }));
      } catch(e) {}
      _otizmAdim = { ...OTIZM_SATIRI, ad: 'Otizm sayfasına geçiliyor...', durum: 'okunuyor', deger: '' };
      cekimSatirlariGoster(scrapeData, okunanEkler(durum.ek));
      window.location.href = _otizmBirimUrl(otizmPath, kalan[0], ayFiltre);

    } catch (e) {
      console.error('[SINA OTO Faz2]', e);
      panelGuncelle('hata');
      _otoAktif = false;
    }
  }

  // ── Otizm bilgilendirme modalını kapat ────────────────────
  // SINA Otizm ekranına YENİ bir "Otizm Tarama Performansı (OKUMADAN GEÇMEYİNİZ!)"
  // bilgilendirme modalı ekledi; TAMAM'a basılana kadar modal filtreyi ve KPI
  // widget'larını bloke ediyor → otizm "filtre kısmında takılıyor". Modal açıksa
  // (yalnız o modalda geçen "OKUMADAN GEÇMEYİNİZ" metniyle tespit) TAMAM'a bas.
  function otizmUyariKapat(doc) {
    try {
      if (!/OKUMADAN\s*GEÇMEY/i.test(doc.body?.innerText || '')) return false;
      const gorunur = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      };
      const btn = [...doc.querySelectorAll('button, .v-btn, a')]
        .find(b => gorunur(b) && /^\s*tamam\s*$/i.test(b.textContent.trim()));
      if (btn) { btn.click(); return true; }
    } catch (e) {}
    return false;
  }

  // ── Otizm: zorunlu "Birim Kodu" filtresi ──────────────────
  // SINA, AHB + Ay yanında "Birim Kodu" seçilmeden KPI göstermiyor. AHB
  // filtresi uygulanmışken listede o birime ait TEK kod kalıyor. Birden fazla
  // kod varsa tahmin ETME (yanlış birimin verisi yazılır).
  async function otizmBirimKoduSec(al, timeout, takildi) {
    const son = Date.now() + timeout;
    const kutuBul = () => al().querySelector('[data-sh-id="sh-Birim Kodu-widgetSelectfilter"]');
    const gorunur = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

    while (Date.now() < son && !takildi()) {
      otizmUyariKapat(al());
      if (decodeURIComponent(al().location.href).includes('372133=')) return true;
      if (otizmVeriAl(al()) !== null) return true; // filtre istemeyen ekran

      const kutu = kutuBul();
      if (kutu) {
        if (kutu.querySelector('input')?.value) return true;
        (kutu.querySelector('.mdi-plus') || kutu.querySelector('input'))?.click();

        let kodlar = [];
        for (let i = 0; i < 16 && !kodlar.length; i++) {
          await bekle(300);
          const ov = [...al().querySelectorAll('.v-overlay--active')].at(-1);
          kodlar = ov ? [...ov.querySelectorAll('.v-list-item')]
            .filter(e => gorunur(e) && /^\d+$/.test(e.textContent.trim())) : [];
        }
        if (kodlar.length > 1) return false;
        if (kodlar.length === 1) {
          kodlar[0].click();
          for (let i = 0; i < 20; i++) {
            await bekle(300);
            if (decodeURIComponent(al().location.href).includes('372133=') || kutuBul()?.querySelector('input')?.value) return true;
          }
        }
        al().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
      await bekle(200);
    }
    return false;
  }

  async function _otizmKpiOku(al, sure = 30000, takildi = () => false) {
    await bekle(200); // ilk SINA render
    if (!(await otizmBirimKoduSec(al, sure, takildi))) return null;

    // Art arda iki aynı okuma → değer oturdu
    const son = Date.now() + sure;
    let onceki = null, bosBasi = 0;
    while (Date.now() < son) {
      otizmUyariKapat(al());
      const s = otizmVeriAl(al());
      // Birimin o ay kaydı yoksa sayı yerine "Filtrelere uygun veri yok" yazar ve durur
      bosBasi = !s && kayitYokYazisi(al()) ? bosBasi || Date.now() : 0;
      if (bosBasi && Date.now() - bosBasi >= 7000) return { hedef: 0, yapilan: 0, kayitYok: true };
      if (s && onceki && s.hedef === onceki.hedef && s.yapilan === onceki.yapilan) return s;
      onceki = s;
      await bekle(400);
    }
    return null;
  }

  // ── Otizm: birimler görünmez çerçevelerde AYNI ANDA yüklenir ──
  // Süre sunucu sorgularında geçtiği için sırayla yüklemek beklemeyi katlıyordu.
  // Eklenti betikleri çerçevelerde çalışmaz (manifest'te all_frames yok).
  let _otizmCerceveNo = 0;
  async function otizmCerceveOku(path, ayFiltre, ad, kod) {
    const f = document.createElement('iframe'), takildi = takilmaIzle(f);
    f.name = `asm-otizm-${++_otizmCerceveNo}`;
    // Ekran dışına taşınmaz ve gizlenmez: SINA görünmeyen bileşeni yüklemeyebilir
    f.style.cssText = 'position:fixed;left:0;top:0;width:1400px;height:900px;opacity:0;pointer-events:none;z-index:-1';
    f.tabIndex = -1;
    f.src = filtreliUrlOlustur(path, [
      ad && `${OTIZM_AHB_WIDGET}=${encodeURIComponent(ad)}`,
      kod && `${OTIZM_KOD_WIDGET}=${kod}`,
      ayFiltre
    ].filter(Boolean).join('&'));
    document.body.appendChild(f);
    try {
      const al = () => f.contentDocument;
      const kpi = await _otizmKpiOku(al, 60000, takildi);
      if (!kpi && takildi()) return { kpi, kod: null, takildi: true };
      const yeniKod = kpi && decodeURIComponent(al().location.href).match(/372133=(\d+)/)?.[1];
      return { kpi, kod: yeniKod || null };
    } catch (e) {
      console.warn('[SINA] Otizm çerçevesi okunamadı', e);
      return { kpi: null, kod: null };
    } finally {
      f.remove();
    }
  }

  // kayitli: { kod } daha önce hedef getirmiş koddur, 0 dönse de sonucu geçerlidir. Eski sürümün düz metin
  // kodu sınanmamıştır: 0 dönerse ya da kod hiç sonuç vermezse listeden yeniden alınır.
  async function otizmBirimOku(path, ayFiltre, ad, kayitli) {
    const oku = async (kod) => {
      const s = await otizmCerceveOku(path, ayFiltre, ad, kod);
      return s.takildi ? otizmCerceveOku(path, ayFiltre, ad, kod) : s;
    };
    if (kayitli) {
      const s = await oku(kayitli.kod || kayitli);
      if (s.kpi && (s.kpi.hedef > 0 || kayitli.kod)) return s;
    }
    return oku(null);
  }

  // ── Hedeflerden sonra kalan ekranlar ──────────────────────
  // HYP panelinden, bu panelden ve zamanlayıcıdan başlayan çekimde yalnız nüfus, maaş sayfasınınkinde hepsi okunur.

  const arkaPlanaSor = (msg) => new Promise(r => {
    try { chrome.runtime.sendMessage(msg, y => r(chrome.runtime.lastError ? null : y)); } catch(e) { r(null); }
  });

  async function talepAl(secAy, secYil) {
    const talep = await arkaPlanaSor({ type: 'SINA_HARICI_KONTROL' });
    return talep && talep.ay === secAy && talep.yil === secYil ? talep : null;
  }

  // Hedef tablosu boş ayda birim adı oradan alınamaz: en son kaydedilen aydaki adlar kullanılır
  const kayitliBirimler = () => new Promise(r => {
    try {
      chrome.storage.local.get(null, s => {
        const son = Object.keys(s || {}).filter(k => k.startsWith('sinaVeri_') && Object.keys(s[k].birimAdlari || {}).length).sort().at(-1);
        r(son ? Object.entries(s[son].birimAdlari).map(([bNo, ad]) => ({ bNo, ad })) : []);
      });
    } catch(e) { r([]); }
  });

  let _ekSozu = null;       // Faz 2'de otizmle birlikte başlatılan okuma: { maas } ya da { nufus }
  let _otizmAdim = null;    // otizm satırı; o ayın otizm hedefi yoksa boş
  let _adimlariCiz = null;  // satırları yeniden çizer (yalnız ek okuma sürerken)
  const ekHatasi = (e) => { console.warn('[SINA] Nüfus / maaş okuması başarısız', e); return null; };

  async function ekVeriOku(scrapeData, secAy, secYil) {
    _talep = await talepAl(secAy, secYil);
    return _talep?.maas ? { maas: await maasVerisiOku(_talep, scrapeData, secAy, secYil) }
      : { nufus: await nufusOku(scrapeData, secAy, secYil) };
  }

  // birimler: { bNo: SINA'nın nüfus satırı }
  const nufusSakla = (birimler, ay, yil) => arkaPlanaSor({ type: 'NUFUS_VERI_HAZIR', ay, yil,
    birimler: Object.fromEntries(Object.entries(birimler).map(([no, v]) => [no, { nufus: asmSinaMaas.kisi(v), hukumlu: v.hukumlu }])) });

  // HYP panelindeki TT üst sınırı için hedef tablosundaki her birimin o ayki nüfusu.
  // Panelde nüfus satırı okunurken işlemi, bitince sonucu yazar.
  // Dönen: { bNo: { durum, deger } }. Okunamadıysa ama o ay daha önce okunmuşsa eksik sayılmaz.
  async function nufusOku(scrapeData, secAy, secYil) {
    const birimler = (scrapeData?.birimOzet || []).filter(b => b?.ad);
    if (!birimler.length) return null; // hedef kaydı yok: TT de yok
    const satir = { ...nufusSatiri(), mesaj: 'Nüfus okunuyor...', durum: 'okunuyor', deger: '' };
    _adimlariCiz = () => cekimSatirlariGoster(scrapeData, [satir]);
    _adimlariCiz();
    const okunan = await Promise.all(birimler.map(b => asmSinaMaas.oku(secAy, secYil, b.ad, () => {}, ['nufus'])));
    const gelen = Object.fromEntries(birimler.map((b, i) => [b.bNo, okunan[i].nufus]).filter(([, v]) => v));
    if (Object.keys(gelen).length) await nufusSakla(gelen, secAy, secYil);
    const { birimNufus = {} } = await chrome.storage.local.get('birimNufus');
    const donem = asmOrtak.ayAnahtari(secAy, secYil);
    const sonuc = Object.fromEntries(birimler.map((b, i) => {
      const onceki = birimNufus[asmOrtak.noSade(b.bNo)]?.aylar?.[donem]?.nufus;
      return [b.bNo, gelen[b.bNo] ? { durum: 'tamam', deger: satir.yaz(gelen[b.bNo]) }
        : onceki ? { durum: 'tamam', deger: `${onceki.toLocaleString('tr-TR')} kişi`, onceki: true }
        : okunan[i].kayitYok.length ? KAYIT_YOK : { durum: 'yok', deger: 'okunamadı' }];
    }));
    Object.assign(satir, nufusOzeti(sonuc));
    _adimlariCiz();
    return sonuc;
  }

  async function maasVerisiOku(talep, scrapeData, secAy, secYil) {
    const hedefYok = !!scrapeData?.kayitYok;
    const birimler = hedefYok ? await kayitliBirimler() : scrapeData?.birimOzet || [];
    const birim = birimler.find(b => asmOrtak.noSade(b.bNo) === asmOrtak.noSade(talep.maas.birimNo)) || (birimler.length === 1 ? birimler[0] : null);
    const gonder = (ek) => { try { chrome.runtime.sendMessage({ type: 'MAAS_SINA_SONUC', istek: talep.maas.istek, ay: secAy, yil: secYil, ...ek }, () => { if (chrome.runtime.lastError) {} }); } catch(e) {} };
    if (!birim) { gonder({ hata: hedefYok ? 'hedefYok' : 'birim' }); return null; }

    // Ekranlar aynı anda okunur; satırlar panelde yukarıdan aşağıya, sırası gelince dolar.
    const adimlar = asmSinaMaas.SATIRLAR.map(a => {
      let hazirla;
      const hazir = new Promise(r => { hazirla = r; });
      return { ...a, durum: 'bekliyor', deger: '', hazir, hazirla };
    });
    const ciz = _adimlariCiz = () => cekimSatirlariGoster(scrapeData, adimlar);
    let durdu = false;
    const gosterim = (async () => {
      adimlar[0].durum = 'okunuyor';
      ciz();
      for (const [i, a] of adimlar.entries()) {
        const { v, kayitYok } = await a.hazir;
        if (durdu) return;
        const deger = v && a.yaz(v);
        Object.assign(a, kayitYok ? KAYIT_YOK : deger ? { durum: 'tamam', deger } : { durum: 'yok', deger: 'okunamadı' });
        if (adimlar[i + 1]) adimlar[i + 1].durum = 'okunuyor';
        ciz();
        if (!document.hidden) await bekle(150); // birlikte gelen satırlar da sırayla görünsün
      }
    })();
    try {
      const sonuc = await asmSinaMaas.oku(secAy, secYil, birim.ad, (okuma, v, kayitYok) =>
        adimlar.filter(a => a.okuma === okuma).forEach(a => a.hazirla({ v, kayitYok })));
      gonder({ birimNo: birim.bNo, sonuc, hedefYok });
      if (sonuc.nufus) await nufusSakla({ [birim.bNo]: sonuc.nufus }, secAy, secYil);
      await gosterim;
    } finally { durdu = true; _adimlariCiz = null; }
    return { bNo: birim.bNo, adimlar: adimlar.map(({ ikon, ad, durum, deger }) => ({ ikon, ad, durum, deger })) };
  }

  async function _faz3Finalize(scrapeData, secAy, secYil, otizmSonuc, otizmBirimler, otizmHata) {
    const msg = { type: 'OTIZM_VERI_HAZIR', ay: secAy, yil: secYil,
                  otizm: otizmSonuc || { hedef: 0, yapilan: 0 } };
    if (otizmBirimler) msg.otizmBirimler = otizmBirimler; // { bNo:{hedef,yapilan} }
    // Hiç okunamadıysa ya da SINA'da kayıt yoksa 0/0 yazma — önceki kayıt korunur, panel gösterir
    if (otizmSonuc && !otizmSonuc.kayitYok) {
      try { chrome.runtime.sendMessage(msg, () => { if (chrome.runtime.lastError) {} }); } catch(e) {}
    }

    // Birim-bazlı otizm map'i (panelde ayrı kart YOK — her birimin kendi
    // kartına eklenecek). Per-unit modda durum.sonuclar; single modda tek
    // birimin otizm'i birimOzet[0]'a map'lenir.
    const bOzet = scrapeData?.birimOzet || [];
    let otizmMap = otizmBirimler || null;
    if (!otizmMap && otizmSonuc && bOzet.length === 1 && bOzet[0]) {
      otizmMap = { [String(bOzet[0].bNo)]: otizmSonuc };
    }

    const ek = await (_ekSozu ??= ekVeriOku(scrapeData, secAy, secYil).catch(ekHatasi));

    const veri = {
      maas: ek?.maas,
      nufus: ek?.nufus,       // { bNo: { durum, deger } } | null
      birimOzet:    bOzet,
      ay:           secAy,
      yil:          secYil,
      toplamSatir:  scrapeData?.toplamSatir || 0,
      beklenen:     scrapeData?.beklenen    || 0,
      otizmBirimler: otizmMap, // { bNo:{hedef,yapilan} } | null
      otizmHata,
      hedefYok: !!scrapeData?.kayitYok
    };
    panelGuncelle('tamam', veri);
    try {
      chrome.runtime.sendMessage({ type: 'SINA_HARICI_TAMAM', eksik: _eksikMi(veri), hedefYok: veri.hedefYok }, () => {
        if (chrome.runtime.lastError) {}
      });
    } catch(_) {}
  }

  function _otizmBirimUrl(path, birim, ayFiltre) {
    return filtreliUrlOlustur(path, birim.ad
      ? `${OTIZM_AHB_WIDGET}=${encodeURIComponent(birim.ad)}&${ayFiltre}`
      : ayFiltre);
  }

  async function _otizmBitir(scrapeData, secAy, secYil, sonuclar, hatalar) {
    const degerler = Object.values(sonuclar);
    const hicYok = !degerler.length;
    // Okunamayan birim 0 kalır: listeden çıkarılırsa arka plan ona TÜM
    // birimlerin toplamını gösterir. Panelde ayrıca uyarılır.
    if (!hicYok) for (const bNo of hatalar) sonuclar[bNo] = { hedef: 0, yapilan: 0 };
    _otizmSonuc = hicYok ? null : {
      hedef:   degerler.reduce((n, v) => n + (v.hedef || 0), 0),
      yapilan: degerler.reduce((n, v) => n + (v.yapilan || 0), 0),
      kayitYok: degerler.every(v => v.kayitYok)
    };
    const birimBazli = !hicYok && !sonuclar.birim; // 'birim': hekim tablosunda birim yok
    await _faz3Finalize(scrapeData, secAy, secYil, _otizmSonuc, birimBazli ? sonuclar : null,
      hatalar.length ? hatalar.join(', ') : null);
  }

  // ── FAZ 3: yedek yol — her yenilemede bir birim okunur ────
  async function veriCekOtoFaz3(secAy, secYil) {
    _otoAktif = true;
    try {
      const durum = JSON.parse(sessionStorage.getItem('_asm_otz') || 'null');
      if (!durum?.birimler?.length) { panelGuncelle('hata'); return; }

      const bu = durum.birimler[durum.idx];
      const scrapeData = JSON.parse(sessionStorage.getItem('_asm_sd') || 'null');
      _otizmAdim = { ...OTIZM_SATIRI, ad: `Otizm — birim ${durum.idx + 1}/${durum.birimler.length} okunuyor...`, durum: 'okunuyor', deger: '' };
      cekimSatirlariGoster(scrapeData, okunanEkler(durum.ek));
      const kpi = await _otizmKpiOku(() => document);
      if (kpi) durum.sonuclar[bu.bNo] = kpi;
      else (durum.hatalar = durum.hatalar || []).push(bu.bNo);
      durum.idx++;

      if (durum.idx < durum.birimler.length) {
        sessionStorage.setItem('_asm_otz', JSON.stringify(durum));
        sessionStorage.setItem('_asm_faz', JSON.stringify({ faz: 3, secAy, secYil, talep: _talep }));
        const path = sessionStorage.getItem('_asm_otz_path') || new URL(OTIZM_URL).pathname;
        window.location.href = _otizmBirimUrl(path, durum.birimler[durum.idx], durum.ayFiltre);
        return;
      }

      if (durum.ek) _ekSozu = Promise.resolve(durum.ek); // Faz 2'de okundu
      for (const k of ['_asm_sd', '_asm_otz', '_asm_otz_path']) sessionStorage.removeItem(k);
      await _otizmBitir(scrapeData, secAy, secYil, durum.sonuclar, durum.hatalar || []);
    } catch (e) {
      console.error('[SINA OTO Faz3]', e);
      panelGuncelle('hata');
    } finally {
      _otoAktif = false;
    }
  }

  // ── Panel DOM ─────────────────────────────────────────────

  function panelOlustur() {
    if (document.getElementById('sina-panel')) return;

    const toggle = document.createElement('button');
    toggle.id = 'sina-panel-toggle';
    toggle.title = 'ASM Çözüm Paneli';
    toggle.textContent = _panelAcik ? '◀' : '▶';
    if (_panelAcik) {
      toggle.classList.add('panel-acik');
      toggle.style.transform = `translateY(-50%) translateX(-${_panelGenislik}px)`;
    }
    document.body.appendChild(toggle);

    const panel = document.createElement('div');
    panel.id = 'sina-panel';
    panel.style.width = _panelGenislik + 'px';
    if (_panelAcik) panel.classList.add('panel-acik');
    panel.innerHTML = `
      <div id="sina-panel-header" class="tema-yukleniyor">
        <span class="sina-header-ikon">📋</span>
        <span class="sina-header-baslik">HYP Yardımcısı — ASM Çözüm</span>
      </div>
      <div id="sina-panel-body"></div>
      <div id="sina-panel-footer"></div>
    `;
    document.body.appendChild(panel);

    toggle.addEventListener('click', () => {
      _panelAcik = !_panelAcik;
      panel.classList.toggle('panel-acik', _panelAcik);
      toggle.classList.toggle('panel-acik', _panelAcik);
      toggle.textContent = _panelAcik ? '◀' : '▶';
      toggle.style.transform = _panelAcik
        ? `translateY(-50%) translateX(-${_panelGenislik}px)`
        : 'translateY(-50%)';
    });
  }

  // ── Çekim satırları ───────────────────────────────────────
  // Bütün satırlar baştan durur, sayacın toplamı değişmez: Hedefler, Otizm (o ayın hedefiyse), sonra nüfus ya da maaş satırları.
  const OTIZM_SATIRI = { ikon: '🧩', ad: 'Otizm' };
  const nufusSatiri = () => asmSinaMaas.SATIRLAR.find(a => a.okuma === 'nufus'); // sina-maas.js bu dosyadan sonra yüklenir
  const ekSatirlari = (durum, deger) => (_talep?.maas ? asmSinaMaas.SATIRLAR : [nufusSatiri()]).map(a => ({ ...a, durum, deger }));
  const bekleyenEkler = () => ekSatirlari('bekliyor', '');
  // sonuc: { bNo: { durum, deger } }. Okunamayan birim varsa satırda o yazar.
  function nufusOzeti(sonuc) {
    const hepsi = Object.values(sonuc);
    const { durum, deger } = hepsi.find(s => s.durum !== 'tamam') ?? { durum: 'tamam', deger: hepsi.map(s => s.deger).join(' + ') };
    return { durum, deger };
  }
  // Yedek otizm yolunda: okuması bitmiş nüfus ya da maaş satırları
  const okunanEkler = (ek) => ek?.maas?.adimlar ?? (ek?.nufus ? [{ ...nufusSatiri(), ...nufusOzeti(ek.nufus) }] : ekSatirlari('yok', 'okunamadı'));

  // Hedef tablosu okunurken: yapılan işlem (mesaj) Hedefler satırının adı yerine yazılır
  function panelMesajGoster(mesaj) {
    panelAdimGoster([
      { ikon: '', ad: mesaj, durum: 'okunuyor', deger: '' },
      ...(hypMevzuat.otizmVar(_secAy, _secYil) ? [{ ...OTIZM_SATIRI, durum: 'bekliyor', deger: '' }] : []),
      ...bekleyenEkler()
    ]);
  }

  // Hedef tablosu okunduktan sonra. ekler: nüfus ya da maaş satırları
  function cekimSatirlariGoster(scrapeData, ekler) {
    const hedefler = { ikon: '🎯', ad: 'Hedefler', ...(scrapeData?.kayitYok ? KAYIT_YOK : { durum: 'tamam', deger: `${scrapeData?.toplamSatir ?? 0} satır` }) };
    const adimlar = [hedefler, ...(_otizmAdim ? [_otizmAdim] : []), ...ekler];
    panelAdimGoster(_talep?.maas ? adimlar : adimlar.map(a => a.durum === 'okunuyor' && a.mesaj ? { ...a, ad: a.mesaj } : a));
  }

  const ADIM_ISARET = { bekliyor: '', okunuyor: '', tamam: '✓', yok: '!', kayityok: '–' }; // ilk ikisinde daire, CSS'te
  const KAYIT_YOK = { durum: 'kayityok', deger: 'kayıt yok' }; // SINA'da yok: tekrar okumak işe yaramaz, eksik sayılmaz
  const NUFUS_TON = { tamam: 'yesil', yok: 'kirmizi', kayityok: 'gri' };
  const _adimAdi = (a) => `${a.ikon} ${a.ad}`.trim();

  function _adimSatirlari(adimlar) {
    return adimlar.map(a => `
      <div class="sina-adim sina-adim-${a.durum}">
        <span>${_kacis(_adimAdi(a))}</span><b>${_kacis(a.deger)}</b><i>${ADIM_ISARET[a.durum]}</i>
      </div>`).join('');
  }

  function panelAdimGoster(adimlar) {
    const body   = document.getElementById('sina-panel-body');
    const footer = document.getElementById('sina-panel-footer');
    if (!body) return;
    const biten = adimlar.filter(a => a.durum !== 'bekliyor' && a.durum !== 'okunuyor').length;
    _headerAyarla('tema-yukleniyor', '⏬', 'SINA Taranıyor...',
      `<span class="sina-satir-pill">${biten}/${adimlar.length}</span>`);
    if (footer) footer.innerHTML = '';

    const liste = document.getElementById('sina-panel-adimlar');
    if (liste?.children.length !== adimlar.length) {
      body.innerHTML = `<div id="sina-panel-adimlar">${_adimSatirlari(adimlar)}</div>`;
      return;
    }
    // Satırlar yerinde güncellenir; yeniden çizilirse dönen halka her mesajda baştan başlar
    adimlar.forEach((a, i) => {
      const satir = liste.children[i];
      satir.className = `sina-adim sina-adim-${a.durum}`;
      const [ad, deger, isaret] = satir.children;
      ad.textContent = _adimAdi(a);
      deger.textContent = a.deger;
      isaret.textContent = ADIM_ISARET[a.durum];
    });
  }

  // Maaş verileri kartı: başlığa basınca satırlar açılır, kapanır
  function _maasKartiBagla() {
    const baslik = document.querySelector('#sina-maas-kart .sina-kart-baslik');
    if (!baslik) return;
    const cevir = () => baslik.setAttribute('aria-expanded', baslik.getAttribute('aria-expanded') !== 'true');
    baslik.addEventListener('click', cevir);
    baslik.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      cevir();
    });
  }

  // ── Panel İçeriği ─────────────────────────────────────────
  function _toggleRenk(renk) {
    const t = document.getElementById('sina-panel-toggle');
    if (t) t.style.background = renk;
  }

  function _headerAyarla(temaClass, ikon, baslik, ekstra) {
    const h = document.getElementById('sina-panel-header');
    if (!h) return;
    h.className = temaClass;
    h.innerHTML = `
      <span class="sina-header-ikon">${ikon}</span>
      <span class="sina-header-baslik">${baslik}</span>
      ${ekstra || ''}
    `;
  }

  function _ayYilSeciciHTML() {
    const simdi = new Date();
    const suAnki = { ay: simdi.getMonth(), yil: simdi.getFullYear() };

    // Yıl seçenekleri: 2021'den bu yıla
    let yilOpts = '';
    for (let y = 2021; y <= suAnki.yil; y++) {
      yilOpts += `<option value="${y}" ${y === _secYil ? 'selected' : ''}>${y}</option>`;
    }

    // Ay seçenekleri: bu yıl ise mevcut aya kadar, diğer yıllar hepsi
    let ayOpts = '';
    const maxAy = _secYil === suAnki.yil ? suAnki.ay : 11;
    for (let a = 0; a <= maxAy; a++) {
      ayOpts += `<option value="${a}" ${a === _secAy ? 'selected' : ''}>${AY_ISIM[a]}</option>`;
    }

    return `
      <div class="sina-sec-wrap">
        <div class="sina-sec-satir">
          <label class="sina-sec-etiket">Yıl</label>
          <select class="sina-sec-input" id="sina-sec-yil">${yilOpts}</select>
        </div>
        <div class="sina-sec-satir">
          <label class="sina-sec-etiket">Ay</label>
          <select class="sina-sec-input" id="sina-sec-ay">${ayOpts}</select>
        </div>
      </div>`;
  }

  function _seciciOlaylariBagla() {
    const simdi = new Date();
    const yilEl = document.getElementById('sina-sec-yil');
    const ayEl  = document.getElementById('sina-sec-ay');
    if (!yilEl || !ayEl) return;

    yilEl.addEventListener('change', () => {
      _secYil = parseInt(yilEl.value);
      // Bu yılsa ay seçeneklerini güncelle
      const maxAy = _secYil === simdi.getFullYear() ? simdi.getMonth() : 11;
      if (_secAy > maxAy) _secAy = maxAy;
      let ayOpts = '';
      for (let a = 0; a <= maxAy; a++) {
        ayOpts += `<option value="${a}" ${a === _secAy ? 'selected' : ''}>${AY_ISIM[a]}</option>`;
      }
      ayEl.innerHTML = ayOpts;
    });

    ayEl.addEventListener('change', () => {
      _secAy = parseInt(ayEl.value);
    });
  }

  // Showcases başlangıç sayfasına dön + bekle paneline geç
  function _yeniHedefBtn(ekstraClass) {
    const btn = document.createElement('button');
    btn.className = `sina-btn ${ekstraClass}`;
    btn.textContent = '📥 Yeni Hedef Çek';
    btn.addEventListener('click', () => {
      panelGuncelle('bekle');
      const link = document.querySelector('a[href*="/showcases"]');
      if (link) link.click();
      else window.location.href = SHOWCASE_URL;
    });
    return btn;
  }

  // HYP sekmesi varsa aktive et, yoksa yeni aç
  function _hypGitBtn(ekstraClass) {
    const btn = document.createElement('button');
    btn.className = `sina-btn ${ekstraClass}`;
    btn.textContent = '🏥 HYP\'ye Git →';
    btn.addEventListener('click', () => {
      try { chrome.runtime.sendMessage({ type: 'HYP_SEKME_AC' }); } catch(_) {}
    });
    return btn;
  }

  // Seçili ay/yıl için çekimi başlatan tuş. Hedefleri Çek yalnız hedef, otizm ve nüfusu okur;
  // Tekrar Dene, ilk çekimi isteyenin (HYP paneli, maaş sayfası) talebini yeniden açar.
  function _cekBtn(metin, ekstraClass, tekrar) {
    const btn = document.createElement('button');
    btn.className = `sina-btn ${ekstraClass}`;
    btn.textContent = metin;
    btn.addEventListener('click', async () => {
      if (_otoAktif) return;
      _otoAktif = true;
      if (!tekrar) await arkaPlanaSor({ type: 'SINA_TALEP_IPTAL' });
      else if (_talep) await arkaPlanaSor({ type: 'SINA_TALEP_TEKRAR', talep: _talep });
      veriCekOto(_secAy, _secYil);
    });
    return btn;
  }

  // Hedef satırı, otizm, nüfus ya da maaş verisi okunamadı mı? (SINA'da kaydı olmayan veri eksik değildir.) Eksikse bu sekmede kalınır, Tekrar Dene çıkar.
  function _eksikMi({ otizmHata, toplamSatir, beklenen, maas, nufus }) {
    return !!otizmHata || toplamSatir < beklenen || [...(maas?.adimlar ?? []), ...Object.values(nufus ?? {})].some(a => a.durum === 'yok');
  }

  function panelGuncelle(durum, veri) {
    const body   = document.getElementById('sina-panel-body');
    const footer = document.getElementById('sina-panel-footer');
    if (!body || !footer) return;

    footer.innerHTML = '';

    // ── Giriş sayfası ──────────────────────────────────────
    if (durum === 'giris') {
      _headerAyarla('tema-giris', '🔐', 'HYP Yardımcısı — ASM Çözüm');
      _toggleRenk('#636e72');
      body.innerHTML = `
        <div class="sina-giris-ikon">🔐</div>
        <div class="sina-giris-mesaj">
          Veri çekmek için<br>
          <b>SİNA'ya giriş yapınız</b>
        </div>`;
      return;
    }

    // ── Bekle (Idle) — Ay/Yıl seçici ─────────────────────
    if (durum === 'bekle') {
      _headerAyarla('tema-normal', '📋', 'HYP Yardımcısı — ASM Çözüm');
      _toggleRenk('#2980b9');
      body.innerHTML = _ayYilSeciciHTML();
      _seciciOlaylariBagla();

      footer.appendChild(_cekBtn('📥 Hedefleri Çek', 'sina-btn-yesil'));
      return;
    }

    // ── Hata ───────────────────────────────────────────────
    if (durum === 'hata') {
      _headerAyarla('tema-hata', '⚠️', 'Veri Alınamadı');
      _toggleRenk('#e74c3c');
      body.innerHTML = `<div class="sina-hata-mesaj">${veri || 'Tablo yüklenemedi veya zaman aşımı.'}</div>`;

      footer.appendChild(_cekBtn('🔄 Tekrar Dene', 'sina-btn-kirmizi', true));
      return;
    }

    // ── Tamam (veri alındı) ────────────────────────────────
    if (durum === 'tamam') {
      const { birimOzet, ay, yil, toplamSatir, beklenen, otizmBirimler, otizmHata, maas, nufus, hedefYok } = veri;
      const satirPill = toplamSatir > 0
        ? `<span class="sina-satir-pill">✓ ${toplamSatir}/${beklenen} satır</span>` : '';

      const eksik = _eksikMi(veri);
      if (eksik) {
        _headerAyarla('tema-uyari', '⚠️', 'Veri Eksik Alındı', satirPill);
        _toggleRenk('#e67e22');
      } else {
        const hicYok = hedefYok && !maas?.adimlar.some(a => a.durum === 'tamam');
        _headerAyarla(hicYok ? 'tema-normal' : 'tema-tamam', hicYok ? 'ℹ️' : '✅', hicYok ? 'SINA\'da Kayıt Yok' : 'SINA Verisi Alındı', satirPill);
        _toggleRenk(hicYok ? '#2980b9' : '#27ae60');
      }

      // Otizm AYRI kart olarak GÖSTERİLMEZ — her birimin otizm yapılan/hedef'i
      // o birimin kendi PP kartındaki sayılara eklenir (yüzde yeniden hesaplanır).
      const oMap = (otizmBirimler && typeof otizmBirimler === 'object') ? otizmBirimler : {};

      let kartlar = '';
      let maasRenk = hedefYok ? 'gri' : 'yesil'; // maaş kartının çizgisi kendi biriminin hedef kartıyla aynı renktedir
      if (birimOzet && birimOzet.length > 0) {
        kartlar = birimOzet.map(b => {
          const o = oMap[String(b.bNo)] || null;
          const nu = nufus?.[b.bNo];
          const oH = o ? (o.hedef   || 0) : 0;
          const oY = o ? (o.yapilan || 0) : 0;
          const hedef   = (b.hedef   || 0) + oH;   // PP + Otizm
          const yapilan = (b.yapilan || 0) + Math.min(oY, oH);
          // Yuvarlama HYP panelindeki özetle aynı
          const yuzde   = hedef > 0 ? Math.round((yapilan / hedef) * 100) : 0;
          // HYP hedef panelindeki kartla aynı düzen
          const renk  = yuzde >= _khtEsik.khtYesil ? 'yesil' : yuzde >= _khtEsik.khtMavi ? 'mavi' : 'kirmizi';
          if (b.bNo === maas?.bNo) maasRenk = renk;
          return `
          <div class="sina-kart sina-kart-${renk}">
            <div class="sina-kart-baslik">
              <span class="sina-kart-tur">${_kacis(b.bNo)} AHB Aylık Hedefler</span>
              <span class="sina-progress-yuzde ${renk}">%${yuzde}</span>
            </div>
            <div class="sina-progress-wrap">
              <div class="sina-progress-bar">
                <div class="sina-progress-dolu ${renk}" style="width:${yuzde}%"></div>
              </div>
            </div>
            <div class="sina-kart-detay">
              <span>📊 Hedef: <b>${hedef}</b></span>
              <span>✅ Yapılan: <b>${yapilan}</b></span>
              ${o ? `<span${o.kayitYok ? ' title="SINA\'da bu ay için otizm kaydı yok"' : ''}>🧩 Otizm: <b>${o.kayitYok ? 'yok' : `${oY}/${oH}`}</b></span>` : ''}
            </div>
          </div>${nu ? `
          <div class="sina-kart sina-kart-${renk} sina-kart-tek"${nu.onceki ? ' title="Şimdi okunamadı; bu ay daha önce okunan sayı."' : ''}>
            <div class="sina-kart-baslik">
              <span class="sina-kart-tur">${_kacis(b.bNo)} AHB Nüfus</span>
              <span class="sina-progress-yuzde ${NUFUS_TON[nu.durum]}">${_kacis(nu.deger)} ${ADIM_ISARET[nu.durum]}</span>
            </div>
          </div>` : ''}`;
        }).join('');
      }

      const maasEksik = maas ? maas.adimlar.filter(a => a.durum === 'yok').length : 0;
      const maasKayitYok = maas ? maas.adimlar.filter(a => a.durum === 'kayityok').length : 0;
      const [maasMetin, maasTon] = maasEksik ? [`${maasEksik} eksik !`, 'kirmizi']
        : maasKayitYok ? [maasKayitYok === maas.adimlar.length ? 'Kayıt yok' : `${maasKayitYok} kayıt yok`, 'gri'] : ['Alındı ✓', 'yesil'];
      body.innerHTML = `
        <div class="sina-durum-satir">
          <span>📅 ${AY_ISIM[ay]} ${yil}</span>
          <span>${hedefYok ? '' : `${birimOzet?.length || 0} birim`}</span>
        </div>
        ${hedefYok ? '<div class="sina-kart sina-kart-gri"><div class="sina-kart-baslik"><span class="sina-kart-tur">Aylık Hedefler</span><span class="sina-progress-yuzde gri">Kayıt yok</span></div><div class="sina-kart-detay">SINA\'da bu ay için hedef kaydı bulunmuyor.</div></div>' : ''}
        ${kartlar}
        ${maas ? `
          <div class="sina-kart sina-kart-${maasRenk}" id="sina-maas-kart">
            <div class="sina-kart-baslik" role="button" tabindex="0" aria-expanded="${maasEksik > 0}">
              <span class="sina-kart-tur">${_kacis(maas.bNo)} AHB Maaş Verileri <span class="sina-kart-ok">▾</span></span>
              <span class="sina-progress-yuzde ${maasTon}">${maasMetin}</span>
            </div>
            <div class="sina-maas-satirlar">${_adimSatirlari(maas.adimlar)}</div>
          </div>` : ''}
        ${otizmHata ? `<div class="sina-durum-satir" style="color:#c0392b">⚠️ Otizm okunamadı: ${otizmHata === 'birim' ? 'veri gelmedi' : 'birim ' + _kacis(otizmHata)}.</div>` : ''}`;

      _maasKartiBagla();

      if (eksik) {
        footer.appendChild(_cekBtn('🔄 Tekrar Dene', 'sina-btn-turuncu', true));
        footer.appendChild(_hypGitBtn('sina-btn-mavi'));
      } else {
        footer.appendChild(_yeniHedefBtn('sina-btn-mavi'));
        footer.appendChild(_hypGitBtn('sina-btn-kirmizi'));
      }
    }
  }

  try {
    chrome.runtime.onMessage.addListener((msg) => {
      // HYP'ten gelen harici scrape isteği (mevcut SINA sekmesi için)
      if (msg.type === 'SCRAPE_TALEP_HARICI') {
        if (_otoAktif) return;
        if (loginSayfasiMi()) return; // login sonrası sayfa yenilenince SINA_HARICI_KONTROL devreye girer
        veriCekOto(msg.ay, msg.yil);
      }
    });
  } catch(e) {}

  // ── Başlat ───────────────────────────────────────────────
  const basla = () => {

    // Auth sayfasında (/auth/login, /auth/sso-login): panel iskeletini
    // göster ama navigasyon/scrape/SINA_HARICI tetikleme — OAuth redirect
    // zinciri content script tarafından da bozulmasın. SPA ile veri
    // sayfasına geçince _routeIzle basla()'yı tekrar çağırır.
    if (_authSayfasiMi()) {
      ayarlarYukle((ayarlar) => { panelHazirla(ayarlar); panelGuncelle('giris'); });
      return;
    }

    function ayarlarYukle(cb) {
      try {
        chrome.storage.local.get('hypAyarlar', (r) => {
          if (chrome.runtime.lastError) { cb({}); return; }
          cb(r?.hypAyarlar || {});
        });
      } catch(e) { cb({}); }
    }

    function panelHazirla(ayarlar, secAy, secYil) {
      _panelGenislik = Math.max(ayarlar.sinaPanelGenislik || 300, 300);
      _khtEsik       = { ..._khtEsik, ...(ayarlar.ozetEsik || {}) };
      _panelAcik     = ayarlar.sinaPanelAcik !== undefined ? ayarlar.sinaPanelAcik : true;
      _secAy  = secAy  !== undefined ? secAy  : new Date().getMonth();
      _secYil = secYil !== undefined ? secYil : new Date().getFullYear();
      panelOlustur();
    }

    function normalBaslangic(ayarlar) {
      panelHazirla(ayarlar);
      if (loginSayfasiMi()) { panelGuncelle('giris'); return; }
      panelGuncelle('bekle');
    }

    // ── sessionStorage ile faz tespiti (senkron — async bekleme yok) ──
    let fazDurum = null;
    try {
      const raw = sessionStorage.getItem('_asm_faz');
      if (raw) {
        fazDurum = JSON.parse(raw);
        sessionStorage.removeItem('_asm_faz'); // bir sonraki reload'da tekrar tetiklenmesin
      }
    } catch(e) {}

    if (fazDurum && (fazDurum.faz === 2 || fazDurum.faz === 3)) {
      const { faz, secAy, secYil } = fazDurum;
      _talep = fazDurum.talep || null;

      if (loginSayfasiMi()) {
        ayarlarYukle((ayarlar) => { panelHazirla(ayarlar); panelGuncelle('giris'); });
        return;
      }

      ayarlarYukle((ayarlar) => {
        panelHazirla(ayarlar, secAy, secYil);
        if (faz === 2) {
          veriCekOtoFaz2(secAy, secYil, fazDurum);
        } else {
          veriCekOtoFaz3(secAy, secYil);
        }
      });
      return;
    }

    // Faz state yoksa: önce harici talep var mı diye sor
    ayarlarYukle((ayarlar) => {
      try {
        chrome.runtime.sendMessage({ type: 'SINA_HARICI_KONTROL' }, (talep) => {
          if (chrome.runtime.lastError || !talep || talep.ay === undefined) {
            normalBaslangic(ayarlar);
            return;
          }
          // HYP'ten gelen harici scrape talebi
          panelHazirla(ayarlar, talep.ay, talep.yil);
          if (loginSayfasiMi()) {
            // Giriş yapılınca sayfa yenilenir → basla() tekrar çalışır → harici kontrol tekrar tetiklenir
            panelGuncelle('giris');
            return;
          }
          veriCekOto(talep.ay, talep.yil);
        });
      } catch(_) {
        normalBaslangic(ayarlar);
      }
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(basla, 800));
  } else {
    setTimeout(basla, 800);
  }

  // ── SPA Route Izleyici ──────────────────────────────────────
  // SINA Vue Router ile SSO sonrası /auth/sso-login → veri sayfasına
  // sayfa YENİLENMEDEN geçer. Content script yeniden enjekte olmaz,
  // bu yüzden basla() tekrar tetiklenmez ve panel belirmez.
  // location.pathname poll + popstate ile auth→veri geçişini yakala;
  // basla() tekrar çağrılır (panelOlustur idempotent — mevcut
  // #sina-panel varsa yeniden oluşturmaz). Interceptor (MAIN world)
  // manifest exclude ile /auth/* dışında tutulur — OAuth bozulmaz.
  let _sonPath = location.pathname;
  function _routeIzle() {
    if (location.pathname === _sonPath) return;
    const oncekiAuth = /^\/auth(\/|$)/i.test(_sonPath);
    _sonPath = location.pathname;
    if (oncekiAuth && !_authSayfasiMi()) {
      setTimeout(basla, 600);
    }
  }
  window.addEventListener('popstate', _routeIzle);
  // Perf: sekme arka plandayken yoklama yapma; popstate zaten anında
  // yakalar, görünür olunca _routeIzle bir kez çalışıp farkı kapatır.
  setInterval(() => { if (!document.hidden) _routeIzle(); }, 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) _routeIzle();
  });

})();